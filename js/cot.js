/* Imperium-FX — COT positioning (CFTC Commitments of Traders, free Socrata API).
 * Non-commercial net positioning per currency (CME futures), expressed as a
 * z-score against ~3 years of weekly history. Extremes (|z| >= 1.5) mark
 * crowded trades. Measured on 2021–2026 data (6 currencies, ~1,500 pair-weeks):
 * following positioning or its weekly change is a coin flip (~50%), but
 * betting AGAINST a crowded extreme went the right way 59.0% of 20-day
 * windows (n=261; GBP 72%, CHF 65%, AUD 63%, CAD 60%) — that measured rule,
 * and nothing broader, is what the analyzer uses. Data updates weekly
 * (report Tuesday, published Friday); cached locally for 24h. */
(function (root) {
  "use strict";

  const DATASET = "6dca-aqww";           // CFTC legacy futures-only report
  const HOST = "https://publicreporting.cftc.gov/resource/" + DATASET + ".json";
  const MARKETS = {
    EUR: "EURO FX - CHICAGO MERCANTILE EXCHANGE",
    JPY: "JAPANESE YEN - CHICAGO MERCANTILE EXCHANGE",
    GBP: "BRITISH POUND - CHICAGO MERCANTILE EXCHANGE",
    CHF: "SWISS FRANC - CHICAGO MERCANTILE EXCHANGE",
    CAD: "CANADIAN DOLLAR - CHICAGO MERCANTILE EXCHANGE",
    AUD: "AUSTRALIAN DOLLAR - CHICAGO MERCANTILE EXCHANGE"
  };
  const Z_WINDOW = 156;                  // ~3 years of weekly reports
  const EXTREME_Z = 1.5;                 // measured threshold (59.0% against, n=261)
  const TTL = 24 * 60 * 60 * 1000;       // weekly data — refresh daily
  const STORE = "fxlens_cot_v1";
  const LIMIT = 300;                     // ~5.7 years of weekly rows

  function settings() {
    try { return JSON.parse(root.localStorage.getItem(STORE) || "{}") || {}; }
    catch (e) { return {}; }
  }
  function save(s) {
    try { root.localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) { /* storage blocked */ }
  }

  function zscore(nets, i, win) {
    const w = win || Z_WINDOW;
    if (i < w || i >= nets.length) return null;
    const seg = nets.slice(i - w, i + 1);
    const m = seg.reduce((s, x) => s + x, 0) / seg.length;
    const sd = Math.sqrt(seg.reduce((s, x) => s + (x - m) * (x - m), 0) / seg.length);
    return sd > 0 ? (nets[i] - m) / sd : null;
  }

  /* "long" = crowd is long (net-z high) — calls buying this currency fight the
   * measurement; "short" = crowd is short; null = not crowded / not enough data. */
  function extremeOf(z, th) {
    if (z == null || Math.abs(z) < (th || EXTREME_Z)) return null;
    return z > 0 ? "long" : "short";
  }

  function parseRows(rows) {
    const sorted = rows.slice().sort((a, b) =>
      String(a.report_date_as_yyyy_mm_dd).localeCompare(String(b.report_date_as_yyyy_mm_dd)));
    const dates = sorted.map(r => String(r.report_date_as_yyyy_mm_dd).slice(0, 10));
    const nets = sorted.map(r => (+r.noncomm_positions_long_all) - (+r.noncomm_positions_short_all));
    return { dates, nets };
  }

  function summarize(dates, nets) {
    if (!dates.length) return null;
    const i = nets.length - 1;
    return { date: dates[i], net: nets[i], z: zscore(nets, i) };
  }

  async function fetchCcy(ccy) {
    const market = MARKETS[ccy];
    if (!market) throw new Error("No COT futures market mapped for " + ccy);
    const sel = "$select=report_date_as_yyyy_mm_dd,noncomm_positions_long_all,noncomm_positions_short_all";
    const url = HOST + "?" + sel + "&market_and_exchange_names=" + encodeURIComponent(market) +
      "&$limit=" + LIMIT + "&$order=report_date_as_yyyy_mm_dd DESC";
    const res = await fetch(url);
    if (!res.ok) throw new Error("COT HTTP " + res.status);
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length < Z_WINDOW / 4) throw new Error("COT: insufficient rows for " + ccy);
    const { dates, nets } = parseRows(rows);
    return summarize(dates, nets);
  }

  /* Full weekly series per currency (for the walk-forward model's COT feature).
   * Separate store from the summary cache so the crowd veto stays untouched. */
  const SERIES_STORE = "fxlens_cot_series_v1";
  function readSeriesStore() {
    try { return JSON.parse(root.localStorage.getItem(SERIES_STORE) || "{}") || {}; }
    catch (e) { return {}; }
  }
  async function fetchSeriesCcy(ccy) {
    const market = MARKETS[ccy];
    if (!market) throw new Error("No COT futures market mapped for " + ccy);
    const s = readSeriesStore();
    const c = s[ccy];
    if (c && Array.isArray(c.dates) && c.dates.length && Date.now() - c.t < TTL) {
      return { dates: c.dates, nets: c.nets };
    }
    const sel = "$select=report_date_as_yyyy_mm_dd,noncomm_positions_long_all,noncomm_positions_short_all";
    const url = HOST + "?" + sel + "&market_and_exchange_names=" + encodeURIComponent(market) +
      "&$limit=" + LIMIT + "&$order=report_date_as_yyyy_mm_dd DESC";
    const res = await fetch(url);
    if (!res.ok) throw new Error("COT HTTP " + res.status);
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length < Z_WINDOW / 4) throw new Error("COT: insufficient rows for " + ccy);
    const out = parseRows(rows);
    s[ccy] = { t: Date.now(), dates: out.dates, nets: out.nets };
    try { root.localStorage.setItem(SERIES_STORE, JSON.stringify(s)); } catch (e) { /* storage blocked */ }
    return out;
  }

  /* Positioning z of `ccy`'s most recent weekly report on or before date `d`. */
  function zAt(dates, nets, d, win) {
    if (!Array.isArray(dates) || !Array.isArray(nets) || dates.length !== nets.length || !dates.length) return null;
    let lo = 0, hi = dates.length - 1, idx = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (String(dates[m]) <= d) { idx = m; lo = m + 1; } else hi = m - 1;
    }
    if (idx < 0) return null;
    return zscore(nets, idx, win);
  }

  /* Per-bar model feature over the pair's own date axis: z(base leg) − z(quote
   * leg). Legs without a COT market (USD) contribute 0; unavailable history
   * contributes 0 so early bars stay usable (the feature simply carries no
   * information there). Positive = crowd long the base currency. */
  function zFeature(dates, base, quote, win) {
    if (!Array.isArray(dates)) return null;
    return dates.map(d => {
      const zb = base ? zAt(base.dates, base.nets, d, win) : null;
      const zq = quote ? zAt(quote.dates, quote.nets, d, win) : null;
      return (zb == null ? 0 : zb) - (zq == null ? 0 : zq);
    });
  }

  /* Fetch all mapped currencies in parallel, with a 24h localStorage cache. */
  async function fetchAll(force) {
    const now = Date.now();
    const s = settings();
    if (!force && s.t && now - s.t < TTL && s.data) return s.data;
    const data = {};
    await Promise.all(Object.keys(MARKETS).map(async ccy => {
      try { data[ccy] = await fetchCcy(ccy); } catch (e) { data[ccy] = null; }
    }));
    if (Object.keys(data).some(k => data[k])) {
      save({ t: now, data });
      return data;
    }
    return s.data || data; // all failed — fall back to any stale cache
  }

  const api = { DATASET, MARKETS, Z_WINDOW, EXTREME_Z, TTL, zscore, extremeOf, fetchCcy, fetchAll, summarize, parseRows, fetchSeriesCcy, zAt, zFeature, SERIES_STORE };
  root.FXLensCOT = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
