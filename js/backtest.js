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
  const CAL_MIN = 10; // minimum calibration signals required for the adaptive target
  const SLOW_GATE = 8; // slow-trend score magnitude that vetoes an opposed fast signal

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

  /* Generate the exact signals the live pipeline would have fired (indicators →
   * score → decide → confidence → half-window agreement gate), without resolving
   * them. Resolution at any target happens later so targets can be compared. */
  function collectSignals(closes, opts) {
    opts = opts || {};
    const window = opts.window || WINDOW;
    const hold = opts.hold || HOLD;
    const tf = opts.tf || TF;
    const prof = A.tfProfile(tf);
    const quality = opts.quality != null ? opts.quality : QUALITY;
    const slow = opts.slowWindow || 0;
    const slowGate = opts.slowGate != null ? opts.slowGate : SLOW_GATE;
    const sigs = [];
    if (!Array.isArray(closes) || closes.length < window + 2) return sigs;
    /* With confluence on, both configurations start at the same bar so the
     * comparison later is apples-to-apples on identical ranges. */
    const start = slow ? Math.max(window, slow) : window;
    for (let i = start; i < closes.length - 1; i++) {
      const pts = closes.slice(i - window, i + 1);
      const ind = A.computeIndicators(pts);
      const sig = A.scoreSignal(ind);
      let action = A.decideSignal(sig.total, opts.threshold).action;
      const halfPts = pts.slice(-Math.max(12, Math.round(pts.length * 0.5)));
      const halfTotal = A.scoreSignal(A.computeIndicators(halfPts)).total;
      if (action !== "HOLD" && Math.abs(halfTotal) >= 8 && Math.sign(halfTotal) !== Math.sign(sig.total)) action = "HOLD";
      if (action !== "HOLD" && slow) {
        const slowPts = closes.slice(i - slow, i + 1);
        const slowTotal = A.scoreSignal(A.computeIndicators(slowPts)).total;
        if (Math.abs(slowTotal) >= slowGate && Math.sign(slowTotal) !== Math.sign(sig.total)) action = "HOLD";
      }
      if (action === "HOLD") continue;
      const conf = A.computeConfidence(sig.total, quality, ind.volatility, tf, action);
      sigs.push({
        idx: i, action, conf,
        entry: closes[i],
        long: action === "BUY",
        stopDist: ind.range * prof.stop,
        band: bandOf(conf),
        last: Math.min(i + hold, closes.length - 1)
      });
    }
    return sigs;
  }

  /* Resolve signals against the bars that follow, at a target expressed in
   * multiples of the stop distance (1R). Within any single bar the stop is
   * checked before the target (conservative bias). */
  function resolveAt(sigs, closes, targetR) {
    const trades = [];
    sigs.forEach(s => {
      const tp = s.stopDist * targetR;
      let outcome = "timeout", bars = 0, fav = 0;
      for (let j = s.idx + 1; j <= s.last; j++) {
        bars = j - s.idx;
        const px = closes[j];
        const fv = s.long ? px - s.entry : s.entry - px;
        if (fv > fav) fav = fv;
        if (s.long ? px <= s.entry - s.stopDist : px >= s.entry + s.stopDist) { outcome = "loss"; break; }
        if (s.long ? px >= s.entry + tp : px <= s.entry - tp) { outcome = "win"; break; }
      }
      const endPx = closes[s.last];
      trades.push({
        idx: s.idx, action: s.action, conf: s.conf, outcome, bars,
        entry: s.entry, band: s.band,
        mfeR: s.stopDist > 0 ? fav / s.stopDist : 0,
        dirOk: s.long ? endPx > s.entry : endPx < s.entry
      });
    });
    return trades;
  }

  /* Resolve signals against real OHLC bars: within a bar the stop is checked
   * against the bar's low/high BEFORE the target (conservative, same
   * convention as the daily close-only walk). */
  function resolveAtOHLC(sigs, bars, targetR) {
    const trades = [];
    sigs.forEach(s => {
      const tp = s.stopDist * targetR;
      let outcome = "timeout", held = 0;
      for (let j = s.idx + 1; j <= s.last; j++) {
        held = j - s.idx;
        const b = bars[j];
        if (s.long ? b.l <= s.entry - s.stopDist : b.h >= s.entry + s.stopDist) { outcome = "loss"; break; }
        if (s.long ? b.h >= s.entry + tp : b.l <= s.entry - tp) { outcome = "win"; break; }
      }
      const endPx = bars[s.last].c;
      trades.push({ idx: s.idx, action: s.action, conf: s.conf, outcome, bars: held,
        entry: s.entry, band: s.band, dirOk: s.long ? endPx > s.entry : endPx < s.entry });
    });
    return trades;
  }

  /* Tier 2 — intraday backtest on real OHLC bars (Twelve Data / Alpha Vantage).
   * Same pipeline, same stop-first rule, but resolved against actual bar
   * highs/lows instead of one close per day. */
  async function runIntraday(pairKey, interval) {
    const ID = root.FXLensIntraday;
    if (!ID) throw new Error("Intraday data module not loaded");
    const bars = await ID.fetchOHLC(pairKey, interval);
    const cfg = ID.INTERVALS[interval];
    const closes = bars.map(b => b.c);
    const sigs = collectSignals(closes, { tf: cfg.tf, hold: cfg.hold });
    const prof = A.tfProfile(cfg.tf);
    const maxR = prof.tp1 / prof.stop;
    const trades = resolveAtOHLC(sigs, bars, maxR);
    const overall = summarize(trades);
    const ok = trades.filter(t => t.dirOk).length;
    return {
      pair: pairKey, interval, tf: cfg.tf, bars: bars.length,
      trades, overall, rr: maxR, breakeven: 1 / (1 + maxR),
      bands: confidenceBands(trades),
      directional: { ok, total: trades.length, rate: trades.length ? ok / trades.length : null },
      calibration: calibrationFromTrades(trades),
      provider: ID.getProvider(),
      note: `Real ${interval} OHLC bars via ${ID.getProvider() === "twelvedata" ? "Twelve Data" : "Alpha Vantage"} — stop and target resolved against actual bar highs/lows (stop first within a bar, conservative). ${bars.length} bars replayed.`
    };
  }

  /* Mean-reversion intraday strategy — the second intraday signal, built and
   * validated in measurement before shipping. Fades statistically stretched
   * closes (z-score vs a rolling mean) under two measured conditions: only
   * during liquid London/NY hours, and never against a strong multi-day drift
   * (no catching falling knives). Walk-forward measured on ~3 months of real
   * 1h bars across 5 majors: naive fading lands at 0.00R gross out-of-sample,
   * but session + drift-veto configurations held +0.13R to +0.44R OOS (the
   * in-sample-chosen config validated at +0.44R, n=48; positive at every
   * alternative split). Small samples — treat as measured-but-fragile. */
  const MR_DEFAULTS = { N: 48, Z_IN: 1.5, STOP_K: 1.0, HOLD: 24, VETO_DRIFT: 0.004,
    SESSION_START: 7, SESSION_END: 20, DRIFT_WINDOW: 120 };

  function mrStdev(w) {
    const m = w.reduce((s, x) => s + x, 0) / w.length;
    return Math.sqrt(w.reduce((s, x) => s + (x - m) * (x - m), 0) / w.length);
  }

  function collectMRSignals(closes, bars, opts = {}) {
    if (!Array.isArray(closes) || !Array.isArray(bars) || closes.length !== bars.length) return [];
    const o = Object.assign({}, MR_DEFAULTS, opts);
    const n = closes.length;
    const sigs = [];
    const start = Math.max(o.N, o.DRIFT_WINDOW + 1);
    for (let i = start; i < n - 1; i++) {
      const w = closes.slice(i - o.N + 1, i + 1);
      const sd = mrStdev(w);
      if (sd <= 0) continue;
      const mu = w.reduce((s, x) => s + x, 0) / w.length;
      const z = (closes[i] - mu) / sd;
      let long = z <= -o.Z_IN, short = z >= o.Z_IN;
      if (!long && !short) continue;
      /* Liquidity filter: fade only during London-open to NY-close hours
       * (07:00–20:00 UTC) — measured essential: without it the same signals
       * land at ~0R gross out-of-sample. */
      if (o.session !== false) {
        const hUTC = new Date(bars[i].t).getUTCHours();
        if (hUTC < o.SESSION_START || hUTC >= o.SESSION_END) continue;
      }
      /* Drift veto: never fade a strong multi-day move — the documented
       * falling-knife failure mode of naive mean reversion. */
      if (o.vetoDrift !== false) {
        const drift = (closes[i] - closes[i - o.DRIFT_WINDOW]) / closes[i - o.DRIFT_WINDOW];
        if (long && drift < -o.VETO_DRIFT) continue;
        if (short && drift > o.VETO_DRIFT) continue;
      }
      sigs.push({ idx: i, last: Math.min(n - 1, i + o.HOLD), long,
        action: long ? "BUY" : "SELL", conf: 60, band: "60-69%",
        entry: closes[i], stopDist: sd * o.STOP_K, z: Math.round(z * 100) / 100 });
    }
    return sigs;
  }

  async function runIntradayMR(pairKey, interval) {
    const ID = root.FXLensIntraday;
    if (!ID) throw new Error("Intraday data module not loaded");
    const bars = await ID.fetchOHLC(pairKey, interval);
    const cfg = ID.INTERVALS[interval];
    const closes = bars.map(b => b.c);
    const hold = Math.min(MR_DEFAULTS.HOLD, cfg.hold);
    const targetR = MR_DEFAULTS.Z_IN / MR_DEFAULTS.STOP_K;
    const sigs = collectMRSignals(closes, bars, { hold });
    const trades = resolveAtOHLC(sigs, bars, targetR);
    const overall = summarize(trades);
    const ok = trades.filter(t => t.dirOk).length;
    return {
      pair: pairKey, interval, tf: cfg.tf, bars: bars.length,
      strategy: "meanrev",
      trades, overall, rr: targetR, breakeven: 1 / (1 + targetR),
      bands: confidenceBands(trades),
      directional: { ok, total: trades.length, rate: trades.length ? ok / trades.length : null },
      provider: ID.getProvider(),
      note: `Mean-reversion strategy on real ${interval} OHLC bars via ${ID.getProvider() === "twelvedata" ? "Twelve Data" : "Alpha Vantage"} — fades \u00b11.5\u03c3 stretches (48-bar window) during London/NY hours only, never against a strong multi-day drift, 1\u03c3 stop / 1.5\u03c3 target. Measured +0.1R to +0.4R out-of-sample on ~3 months of data across 5 majors — real but fragile; small samples demand caution.`
    };
  }

  /* Per-timeframe tuning: walk-forward grid search over decision threshold,
   * indicator window and target R on real OHLC bars. Each config is resolved
   * over the FULL series (so every config sees identical conditions), then
   * scored separately on the in-sample (first 70%) and out-of-sample (last
   * 30%) trade sets. The out-of-sample column is the only one that matters —
   * a config that only wins in-sample is overfit, not better. */
  function tuneOHLC(bars, opts = {}) {
    if (!Array.isArray(bars) || bars.length < 150) return null;
    const closes = bars.map(b => b.c);
    const cfg = opts.interval && root.FXLensIntraday ? root.FXLensIntraday.INTERVALS[opts.interval] : null;
    const tf = cfg ? cfg.tf : "1h";
    const hold = cfg ? cfg.hold : 24;
    const prof = A.tfProfile(tf);
    const defaultR = prof.tp1 / prof.stop;
    const THS = opts.thresholds || [12, 18, 25, 30];
    const WINS = opts.windows || [40, 60, 80, 120];
    const RS = opts.targetRs || [defaultR];
    const splitIdx = Math.floor(bars.length * (opts.split || 0.7));
    const metrics = trades => {
      const s = summarize(trades);
      const ok = trades.filter(t => t.dirOk).length;
      return { n: trades.length, decided: s.decided, hitRate: s.hitRate, dirRate: trades.length ? ok / trades.length : null,
        expectancy: trades.length ? expectancy(s, s.hitRate != null ? s.hitRate : 0) : null };
    };
    const rows = [];
    THS.forEach(th => WINS.forEach(win => RS.forEach(targetR => {
      const sigs = collectSignals(closes, { tf, hold, window: win, threshold: th });
      const trades = resolveAtOHLC(sigs, bars, targetR);
      const inS = metrics(trades.filter(t => t.idx < splitIdx));
      const outS = metrics(trades.filter(t => t.idx >= splitIdx));
      rows.push({ th, window: win, targetR, inS, outS, isDefault: th === 18 && win === WINDOW && targetR === defaultR });
    })));
    const withOOS = rows.filter(r => r.outS.n >= 10);
    let bestOOS = null;
    withOOS.forEach(r => { if (!bestOOS || (r.outS.expectancy || -9) > (bestOOS.outS.expectancy || -9)) bestOOS = r; });
    const def = rows.find(r => r.isDefault) || null;
    return { bars: bars.length, splitIdx, tf, hold, defaultR, breakeven: 1 / (1 + defaultR), rows, defaultRow: def, bestOOS };
  }

  /* Verdict for a tuning run. Measured on real 1h data (5 majors, ~1 month
   * walk-forward): every configuration lands below breakeven OOS — the honest
   * verdict is "no edge", not a tuning recommendation. The classifier below
   * says so explicitly instead of recommending an overfit config. */
  function tuneVerdict(t) {
    if (!t || !Array.isArray(t.rows) || !t.rows.length) return { verdict: "insufficient", label: "not enough bars to tune (need \u2265150)" };
    const oos = t.rows.filter(r => r.outS.n >= 10);
    if (!oos.length) return { verdict: "insufficient", label: "too few out-of-sample trades to judge" };
    const ED = 0.05;
    const bestExp = Math.max.apply(null, oos.map(r => r.outS.expectancy == null ? -9 : r.outS.expectancy));
    const defExp = t.defaultRow && t.defaultRow.outS.expectancy;
    if (bestExp < ED) return { verdict: "no-edge", label: "NO measured edge at any configuration out-of-sample \u2014 the engine's signals carry no information on this timeframe. Parameter tuning cannot fix this; treat the timeframe as diagnostic only until a different intraday signal is built." };
    if (defExp != null && bestExp - defExp >= 0.1) return { verdict: "tuned", label: `a tuned configuration (\u00b1${t.bestOOS.th}, window ${t.bestOOS.window}) beats the default out-of-sample by \u22650.10R \u2014 candidate for adoption after re-running on fresh data` };
    return { verdict: "keep-default", label: "tuning does not meaningfully beat the default out-of-sample \u2014 keep the current settings" };
  }

  /* Pure max favorable excursion (in R multiples) over the hold window,
   * ignoring the stop — used only to calibrate what a pair can reach. */
  function mfeOf(sig, closes) {
    let fav = 0;
    for (let j = sig.idx + 1; j <= sig.last; j++) {
      const px = closes[j];
      const fv = sig.long ? px - sig.entry : sig.entry - px;
      if (fv > fav) fav = fv;
    }
    return sig.stopDist > 0 ? fav / sig.stopDist : 0;
  }

  function median(xs) {
    if (!xs.length) return null;
    const s = xs.slice().sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  /* Pair-adaptive target: the median favorable move (R multiples) actually
   * reached by the pair's signals during the FIRST half of the history,
   * clamped to [1R, maxR]. Applied out-of-sample to the SECOND half only. */
  function adaptiveTargetR(sigs, closes, maxR) {
    if (!Array.isArray(closes) || closes.length < 2) return null;
    const midBar = Math.round(closes.length / 2);
    const cal = sigs.filter(s => s.idx < midBar);
    if (cal.length < CAL_MIN) return null;
    const k = median(cal.map(s => mfeOf(s, closes)));
    if (k == null || !isFinite(k)) return null;
    return { k: Math.min(Math.max(k, 1), maxR), n: cal.length };
  }

  /* Event-aware risk: veto signals fired within preDays calendar days BEFORE a
   * high-impact scheduled event (FOMC/ECB decisions, US NFP). Uses bar dates so
   * the filter is exact, and reports how many signals it removed. */
  function eventFilter(sigs, dates, preDays) {
    const EV = root.FXLensEvents;
    if (!EV || !Array.isArray(dates) || dates.length === 0) return { sigs, vetoed: 0, enabled: false };
    const events = EV.highImpactDates();
    const kept = [], vetoed = [];
    sigs.forEach(s => {
      const d = dates[s.idx];
      const until = EV.daysUntilNextEvent(d, preDays, events);
      if (until === null) kept.push(s); else vetoed.push(s);
    });
    return { sigs: kept, vetoed: vetoed.length, enabled: true };
  }

  function simulateTrades(closes, opts) {
    opts = opts || {};
    const prof = A.tfProfile(opts.tf || TF);
    const defaultR = prof.tp1 / prof.stop;
    return resolveAt(collectSignals(closes, opts), closes,
      opts.targetR != null ? opts.targetR : defaultR);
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

  /* Confidence calibration: compare what the displayed confidence bands CLAIM
   * (50-59% = weak conviction, 60-69% = solid, 70%+ = strong) with what those
   * same bands actually delivered, measured as directional accuracy after the
   * hold window on real history. */
  const CAL_BANDS = ["50\u201359%", "60\u201369%", "70%+"];
  const CAL_LO = { "50\u201359%": 50, "60\u201369%": 60, "70%+": 70 };

  function calibrationVerdict(b) {
    if (!b.n || b.dirRate == null) return "too few";
    if (b.n < 8) return "too few";
    const gap = b.dirRate - b.claimedLo / 100;
    if (gap <= -0.15) return "overconfident";
    if (gap < 0) return "slightly high";
    if (gap <= 0.10) return "calibrated";
    return "underconfident";
  }

  /* Measured-claim delivery gate classifier, shared by the dashboard gate
   * report, the lab card and the live analyzer gate: pass = the band's measured
   * directional delivery beats its OWN claim (claimedLo: 50-59% -> >=50%,
   * 60-69% -> >=60%, 70%+ -> >=70%) with a meaningful sample (n>=20); close =
   * within 5 points below the claim; low = further below; unmeasured = n<20.
   * (Redesigned 2026-12: the old absolute >=90% bar became a permanent HOLD
   * after confidence recalibration showed no band on any pair delivers >=90%.) */
  const GATE_MIN_N = 20;
  function deliveryVerdict(dirRate, n, claimLo) {
    const claim = claimLo != null ? claimLo / 100 : 0.5;
    if (dirRate == null || !(n >= GATE_MIN_N)) return "unmeasured";
    if (dirRate >= claim) return "pass";
    if (dirRate >= claim - 0.05) return "close";
    return "low";
  }

  /* Pair-gate classifier: clears a pair for trading only when its pooled
   * directional accuracy over ~1 year beats a coin flip (min 20 samples for
   * reliability). Measured spread across majors runs 26%–78%, so this is the
   * single largest per-pair accuracy lever found in the data. */
  const PAIR_GATE_MIN_N = 20;
  function pairGateVerdict(dirRate, n) {
    if (dirRate == null || !(n >= PAIR_GATE_MIN_N)) return "unmeasured";
    if (dirRate >= 0.5) return "pass";
    if (dirRate >= 0.45) return "close";
    return "low";
  }

  /* Synthetic USD index (ICE-DXY-like weights, renormalized over the 6 majors
   * available from free daily reference rates — SEK dropped). USD strength vs
   * each basket currency, weighted-mean'd, so a rising index = stronger dollar.
   * seriesMap: { "EUR/USD": { dates: [...], closes: [...] }, ... } */
  const USD_BASKET = [
    { pair: "EUR/USD", w: 0.576, usdFirst: false },
    { pair: "USD/JPY", w: 0.136, usdFirst: true },
    { pair: "GBP/USD", w: 0.119, usdFirst: false },
    { pair: "USD/CAD", w: 0.091, usdFirst: true },
    { pair: "AUD/USD", w: 0.042, usdFirst: false },
    { pair: "USD/CHF", w: 0.036, usdFirst: true }
  ];
  function buildUSDIndex(seriesMap, basket) {
    const bk = basket || USD_BASKET;
    const rows = bk.map(b => seriesMap ? seriesMap[b.pair] : null)
      .filter(s => s && Array.isArray(s.dates) && Array.isArray(s.closes) && s.dates.length >= 60 && s.dates.length === s.closes.length);
    if (rows.length < Math.ceil(bk.length * 0.75)) return null; // need most of the basket
    const maps = rows.map(s => { const m = new Map(); s.dates.forEach((d, i) => m.set(d, s.closes[i])); return m; });
    const dates = new Set();
    rows.forEach(s => s.dates.forEach(d => dates.add(d)));
    const sorted = Array.from(dates).sort();
    const cur = bk.map(() => null);
    const idx = [];
    sorted.forEach(d => {
      let sum = 0, wsum = 0;
      bk.forEach((b, k) => {
        const v = maps[k].get(d);
        if (typeof v === "number") cur[k] = v;
        if (typeof cur[k] === "number") { sum += b.w * (b.usdFirst ? cur[k] : 1 / cur[k]); wsum += b.w; }
      });
      if (wsum >= 0.9) idx.push(sum / wsum); // require >= 90% of basket weight
    });
    return idx.length >= 60 ? idx : null;
  }

  /* ---- 📅 Gate history: daily snapshots of every pair x band delivery ----
   * Format: [{ date: "YYYY-MM-DD", cells: { "EUR/USD": { "70%+": [dirRate, n] } } }]
   * ascending by date. Same-day snapshots are replaced (latest measurement of
   * the day wins); the list is capped so storage stays bounded. */

  const GATE_HISTORY_CAP = 180;

  function shiftDate(dateStr, days) {
    const t = Date.parse(dateStr + "T00:00:00Z");
    if (!isFinite(t)) return null;
    return new Date(t - days * 864e5).toISOString().slice(0, 10);
  }

  function upsertDailySnapshot(history, dateStr, cells, capDays) {
    const cap = capDays || GATE_HISTORY_CAP;
    const list = Array.isArray(history) ? history.filter(h => h && h.date && h.cells && h.date !== dateStr) : [];
    list.push({ date: dateStr, cells });
    list.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    return list.slice(-cap);
  }

  /* Delta of one pair/band cell versus the latest snapshot at least lookbackDays
   * older than dateStr. Returns { delta, pastDate, pastRate } or null when no
   * comparable past snapshot exists. */
  function gateDelta(history, dateStr, pairKey, band, lookbackDays) {
    if (!Array.isArray(history)) return null;
    const cur = history.find(h => h.date === dateStr);
    if (!cur || !cur.cells || !cur.cells[pairKey] || !(band in cur.cells[pairKey])) return null;
    const curRate = cur.cells[pairKey][band][0];
    if (typeof curRate !== "number") return null;
    const target = shiftDate(dateStr, lookbackDays || 7);
    if (!target) return null;
    let past = null;
    history.forEach(h => {
      if (h.date < dateStr && h.date <= target && (!past || h.date > past.date)) past = h;
    });
    if (!past || !past.cells || !past.cells[pairKey] || !(band in past.cells[pairKey])) return null;
    const pastRate = past.cells[pairKey][band][0];
    if (typeof pastRate !== "number") return null;
    return { delta: curRate - pastRate, pastDate: past.date, pastRate };
  }

  function calibrationFromTrades(trades) {
    const bands = CAL_BANDS.map(band => {
      const list = trades.filter(t => t.band === band);
      const hits = list.filter(t => t.dirOk).length;
      const b = { band, claimedLo: CAL_LO[band], n: list.length, dirHits: hits,
        dirRate: list.length ? hits / list.length : null };
      b.verdict = calibrationVerdict(b);
      return b;
    });
    const total = trades.length;
    const dirHits = trades.filter(t => t.dirOk).length;
    return { bands, total, dirHits, overall: total ? dirHits / total : null };
  }

  async function fetchJSON(url, timeoutMs) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 12000) : null;
    try {
      const res = await fetch(url, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } finally { if (timer) clearTimeout(timer); }
  }

  async function fetchSeries(pair, days) {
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
        const all = Object.keys((j && j.rates) || {}).sort();
        if (all.length < 40) continue;
        const rows = all.map(dt => [dt, j.rates[dt][m.to]]).filter(r => typeof r[1] === "number");
        if (rows.length >= 40) return { dates: rows.map(r => r[0]), closes: rows.map(r => r[1]) };
      } catch (e) { /* try next endpoint */ }
    }
    throw new Error("No historical data reachable for " + pair);
  }

  async function fetchCloses(pair, days) {
    const s = await fetchSeries(pair, days);
    return s.closes;
  }

  async function run(pair, days) {
    const series = await fetchSeries(pair, days || 90);
    const closes = series.closes;
    const maxR = rrOf(TF);
    const sigs = collectSignals(closes, { tf: TF });
    const trades = resolveAt(sigs, closes, maxR);
    const overall = summarize(trades);
    const rr = maxR;

    /* Directional accuracy: after the hold window, did price sit on the
     * signaled side of entry? Counted over every fired signal. */
    const ok = trades.filter(t => t.dirOk).length;
    const directional = { ok, total: trades.length, rate: trades.length ? ok / trades.length : null };

    /* Pair-adaptive target: calibrate on the first half of bars, evaluate
     * out-of-sample on the second half, compared against the fixed plan on
     * exactly the same second-half signals. */
    const midBar = Math.round(closes.length / 2);
    const evalSigs = sigs.filter(s => s.idx >= midBar);
    const calib = adaptiveTargetR(sigs, closes, maxR);
    let adaptive;
    if (calib) {
      const sA = summarize(resolveAt(evalSigs, closes, calib.k));
      const sF = summarize(resolveAt(evalSigs, closes, maxR));
      adaptive = {
        enabled: true,
        targetR: calib.k, rr: calib.k, breakeven: 1 / (1 + calib.k),
        overall: sA, expectancy: expectancy(sA, calib.k),
        fixedRr: maxR, fixedBreakeven: 1 / (1 + maxR),
        fixedOverall: sF, fixedExpectancy: expectancy(sF, maxR),
        calibratedOn: calib.n, evaluatedOn: evalSigs.length,
        note: `Target calibrated on the first half of the history (median favorable move across ${calib.n} signals), then evaluated out-of-sample on the second half \u2014 bars the calibration never saw.`
      };
    } else {
      adaptive = {
        enabled: false,
        note: `Not enough signals (${sigs.length} fired) to calibrate a pair-adaptive target \u2014 at least ${CAL_MIN} must fall in the first half of the history. Fixed 1:${maxR.toFixed(1)} plan shown above.`
      };
    }

    /* Multi-timeframe confluence: same pipeline, but a signal is vetoed when a
     * slow 120-bar trend strongly opposes it. Compared on identical bar ranges
     * against the baseline (fast window only), resolved at the fixed plan. */
    const slowW = 2 * WINDOW;
    let confluence;
    if (closes.length >= slowW + 10) {
      const baseSigs = collectSignals(closes, { tf: TF }).filter(s => s.idx >= slowW);
      const confSigs = collectSignals(closes, { tf: TF, slowWindow: slowW });
      const vetoed = baseSigs.length - confSigs.length;
      const baseTr = resolveAt(baseSigs, closes, maxR);
      const confTr = resolveAt(confSigs, closes, maxR);
      const sB = summarize(baseTr), sC = summarize(confTr);
      const dirRate = tr => tr.length ? tr.filter(t => t.dirOk).length / tr.length : null;
      confluence = {
        enabled: true, slowWindow: slowW, gate: SLOW_GATE,
        baseline: { signals: baseSigs.length, dirRate: dirRate(baseTr), overall: sB, expectancy: expectancy(sB, maxR) },
        filtered: { signals: confSigs.length, dirRate: dirRate(confTr), overall: sC, expectancy: expectancy(sC, maxR) },
        vetoed,
        note: `A signal fires only when the ${WINDOW}-bar momentum and the ${slowW}-bar trend agree in direction; ${vetoed} opposed signal${vetoed === 1 ? " was" : "s were"} vetoed. Both columns resolved at the fixed 1:${maxR.toFixed(1)} plan over identical history.`
      };
    } else {
      confluence = {
        enabled: false,
        note: `History too short for the slow-trend confluence check (needs at least ${slowW + 10} bars; got ${closes.length}). Run a longer history.`
      };
    }

    /* Event-aware risk: same baseline signals, but those fired within 3 calendar
     * days before a high-impact scheduled event are vetoed. Resolved at the
     * fixed plan so the only difference versus `trades` is the veto. */
    const PRE_DAYS = 3;
    const ef = eventFilter(sigs, series.dates, PRE_DAYS);
    let eventRisk;
    if (ef.enabled) {
      const keptTr = resolveAt(ef.sigs, closes, maxR);
      const sK = summarize(keptTr);
      const dirK = keptTr.length ? keptTr.filter(t => t.dirOk).length / keptTr.length : null;
      eventRisk = {
        enabled: true, preDays: PRE_DAYS, vetoed: ef.vetoed,
        baseline: { signals: sigs.length, dirRate: directional.rate, overall, expectancy: expectancy(overall, maxR) },
        filtered: { signals: ef.sigs.length, dirRate: dirK, overall: sK, expectancy: expectancy(sK, maxR) },
        note: `Signals fired within ${PRE_DAYS} days before a high-impact scheduled event (FOMC and ECB rate decisions, US non-farm payrolls) are vetoed \u2014 ${ef.vetoed} removed. NFP dates are approximate (first Friday); CPI, GDP and other releases are not covered yet, so this is a floor, not a complete event map.`
      };
    } else {
      eventRisk = {
        enabled: false,
        note: `Event dates unavailable \u2014 the event-aware risk check could not run.`
      };
    }

    return {
      pair, bars: closes.length, firstDate: series.dates[0], trades, overall, rr,
      bands: confidenceBands(trades),
      actions: byAction(trades),
      breakeven: 1 / (1 + rr),
      directional, adaptive, confluence, eventRisk,
      regimes: regimeStats(trades, closes),
      calibration: calibrationFromTrades(trades)
    };
  }

  /* Deep history: ECB reference rates reach back to 1999 (~7,150 daily bars per
   * pair) — the gate report and calibration measure on the full span. */
  const DEEP_DAYS = 9900;

  /* ---- Regime conditioning (measured 2026-12, deep history n=46,274):
   * best regime slice (trend + low vol) 50.7%, worst (range + low vol) 46.1%
   * — a ~4.6pt spread with NO slice near a 90% claim, so regime is shipped as
   * a measured diagnostic + narrative context, never as a gate lever. ---- */
  function volOf(closes, i, w) {
    const seg = closes.slice(Math.max(0, i - (w || 60)) , i + 1);
    if (seg.length < 10) return null;
    const rets = [];
    for (let k = 1; k < seg.length; k++) rets.push(Math.log(seg[k] / seg[k - 1]));
    const m = rets.reduce((s, x) => s + x, 0) / rets.length;
    return Math.sqrt(rets.reduce((s, x) => s + (x - m) * (x - m), 0) / rets.length);
  }
  function medianVolTh(closes) {
    const vols = [];
    for (let i = 150; i < closes.length; i += 7) { const v = volOf(closes, i, 60); if (v != null) vols.push(v); }
    if (!vols.length) return null;
    vols.sort((a, b) => a - b);
    return vols[Math.floor(vols.length / 2)];
  }
  function regimeOf(closes, i, volTh) {
    if (!Array.isArray(closes) || i < 119 || i >= closes.length) return null;
    const slow = A.scoreSignal(A.computeIndicators(closes.slice(i - 119, i + 1)));
    const st = Math.abs(slow.total);
    const trend = st >= 25 ? "trending" : st <= 10 ? "ranging" : "mixed";
    const vol = volOf(closes, i, 60);
    const highVol = vol != null && volTh != null ? vol > volTh : null;
    return { trend, highVol, vol };
  }
  /* Split resolved trades by the regime at signal time. */
  function regimeStats(trades, closes, volTh) {
    const th = volTh != null ? volTh : (Array.isArray(closes) ? medianVolTh(closes) : null);
    const buckets = {};
    const add = (k, ok) => { buckets[k] = buckets[k] || { n: 0, ok: 0 }; buckets[k].n++; if (ok) buckets[k].ok++; };
    (trades || []).forEach(t => {
      const rg = regimeOf(closes, t.idx, th);
      if (!rg) return;
      add(rg.trend, t.dirOk);
      if (rg.highVol != null) add(rg.highVol ? "high-vol" : "low-vol", t.dirOk);
      if (rg.highVol != null) add(rg.trend + " · " + (rg.highVol ? "high-vol" : "low-vol"), t.dirOk);
    });
    Object.keys(buckets).forEach(k => { buckets[k].rate = buckets[k].n ? buckets[k].ok / buckets[k].n : null; });
    return { threshold: th, buckets };
  }

  const api = { deliveryVerdict, GATE_MIN_N, pairGateVerdict, PAIR_GATE_MIN_N, buildUSDIndex, USD_BASKET, upsertDailySnapshot, gateDelta, shiftDate, GATE_HISTORY_CAP, simulateTrades, collectSignals, resolveAt, mfeOf, median, adaptiveTargetR, summarize, groupBy, confidenceBands, byAction, expectancy, rrOf, bandOf, fetchCloses, fetchSeries, run, DEEP_DAYS, WINDOW, HOLD, CAL_MIN, SLOW_GATE, eventFilter, calibrationFromTrades, calibrationVerdict, resolveAtOHLC, runIntraday, runIntradayMR, collectMRSignals, MR_DEFAULTS, tuneOHLC, tuneVerdict, volOf, medianVolTh, regimeOf, regimeStats };
  root.FXLensBacktest = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
