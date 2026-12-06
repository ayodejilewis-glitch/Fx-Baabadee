/* Imperium-FX — central-bank policy rates (BIS WS_CBPOL, free public API).
 * Daily end-of-period policy rates for the 8 major currencies, used for the
 * carry-context line in the verdict narrative (base minus quote differential).
 *
 * Measured (2026-12, 10 majors, 730d walk-forward): adding the rate
 * differential as a model feature was model-NEUTRAL (55.2% kept-rate with and
 * without, n=810) — the differential is near-constant on a 2-year window and
 * collinear with the bias term. So it ships as trader context in the
 * narrative, NOT as a model feature or a veto. Cached locally for 24h.
 */
(function (root) {
  "use strict";

  const HOST = "https://stats.bis.org/api/v1/data/WS_CBPOL/";
  const AREAS = { USD: "US", EUR: "XM", JPY: "JP", GBP: "GB", CHF: "CH", AUD: "AU", CAD: "CA", NZD: "NZ" };
  const START = "2023-06";               // model window is 2y; a little headroom
  const TTL = 24 * 60 * 60 * 1000;
  const STORE = "fxlens_rates_v1";

  function readStore() {
    try { return JSON.parse(root.localStorage.getItem(STORE) || "{}") || {}; }
    catch (e) { return {}; }
  }

  /* Quote-aware CSV field split (BIS COMPILATION/TITLE fields contain commas). */
  function splitCsv(line) {
    const out = [];
    let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === "\"" && line[i + 1] === "\"") { cur += "\""; i++; }
        else if (c === "\"") q = false;
        else cur += c;
      } else if (c === "\"") q = true;
      else if (c === ",") { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    return out;
  }

  /* CSV -> { US: [["2023-06-01", 5.06], ...] sorted by date, ... } (XM aliased to EUR too). */
  function parseCsv(text) {
    const lines = String(text || "").trim().split("\n");
    const byArea = {};
    for (let k = 1; k < lines.length; k++) {
      const f = splitCsv(lines[k]);
      const area = f[1], d = f[10], v = parseFloat(f[11]);
      if (!area || !d || !isFinite(v)) continue;
      (byArea[area] = byArea[area] || []).push([d, v]);
    }
    for (const a of Object.keys(byArea)) byArea[a].sort((x, y) => x[0].localeCompare(y[0]));
    if (byArea.XM && !byArea.EU) byArea.EU = byArea.XM;
    return byArea;
  }

  /* Last policy rate on or before date d (step function lookup). */
  function rateAt(steps, d) {
    if (!Array.isArray(steps) || !steps.length || !d) return null;
    let lo = 0, hi = steps.length - 1, ans = null;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (steps[m][0] <= d) { ans = steps[m][1]; lo = m + 1; } else hi = m - 1;
    }
    return ans;
  }

  async function fetchPolicyRates(force) {
    const s = readStore();
    if (!force && s.t && Date.now() - s.t < TTL && s.data) return s.data;
    const url = HOST + "D." + Object.keys(AREAS).map(k => AREAS[k]).join("+") +
      "/all?format=csv&startPeriod=" + START;
    const res = await fetch(url);
    if (!res.ok) throw new Error("BIS HTTP " + res.status);
    const data = parseCsv(await res.text());
    const have = Object.keys(AREAS).every(k => data[AREAS[k]]);
    if (!have) throw new Error("BIS: incomplete area coverage");
    try { root.localStorage.setItem(STORE, JSON.stringify({ t: Date.now(), data })); } catch (e) { /* storage blocked */ }
    return data;
  }

  /* Carry context for a pair: latest base minus quote policy rate. */
  function differential(pairKey, data) {
    if (!data) return null;
    const raw = String(pairKey || "").toUpperCase().replace(/[^A-Z]/g, "");
    if (raw.length !== 6) return null;
    const base = raw.slice(0, 3), quote = raw.slice(3);
    const ba = AREAS[base], qa = AREAS[quote];
    if (!ba || !qa) return null;
    /* BIS area codes (EUR is XM, aliased to EU by parseCsv); try both. */
    const bs = data[ba] || (base === "EUR" ? data.EU : null) || null;
    const qs = data[qa] || (quote === "EUR" ? data.EU : null) || null;
    if (!Array.isArray(bs) || !bs.length || !Array.isArray(qs) || !qs.length) return null;
    const baseRate = bs[bs.length - 1][1], quoteRate = qs[qs.length - 1][1];
    return { base, quote, baseRate, quoteRate, diff: baseRate - quoteRate };
  }

  const api = { HOST, AREAS, START, TTL, STORE, splitCsv, parseCsv, rateAt, fetchPolicyRates, differential };
  root.FXLensRates = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
