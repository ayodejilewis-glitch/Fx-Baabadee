/* Imperium-FX \u2014 Intraday OHLC data (Tier 2)
 * Optional real intraday bars via Twelve Data or Alpha Vantage. The API key
 * lives ONLY in this browser's localStorage \u2014 it is never committed to the
 * repository. Without a key, the Backtest Lab falls back to daily reference
 * rates (frankfurter) and every other feature keeps working.
 * Free-tier reality: Twelve Data \u2248 800 req/day (8/min), Alpha Vantage \u2248 25/day,
 * so responses are cached aggressively per pair+interval.
 */
(function (root) {
  "use strict";

  const STORE = "fxlens_intraday_v1";

  const INTERVALS = {
    "15m": { td: "15min", av: "15min", bars: 400, ttl: 10 * 60e3, tf: "15m", hold: 48, label: "15-minute \u2014 last ~4 days of 24/5 FX trading" },
    "1h":  { td: "1h",    av: "1h",    bars: 400, ttl: 30 * 60e3, tf: "1h",  hold: 24, label: "1-hour \u2014 last ~2 weeks of 24/5 FX trading" }
  };

  function settings() {
    try { return JSON.parse(root.localStorage.getItem(STORE) || "{}") || {}; }
    catch (e) { return {}; }
  }
  function save(s) {
    try { root.localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) { /* storage blocked */ }
  }

  function getKey() { return (settings().key || "").trim(); }
  function setKey(k) { const s = settings(); s.key = (k || "").trim(); save(s); }
  function getProvider() { return settings().provider || "twelvedata"; }
  function setProvider(p) { const s = settings(); s.provider = p; save(s); }
  function hasKey() { return !!getKey(); }

  async function fetchJSON(url, timeoutMs) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 15000) : null;
    try {
      const res = await fetch(url, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error(await friendlyHttpError(res));
      return await res.json();
    } finally { if (timer) clearTimeout(timer); }
  }

  /* Map provider HTTP errors to actionable guidance (401 = bad key, the
   * by-far-most-common failure when a fresh key is pasted). */
  async function friendlyHttpError(res) {
    let msg = "HTTP " + res.status;
    try { const j = await res.json(); if (j && j.message) msg += " \u2014 " + j.message; } catch (e) { /* body not JSON */ }
    if (res.status === 401) msg += " \u2014 the data provider rejected your API key. Re-copy the FULL key from your provider dashboard (Twelve Data keys are 32 characters, no spaces), make sure you verified your account email, then save it again in the Data source box. Daily resolution keeps working without a key.";
    if (res.status === 429) msg += " \u2014 free-tier rate limit reached; wait about a minute and run again.";
    return msg;
  }

  function cacheGet(cacheKey, ttl) {
    const c = settings().cache || {};
    const e = c[cacheKey];
    return (e && e.bars && Date.now() - e.t < ttl) ? e.bars : null;
  }
  function cachePut(cacheKey, bars) {
    const s = settings();
    const c = s.cache || {};
    c[cacheKey] = { t: Date.now(), bars };
    s.cache = c;
    save(s);
  }

  function bar(t, o, h, l, c) {
    const b = { t: Date.parse(t), o: +o, h: +h, l: +l, c: +c };
    return (isFinite(b.t) && isFinite(b.o) && isFinite(b.h) && isFinite(b.l) && isFinite(b.c)) ? b : null;
  }

  function normalizeTD(j) {
    if (j && j.status === "error") throw new Error("Twelve Data: " + (j.message || "request failed"));
    const vals = j && j.values;
    if (!Array.isArray(vals) || !vals.length) throw new Error("Twelve Data returned no bars (check symbol/plan \u2014 forex intraday needs a free key)");
    return vals.map(v => bar(v.datetime.replace(" ", "T") + "Z", v.open, v.high, v.low, v.close))
      .filter(Boolean).sort((a, b) => a.t - b.t);
  }

  function normalizeAV(j, interval) {
    if (j && (j["Error Message"] || j["Information"] || j["Note"])) {
      throw new Error("Alpha Vantage: " + (j["Error Message"] || j["Information"] || j["Note"]).slice(0, 120));
    }
    const series = j && j["Time Series FX (" + interval + ")"];
    if (!series) throw new Error("Alpha Vantage returned no bars (daily limit is 25/day \u2014 try again later or switch provider)");
    return Object.keys(series).map(dt => bar(dt.replace(" ", "T") + "Z", series[dt]["1. open"], series[dt]["2. high"], series[dt]["3. low"], series[dt]["4. close"]))
      .filter(Boolean).sort((a, b) => a.t - b.t);
  }

  async function fetchOHLC(pairKey, interval) {
    const cfg = INTERVALS[interval];
    if (!cfg) throw new Error("Unsupported interval: " + interval);
    const clean = (pairKey || "").toUpperCase().replace("/", "");
    if (!/^[A-Z]{6}$/.test(clean)) throw new Error("Unsupported pair: " + pairKey);
    const cacheKey = interval + ":" + clean;
    const cached = cacheGet(cacheKey, cfg.ttl);
    if (cached) return cached;
    const apiKey = getKey();
    if (!apiKey) throw new Error("No API key set \u2014 add one in the Data source box above, or switch to Daily resolution.");
    const prov = getProvider();
    let bars;
    if (prov === "twelvedata") {
      const symbol = clean.slice(0, 3) + "/" + clean.slice(3);
      const url = "https://api.twelvedata.com/time_series?symbol=" + encodeURIComponent(symbol) +
        "&interval=" + cfg.td + "&outputsize=" + cfg.bars + "&apikey=" + encodeURIComponent(apiKey);
      bars = normalizeTD(await fetchJSON(url));
    } else {
      const url = "https://www.alphavantage.co/query?function=FX_INTRADAY&from_symbol=" + clean.slice(0, 3) +
        "&to_symbol=" + clean.slice(3) + "&interval=" + cfg.av + "&outputsize=full&apikey=" + encodeURIComponent(apiKey);
      bars = normalizeAV(await fetchJSON(url), cfg.av);
    }
    if (bars.length < 70) throw new Error("Provider returned only " + bars.length + " bars \u2014 need at least 70 for a meaningful backtest.");
    cachePut(cacheKey, bars);
    return bars;
  }

  const api = { INTERVALS, getKey, setKey, getProvider, setProvider, hasKey, fetchOHLC, normalizeTD, normalizeAV, friendlyHttpError };
  root.FXLensIntraday = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
