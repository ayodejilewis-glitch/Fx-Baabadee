/* Imperium-FX — Self-Backtesting Engine
 * Replays the exact Imperium signal pipeline (computeIndicators → scoreSignal →
 * decideSignal → confidence → half-window agreement gate) over real historical
 * daily reference rates (ECB via Frankfurter), then records what actually
 * happened next: did the app's own TP1 get hit before its own stop?
 * Results are grouped by confidence band so users can see when the engine is
 * reliable and when it is not.
 * Honest limits: one close per business day, so intraday timeframes are NOT
 * simulated; consecutive-day signals overlap; within any single bar the stop
 * is checked before the target (conservative bias). Past performance does not
 * guarantee future results.
 */
(function (root) {
  "use strict";

  const A = root.FXLensAnalyzer;
  const F = root.FXLensFeeds;

  const WINDOW = 60;
  const HOLD = 10;
  const QUALITY = 0.85;
  const TF = "1D";

  const MAJORS_FALLBACK = [
    { pair: "EUR/USD", from: "EUR", to: "USD" },
    { pair: "GBP/USD", from: "GBP", to: "USD" },
    { pair: "USD/JPY", from: "USD", to: "JPY" },
    { pair: "USD/CHF", from: "USD", to: "CHF" },
    { pair: "AUD/USD", from: "AUD", to: "USD" },
    { pair: "NZD/USD", from: "NZD", to: "USD" },
    { pair: "USD/CAD", from: "USD", to: "CAD" },
    { pair: "EUR/GBP", from: "EUR", to: "GBP" },
    { pair: "EUR/JPY", from: "EUR", to: "JPY" },
    { pair: "GBP/JPY", from: "GBP", to: "JPY" }
  ];

  function bandOf(conf) {
    if (conf >= 70) return "70%+";
    if (conf >= 60) return "60\u201369%";
    return "50\u201359%";
  }

  /* Walk history day by day; at each bar run the live pipeline on the trailing
   * window, then resolve the trade against the bars that follow. */
  function simulateTrades(closes, opts) {
    opts = opts || {};
    const window = opts.window || WINDOW;
    const hold = opts.hold || HOLD;
    const tf = opts.tf || TF;
    const prof = A.tfProfile(tf);
    const quality = opts.quality != null ? opts.quality : QUALITY;
    const trades = [];
    if (!Array.isArray(closes) || closes.length < window + 2) return trades;
    for (let i = window; i < closes.length - 1; i++) {
      const pts = closes.slice(i - window, i + 1);
      const ind = A.computeIndicators(pts);
      const sig = A.scoreSignal(ind);
      let action = A.decideSignal(sig.total).action;
      const halfPts = pts.slice(-Math.max(12, Math.round(pts.length * 0.5)));
      const halfTotal = A.scoreSignal(A.computeIndicators(halfPts)).total;
      if (action !== "HOLD" && Math.abs(halfTotal) >= 8 && Math.sign(halfTotal) !== Math.sign(sig.total)) action = "HOLD";
      if (action === "HOLD") continue;
      const conf = A.computeConfidence(sig.total, quality, ind.volatility, tf, action);
      const entry = closes[i];
      const long = action === "BUY";
      const stopPx = entry + (long ? -1 : 1) * ind.range * prof.stop;
      const tpPx = entry + (long ? 1 : -1) * ind.range * prof.tp1;
      let outcome = "timeout", bars = 0;
      const last = Math.min(i + hold, closes.length - 1);
      for (let j = i + 1; j <= last; j++) {
        bars = j - i;
        const px = closes[j];
        if (long ? px <= stopPx : px >= stopPx) { outcome = "loss"; break; }
        if (long ? px >= tpPx : px <= tpPx) { outcome = "win"; break; }
      }
      trades.push({ idx: i, action, conf, outcome, bars, entry, band: bandOf(conf) });
    }
    return trades;
  }

  function summarize(trades) {
    const wins = trades.filter(t => t.outcome === "win").length;
    const losses = trades.filter(t => t.outcome === "loss").length;
    const timeouts = trades.filter(t => t.outcome === "timeout").length;
    const decided = wins + losses;
    return { trades: trades.length, wins, losses, timeouts, decided, hitRate: decided ? wins / decided : null };
  }

  /* Expectancy in R multiples at the engine's own fixed R:R for the timeframe. */
  function rrOf(tf) {
    const p = A.tfProfile(tf || TF);
    return p.tp1 / p.stop;
  }

  function expectancy(sum, rr) {
    return sum.hitRate == null ? null : sum.hitRate * rr - (1 - sum.hitRate);
  }

  function groupBy(trades, keyFn) {
    const map = new Map();
    trades.forEach(t => {
      const k = keyFn(t);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(t);
    });
    return Array.from(map.entries()).map(([key, list]) => Object.assign({ key, list }, summarize(list)));
  }

  function confidenceBands(trades) {
    const order = ["50\u201359%", "60\u201369%", "70%+"];
    return groupBy(trades, t => t.band).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  }

  function byAction(trades) { return groupBy(trades, t => t.action); }

  async function fetchJSON(url, timeoutMs) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 12000) : null;
    try {
      const res = await fetch(url, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } finally { if (timer) clearTimeout(timer); }
  }

  async function fetchCloses(pair, days) {
    const list = (F && F.MAJORS) || MAJORS_FALLBACK;
    const m = list.find(x => x.pair === pair || x.pair.replace("/", "") === pair);
    if (!m) throw new Error("Unsupported pair " + pair);
    const start = new Date(Date.now() - ((days || 90) + 14) * 864e5).toISOString().slice(0, 10);
    const endpoints = [
      `https://api.frankfurter.dev/v1/${start}..?base=${m.from}&symbols=${m.to}`,
      `https://api.frankfurter.app/${start}..?from=${m.from}&to=${m.to}`
    ];
    for (const url of endpoints) {
      try {
        const j = await fetchJSON(url);
        const dates = Object.keys((j && j.rates) || {}).sort();
        if (dates.length < 40) continue;
        const closes = dates.map(dt => j.rates[dt][m.to]).filter(v => typeof v === "number");
        if (closes.length >= 40) return closes;
      } catch (e) { /* try next endpoint */ }
    }
    throw new Error("No historical data reachable for " + pair);
  }

  async function run(pair, days) {
    const closes = await fetchCloses(pair, days || 90);
    const trades = simulateTrades(closes, { tf: TF });
    const overall = summarize(trades);
    const rr = rrOf(TF);
    return {
      pair, bars: closes.length, trades, overall, rr,
      bands: confidenceBands(trades),
      actions: byAction(trades),
      breakeven: 1 / (1 + rr)
    };
  }

  const api = { simulateTrades, summarize, groupBy, confidenceBands, byAction, expectancy, rrOf, bandOf, fetchCloses, run, WINDOW, HOLD };
  root.FXLensBacktest = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
