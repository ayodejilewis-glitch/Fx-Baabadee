/* Imperium-FX — Live Forex Feeds
 * Pulls live reference rates with multiple free, key-less endpoints tried in
 * order (Frankfurter/ECB on both domains, then ExchangeRate-API), and computes
 * the major cross pairs. Falls back to a built-in snapshot with a gentle
 * simulated walk when no network is available, clearly labeled.
 */
(function (root) {
  "use strict";

  const CCY = ["EUR", "USD", "GBP", "JPY", "AUD", "CAD", "CHF", "NZD"];
  const CCY_PARAM = CCY.filter(c => c !== "USD").join(",");
  const MAJORS = [
    { pair: "EUR/USD", from: "EUR", to: "USD", pip: 4 },
    { pair: "GBP/USD", from: "GBP", to: "USD", pip: 4 },
    { pair: "USD/JPY", from: "USD", to: "JPY", pip: 2 },
    { pair: "USD/CHF", from: "USD", to: "CHF", pip: 4 },
    { pair: "AUD/USD", from: "AUD", to: "USD", pip: 4 },
    { pair: "NZD/USD", from: "NZD", to: "USD", pip: 4 },
    { pair: "USD/CAD", from: "USD", to: "CAD", pip: 4 },
    { pair: "EUR/GBP", from: "EUR", to: "GBP", pip: 4 },
    { pair: "EUR/JPY", from: "EUR", to: "JPY", pip: 2 },
    { pair: "GBP/JPY", from: "GBP", to: "JPY", pip: 2 }
  ];

  // Offline fallback snapshot (approximate reference levels) — clearly labeled when used.
  const FALLBACK_USD = { EUR: 0.9210, GBP: 0.7860, JPY: 149.60, AUD: 1.5230, CAD: 1.3570, CHF: 0.8840, NZD: 1.5480 };
  const FALLBACK_DATE = "2024-06-14";

  function fallbackHistory(baseRates, days) {
    const base = baseRates || Object.assign({ USD: 1 }, FALLBACK_USD);
    const n = Math.max(5, Math.min(90, days || 30));
    const dates = [], series = {};
    for (let i = n - 1; i >= 0; i--) dates.push(new Date(Date.now() - i * 864e5).toISOString().slice(0, 10));
    CCY.forEach(c => {
      const arr = [];
      for (let i = 0; i < dates.length; i++) {
        const drift = Math.sin(i / 4.5 + c.charCodeAt(0)) * 0.006;
        arr.push((base[c] || 1) * (1 + drift));
      }
      series[c] = arr;
    });
    return { dates, series, live: false };
  }

  // Seed with the offline snapshot so the app is functional before the first fetch.
  let latest = { rates: Object.assign({ USD: 1 }, FALLBACK_USD), date: FALLBACK_DATE, live: false, ts: Date.now() };
  let history = fallbackHistory();
  let listeners = [];

  function onChange(fn) { listeners.push(fn); }
  function emit() { listeners.forEach(f => { try { f(latest, history); } catch (e) { /* noop */ } }); }

  function crossRate(rates, from, to) {
    if (from === to) return 1;
    const rFrom = from === "USD" ? 1 : rates[from];
    const rTo = to === "USD" ? 1 : rates[to];
    if (!rFrom || !rTo) return null;
    return rTo / rFrom; // rate[r] = units of r per 1 USD → units of to per 1 from
  }

  async function fetchJSON(url, timeoutMs) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 8000) : null;
    try {
      const res = await fetch(url, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /* Latest rates: units of currency per 1 USD. Tries endpoints in order. */
  async function fetchLatest() {
    const endpoints = [
      {
        url: `https://api.frankfurter.dev/v1/latest?base=USD&symbols=${CCY_PARAM}`,
        parse: j => (j && j.rates) || null, date: j => j.date
      },
      {
        url: `https://api.frankfurter.app/latest?from=USD&to=${CCY_PARAM}`,
        parse: j => (j && j.rates) || null, date: j => j.date
      },
      {
        url: "https://open.er-api.com/v6/latest/USD",
        parse: j => {
          if (!j || !j.rates || j.result !== "success") return null;
          const picked = {};
          CCY.forEach(c => { if (c !== "USD" && typeof j.rates[c] === "number") picked[c] = j.rates[c]; });
          return Object.keys(picked).length >= 6 ? picked : null;
        },
        date: j => (j.time_last_update_utc || "").slice(5, 16)
      }
    ];
    for (const ep of endpoints) {
      try {
        const j = await fetchJSON(ep.url);
        const rates = ep.parse(j);
        if (rates) return { rates: Object.assign({ USD: 1 }, rates), date: ep.date(j), live: true, ts: Date.now() };
      } catch (e) { /* try next endpoint */ }
    }
    return { rates: Object.assign({ USD: 1 }, FALLBACK_USD), date: FALLBACK_DATE, live: false, ts: Date.now() };
  }

  let rangeDays = 30;

  async function fetchHistory(days) {
    days = days || rangeDays;
    const start = new Date(Date.now() - (days + 5) * 864e5).toISOString().slice(0, 10);
    const endpoints = [
      `https://api.frankfurter.dev/v1/${start}..?base=USD&symbols=${CCY_PARAM}`,
      `https://api.frankfurter.app/${start}..?from=USD&to=${CCY_PARAM}`
    ];
    for (const url of endpoints) {
      try {
        const j = await fetchJSON(url);
        if (!j || !j.rates) continue;
        const dates = Object.keys(j.rates).sort();
        if (dates.length < 5) continue;
        const series = {};
        CCY.forEach(c => {
          series[c] = c === "USD" ? dates.map(() => 1) : dates.map(d => j.rates[d][c]).filter(v => v != null);
        });
        return { dates, series, live: true, days };
      } catch (e) { /* try next endpoint */ }
    }
    /* No history source: synthesize a gentle walk around the *current* live
       rates so sparklines stay meaningful. Marked live:false (estimated). */
    return fallbackHistory(latest ? latest.rates : null, days);
  }

  async function refresh(force) {
    const [l, h] = await Promise.all([fetchLatest(), fetchHistory()]);
    const first = !latest;
    latest = l; history = h;
    if (first || force) emit(); else emit();
    return latest;
  }

  /* Change the sparkline/history window (7 / 30 / 90 days) and refetch. */
  async function setRange(days) {
    days = Math.max(5, Math.min(365, Math.round(days) || 30));
    rangeDays = days;
    history = await fetchHistory(days);
    emit();
    return history;
  }

  function getRange() { return rangeDays; }

  /* ---- intraday tick engine ----
   * Free key-less FX APIs publish reference rates at most once per day, so
   * polling alone never visibly moves. To keep the board dynamic we anchor
   * every pair to the real live rate and apply a bounded, mean-reverting
   * simulated micro-movement (±~0.15%) that ticks every few seconds.
   * Conversions, pip values and journal P/L always use the REAL base rates —
   * simulation affects display only, and is labeled as such in the UI. */
  const sim = { enabled: false, intervalMs: 3000, timer: null, offsets: {}, prev: {} };

  function pairKey(m) { return m.pair; }

  function stepOffsets() {
    MAJORS.forEach(m => {
      const vol = 0.0006;
      let o = sim.offsets[m.pair] || 0;
      o = o * 0.9 + (Math.random() - 0.5) * vol * 2;
      o = Math.max(-0.0016, Math.min(0.0016, o)); // clamp to ±0.16%
      sim.prev[m.pair] = sim.offsets[m.pair] || 0;
      sim.offsets[m.pair] = o;
    });
  }

  function startTicking(intervalMs) {
    if (intervalMs) sim.intervalMs = intervalMs;
    if (sim.timer) return;
    sim.enabled = true;
    sim.timer = setInterval(() => { stepOffsets(); emit(); }, sim.intervalMs);
  }

  function stopTicking() {
    sim.enabled = false;
    if (sim.timer) { clearInterval(sim.timer); sim.timer = null; }
  }

  function simActive() { return sim.enabled; }
  function currentOffset(pair) { return sim.offsets[pair] || 0; }
  function tickDirection(pair) {
    const cur = sim.offsets[pair] || 0, prev = sim.prev[pair] || 0;
    if (cur > prev + 1e-9) return 1;
    if (cur < prev - 1e-9) return -1;
    return 0;
  }

  function getPair(major) {
    if (!latest) return null;
    const baseRate = crossRate(latest.rates, major.from, major.to);
    if (baseRate == null) return null;
    const rate = baseRate * (1 + (sim.enabled ? (sim.offsets[major.pair] || 0) : 0));
    let chg = null, spark = null;
    if (history && history.series) {
      const sFrom = history.series[major.from], sTo = history.series[major.to];
      if (sFrom && sTo) {
        const n = Math.min(sFrom.length, sTo.length);
        spark = [];
        for (let i = 0; i < n; i++) spark.push(crossRate({ [major.from]: sFrom[i], [major.to]: sTo[i], USD: 1 }, major.from, major.to));
        const then = spark[0], now = spark[spark.length - 1];
        if (now && then) chg = (now - then) / then * 100;
      }
    }
    return { rate, chg, spark, live: latest.live };
  }

  function convert(amount, from, to) {
    if (!latest) return null;
    const r = crossRate(latest.rates, from, to);
    return r == null ? null : amount * r;
  }

  function pipSize(pair) {
    const m = MAJORS.find(m => m.pair === pair || m.pair.replace("/", "") === pair);
    return m ? m.pip : 4;
  }

  /* One pip value in quote currency per 1 standard lot (100k units). */
  function pipValue(pair, lots) {
    const base = pair.replace("/", "").slice(0, 3);
    const quote = pair.replace("/", "").slice(3, 6);
    const pipDecimals = pipSize(pair);
    const pip = Math.pow(10, -pipDecimals);
    const contract = 100000 * (lots || 1);
    let valueInQuote = contract * pip;
    // convert quote → USD for display
    let usd = valueInQuote;
    if (latest && quote !== "USD") {
      const qPerUsd = latest.rates[quote];
      if (qPerUsd) usd = valueInQuote / qPerUsd;
    }
    return { quote, valueInQuote, usd, pip };
  }

  const api = { CCY, MAJORS, refresh, setRange, getRange, onChange, getPair, convert, pipSize, pipValue, getLatest: () => latest, isLive: () => !!(latest && latest.live), startTicking, stopTicking, simActive, currentOffset, tickDirection };
  root.FXLensFeeds = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
