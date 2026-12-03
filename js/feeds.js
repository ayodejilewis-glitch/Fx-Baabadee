/* FX Lens Pro — Live Forex Feeds
 * Pulls live reference rates from the free, key-less Frankfurter API (ECB data)
 * and computes the major cross pairs. Falls back to a built-in snapshot with a
 * gentle simulated walk when the network is unavailable, clearly labeled.
 */
(function (root) {
  "use strict";

  const API = "https://api.frankfurter.app";
  const CCY = ["EUR", "USD", "GBP", "JPY", "AUD", "CAD", "CHF", "NZD"];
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

  function fallbackHistory() {
    const base = Object.assign({ USD: 1 }, FALLBACK_USD);
    const dates = [], series = {};
    for (let i = 29; i >= 0; i--) dates.push(new Date(Date.now() - i * 864e5).toISOString().slice(0, 10));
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

  async function fetchLatest() {
    try {
      const res = await fetch(`${API}/latest?from=USD&to=${CCY.join(",")}`, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const j = await res.json();
      if (!j.rates) throw new Error("bad payload");
      return { rates: Object.assign({ USD: 1 }, j.rates), date: j.date, live: true, ts: Date.now() };
    } catch (e) {
      return { rates: Object.assign({ USD: 1 }, FALLBACK_USD), date: FALLBACK_DATE, live: false, ts: Date.now() };
    }
  }

  async function fetchHistory() {
    const start = new Date(Date.now() - 35 * 864e5).toISOString().slice(0, 10);
    try {
      const res = await fetch(`${API}/${start}..?from=USD&to=${CCY.filter(c => c !== "USD").join(",")}`, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const j = await res.json();
      const dates = Object.keys(j.rates).sort();
      const series = {};
      CCY.forEach(c => { series[c] = c === "USD" ? dates.map(() => 1) : dates.map(d => j.rates[d][c]).filter(v => v != null); });
      return { dates, series, live: true };
    } catch (e) {
      return fallbackHistory();
    }
  }

  async function refresh(force) {
    const [l, h] = await Promise.all([fetchLatest(), fetchHistory()]);
    const first = !latest;
    latest = l; history = h;
    if (first || force) emit(); else emit();
    return latest;
  }

  function getPair(major) {
    if (!latest) return null;
    const rate = crossRate(latest.rates, major.from, major.to);
    let chg = null, spark = null;
    if (history && history.series) {
      const sFrom = history.series[major.from], sTo = history.series[major.to];
      if (sFrom && sTo) {
        const n = Math.min(sFrom.length, sTo.length);
        spark = [];
        for (let i = 0; i < n; i++) spark.push(crossRate({ [major.from]: sFrom[i], [major.to]: sTo[i], USD: 1 }, major.from, major.to));
        const n30 = Math.min(30, spark.length);
        const now = spark[spark.length - 1], then = spark[spark.length - n30];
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

  const api = { CCY, MAJORS, refresh, onChange, getPair, convert, pipSize, pipValue, getLatest: () => latest, isLive: () => !!(latest && latest.live) };
  root.FXLensFeeds = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
