/* Imperium-FX — Economic Calendar with expert analysis
 * Primary source: ForexFactory weekly JSON feed (this week; older "next/last
 * week" feeds were retired by the provider). Fallback: a curated schedule
 * generated from official central-bank dates and recurring US release patterns
 * (marked "≈" — verify exact times), generated for last month, the current
 * month and next month so past periods stay reviewable.
 * Past review: every fetch is merged into a persistent local archive
 * (localStorage) so previously seen events — impact, forecast, previous and
 * actual when the source publishes one — remain available for past periods.
 * Every event carries an expert brief: why it moves markets, how pros trade
 * it, most-affected pairs, and an expected volatility rating.
 */
(function (root) {
  "use strict";

  const FF_BASE = "https://nfs.faireconomy.media";
  const CCYS = ["USD", "EUR", "GBP", "JPY", "AUD", "CAD", "CHF", "NZD", "CNY", "All"];

  /* ---------------- curated fallback schedule ---------------- */

  // Official decision dates (UTC): FOMC 14:00 ET ≈ 19:00 UTC; ECB 14:15 CET ≈ 13:15 UTC.
  const FOMC_2026 = ["2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17", "2026-07-29", "2026-09-16", "2026-10-28", "2026-12-09"];
  // 2027 FOMC meetings are the published tentative schedule (approx).
  const FOMC_2027 = ["2027-01-27", "2027-03-17", "2027-04-28", "2027-06-16", "2027-07-28", "2027-09-15", "2027-10-27", "2027-12-08"];
  const ECB_DATES = ["2026-12-17", "2027-02-04", "2027-03-18", "2027-04-29", "2027-06-10", "2027-07-22", "2027-09-09", "2027-10-28", "2027-12-16"];
  // Other central banks: scheduled decision dates (approx — verify exact times).
  const BOE_DATES = ["2026-12-17", "2027-02-04", "2027-03-18", "2027-05-06", "2027-06-17", "2027-08-05", "2027-09-16", "2027-11-04", "2027-12-16"];
  const BOJ_DATES = ["2026-12-18", "2027-01-27", "2027-03-19", "2027-05-01", "2027-06-17", "2027-07-30", "2027-09-17", "2027-10-28", "2027-12-17"];
  const RBA_DATES = ["2026-12-08", "2027-02-02", "2027-03-16", "2027-05-04", "2027-06-15", "2027-08-10", "2027-09-28", "2027-11-02", "2027-12-07"];
  const BOC_DATES = ["2026-12-09", "2027-01-27", "2027-03-10", "2027-04-14", "2027-06-02", "2027-07-14", "2027-09-08", "2027-10-27", "2027-12-08"];
  const SNB_DATES = ["2026-12-10", "2027-03-18", "2027-06-17", "2027-09-23", "2027-12-09"];

  function bankDates(dates, isoTime) {
    // Zero-pad the hour: "T3:00:00Z" is an Invalid Date in strict ISO parsing.
    const parts = isoTime.split(":");
    const t = [String(Number(parts[0])).padStart(2, "0"), parts[1] || "00", parts[2] || "00"].join(":");
    return dates.map(s => new Date(s + "T" + t));
  }

  function nthWeekdayOfMonth(year, month, weekday, n) {
    const d = new Date(Date.UTC(year, month, 1));
    let count = 0;
    while (d.getUTCMonth() === month) {
      if (d.getUTCDay() === weekday && ++count === n) return d;
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return null;
  }

  function aroundDay(year, month, day, weekday) {
    const d = new Date(Date.UTC(year, month, day));
    for (let i = 0; i < 7; i++) { if (d.getUTCDay() === weekday) return d; d.setUTCDate(d.getUTCDate() + 1); }
    return d;
  }

  function atUTC(d, h, m) { const x = new Date(d); x.setUTCHours(h, m, 0, 0); return x; }

  /* Builds a curated fallback calendar for the current and next month. */
  function curatedEvents(now) {
    const ev = [];
    const push = (date, currency, title, impact, approx) => ev.push({
      title, currency, date, impact, forecast: "", previous: "", approx: !!approx, source: "curated"
    });
    for (const mOff of [-1, 0, 1]) {
      const ref = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + mOff, 1));
      const y = ref.getUTCFullYear(), m = ref.getUTCMonth();

      const nfp = nthWeekdayOfMonth(y, m, 5, 1);
      if (nfp) {
        push(atUTC(nfp, 13, 30), "USD", "Non-Farm Employment Change (NFP)", "High", true);
        push(atUTC(nfp, 13, 30), "USD", "Unemployment Rate (US)", "High", true);
        push(atUTC(nfp, 13, 30), "USD", "Average Hourly Earnings m/m", "High", true);
        // ADP prints two days before NFP (Wednesday of NFP week).
        const adp = new Date(nfp); adp.setUTCDate(adp.getUTCDate() - 2);
        push(atUTC(adp, 13, 15), "USD", "ADP Employment Change", "Medium", true);
        push(atUTC(nfp, 13, 30), "CAD", "Employment Change (Canada)", "High", true);
        push(atUTC(nfp, 13, 30), "CAD", "Unemployment Rate (Canada)", "High", true);
      }
      push(atUTC(aroundDay(y, m, 10, 3), 13, 30), "USD", "CPI y/y (US inflation)", "High", true);
      push(atUTC(aroundDay(y, m, 12, 4), 13, 30), "USD", "US Retail Sales m/m", "Medium", true);
      push(atUTC(aroundDay(y, m, 26, 5), 13, 30), "USD", "Core PCE Price Index y/y", "High", true);
      push(atUTC(aroundDay(y, m, 17, 2), 13, 30), "USD", "Housing Starts", "Medium", true);
      push(atUTC(aroundDay(y, m, 5, 4), 13, 30), "USD", "Trade Balance (US)", "Low", true);
      push(atUTC(aroundDay(y, m, 5, 2), 15, 0), "USD", "JOLTS Job Openings", "Low", true);
      push(atUTC(aroundDay(y, m, 28, 5), 14, 45), "USD", "Chicago PMI", "Low", true);
      // weekly claims: all Thursdays of the month
      for (let day = 1; day <= 31; day++) {
        const d = new Date(Date.UTC(y, m, day));
        if (d.getUTCMonth() !== m) break;
        if (d.getUTCDay() === 4) push(atUTC(d, 13, 30), "USD", "Unemployment Claims (weekly)", "Low", true);
      }
      // EIA crude inventories: all Wednesdays; rig count: all Fridays
      for (let day = 1; day <= 31; day++) {
        const d = new Date(Date.UTC(y, m, day));
        if (d.getUTCMonth() !== m) break;
        if (d.getUTCDay() === 3) push(atUTC(d, 15, 30), "USD", "EIA Crude Oil Inventories (weekly)", "Low", true);
        if (d.getUTCDay() === 5) push(atUTC(d, 18, 0), "USD", "Baker Hughes Rig Count (weekly)", "Low", true);
      }
      push(atUTC(aroundDay(y, m, 1, 2), 15, 0), "USD", "ISM Manufacturing PMI", "Medium", true);
      push(atUTC(aroundDay(y, m, 3, 4), 15, 0), "USD", "ISM Services PMI", "Medium", true);

      /* --- EUR --- */
      push(atUTC(aroundDay(y, m, 1, 1), 9, 0), "EUR", "German/EU Flash Manufacturing PMI", "Medium", true);
      push(atUTC(aroundDay(y, m, 3, 3), 9, 0), "EUR", "German/EU Flash Services PMI", "Medium", true);
      push(atUTC(aroundDay(y, m, 15, 2), 10, 0), "EUR", "German ZEW Economic Sentiment", "Medium", true);
      push(atUTC(aroundDay(y, m, 24, 1), 9, 0), "EUR", "German Ifo Business Climate", "Medium", true);
      push(atUTC(aroundDay(y, m, 27, 5), 10, 0), "EUR", "Eurozone CPI Flash Estimate y/y", "High", true);
      push(atUTC(aroundDay(y, m, 5, 4), 7, 0), "EUR", "German Factory Orders m/m", "Low", true);

      /* --- GBP --- */
      push(atUTC(aroundDay(y, m, 15, 3), 7, 0), "GBP", "CPI y/y (UK inflation)", "High", true);
      push(atUTC(aroundDay(y, m, 12, 4), 7, 0), "GBP", "GDP m/m (UK)", "Medium", true);
      push(atUTC(aroundDay(y, m, 19, 5), 7, 0), "GBP", "Retail Sales m/m (UK)", "Medium", true);

      /* --- JPY --- */
      push(atUTC(aroundDay(y, m, 28, 5), 23, 30), "JPY", "Tokyo Core CPI y/y", "Medium", true);
      push(atUTC(aroundDay(y, m, 19, 5), 23, 30), "JPY", "National CPI y/y (Japan)", "Medium", true);

      /* --- AUD / NZD --- */
      push(atUTC(aroundDay(y, m, 14, 4), 0, 30), "AUD", "Employment Change / Unemployment Rate (Australia)", "High", true);
      push(atUTC(aroundDay(y, m, 20, 3), 22, 45), "NZD", "GDP q/q (New Zealand)", "Medium", true);

      /* --- CAD --- */
      push(atUTC(aroundDay(y, m, 15, 3), 13, 30), "CAD", "CPI m/m (Canada)", "High", true);
      push(atUTC(aroundDay(y, m, 21, 5), 13, 30), "CAD", "Retail Sales m/m (Canada)", "Medium", true);

      /* --- CHF --- */
      push(atUTC(aroundDay(y, m, 1, 1), 8, 30), "CHF", "CPI m/m (Switzerland)", "Medium", true);

      /* --- CNY --- */
      const cnyPmi = new Date(Date.UTC(y, m + 1, 0)); // last day of month
      push(atUTC(cnyPmi, 1, 30), "CNY", "Manufacturing PMI (official, China)", "Medium", true);
      push(atUTC(aroundDay(y, m, 1, 1), 1, 45), "CNY", "Caixin Manufacturing PMI", "Medium", true);
    }

    /* --- central-bank decision dates (window: past 45 days ahead of now) --- */
    FOMC_2026.forEach(s => {
      const d = new Date(s + "T19:00:00Z");
      if (d >= now - 45 * 864e5) push(d, "USD", "FOMC Statement & Rate Decision", "High", false);
    });
    bankDates(FOMC_2027, "19:00:00Z").forEach(d => {
      if (d >= now - 45 * 864e5) push(d, "USD", "FOMC Statement & Rate Decision", "High", true);
    });
    bankDates(ECB_DATES, "13:15:00Z").forEach(d => {
      if (d >= now - 45 * 864e5) push(d, "EUR", "ECB Monetary Policy Decision & Press Conference", "High", false);
    });
    bankDates(BOE_DATES, "12:00:00Z").forEach(d => {
      if (d >= now - 45 * 864e5) push(d, "GBP", "BoE Rate Decision & MPC Statement", "High", true);
    });
    bankDates(BOJ_DATES, "3:00:00Z").forEach(d => {
      if (d >= now - 45 * 864e5) push(d, "JPY", "BoJ Policy Decision & Outlook Report", "High", true);
    });
    bankDates(RBA_DATES, "4:30:00Z").forEach(d => {
      if (d >= now - 45 * 864e5) push(d, "AUD", "RBA Rate Decision & Statement", "High", true);
    });
    bankDates(BOC_DATES, "15:00:00Z").forEach(d => {
      if (d >= now - 45 * 864e5) push(d, "CAD", "BoC Rate Decision & Statement", "High", true);
    });
    bankDates(SNB_DATES, "8:30:00Z").forEach(d => {
      if (d >= now - 45 * 864e5) push(d, "CHF", "SNB Policy Assessment & Rate Decision", "High", true);
    });
    return ev.sort((a, b) => a.date - b.date);
  }

  /* ---------------- live feed (ForexFactory) ---------------- */

  async function fetchJSON(url, timeoutMs) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 8000) : null;
    try {
      const res = await fetch(url, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } finally { if (timer) clearTimeout(timer); }
  }

  /* Transport chain per feed file. The ForexFactory endpoint sends no CORS
   * header and rate-limits aggressively, so browser fetches usually fail;
   * allorigins.win is a CORS pass-through that echoes the requesting origin.
   * Direct stays first so Node/tests (and any future CORS-enabled endpoint)
   * skip the proxy. */
  const PROXIES = [
    u => u,
    u => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u),
    u => "https://api.allorigins.win/get?url=" + encodeURIComponent(u),
    u => "https://r.jina.ai/" + u
  ];
  async function fetchFFFile(name) {
    const url = `${FF_BASE}/ff_calendar_${name}.json`;
    let lastErr = null;
    for (const wrap of PROXIES) {
      try {
        let txt = null;
        if (/r\.jina\.ai/.test(wrap(url))) {
          // r.jina.ai returns the body wrapped in a markdown header:
          // "Title: ...\n\nURL Source: ...\n\nPublished Time: ...\n\nMarkdown Content:\n<raw JSON>"
          // Strip everything up to the "Markdown Content:" marker before parsing.
          const r = await fetch(wrap(url), { cache: "no-store" });
          if (!r.ok) throw new Error("HTTP " + r.status);
          txt = await r.text();
          const MARK = "Markdown Content:";
          const mIdx = txt.indexOf(MARK);
          var j = JSON.parse((mIdx >= 0 ? txt.slice(mIdx + MARK.length) : txt).trim());
        } else {
          var j = await fetchJSON(wrap(url), 15000);
        }
        if (j && typeof j.contents === "string") j = JSON.parse(j.contents); // allorigins envelope
        if (!Array.isArray(j) || !j.length) throw new Error("payload not a non-empty array");
        return j;
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error("all transports failed");
  }

  function parseFF(item) {
    const impactMap = { High: "High", Medium: "Medium", Low: "Low", Holiday: "Low" };
    return {
      title: item.title || "Unnamed event",
      currency: item.country || "All",
      date: new Date(item.date),
      impact: impactMap[item.impact] || "Low",
      forecast: item.forecast || "",
      previous: item.previous || "",
      actual: item.actual || "",
      approx: false,
      source: "ForexFactory"
    };
  }

  let events = [];
  let mode = "curated";
  let fetchedAt = null;

  /* ---------------- persistent local archive ----------------
   * Every fetched or curated event is merged into localStorage, deduped by
   * currency + title + date. Over time this builds the past history the free
   * feed no longer serves, so past days/months stay reviewable. If a record
   * gains an "actual" value later, the archived copy is upgraded. */
  const ARCHIVE_KEY = "fxlens_cal_archive_v1";
  function normalizeEvent(e) {
    return { title: e.title, currency: e.currency, date: new Date(e.date), impact: e.impact || "Low", forecast: e.forecast || "", previous: e.previous || "", actual: e.actual || "", approx: !!e.approx, source: e.source || "" };
  }
  function loadArchive() {
    try {
      const arr = JSON.parse(localStorage.getItem(ARCHIVE_KEY)) || [];
      return arr.filter(r => r && r.title && r.date).map(r => Object.assign({}, r, { date: new Date(r.date) })).filter(r => !isNaN(r.date));
    } catch (e) { return []; }
  }
  function saveArchive(list) {
    try {
      localStorage.setItem(ARCHIVE_KEY, JSON.stringify(list.slice(-3000).map(e => Object.assign({}, e, { date: new Date(e.date).toISOString() }))));
    } catch (e) { /* storage full or unavailable */ }
  }
  function mergeArchive(list) {
    const arch = loadArchive();
    const idx = new Map(arch.map((e, i) => [e.currency + "|" + e.title + "|" + new Date(e.date).toISOString(), i]));
    (list || []).forEach(raw => {
      if (!raw || !raw.title || isNaN(new Date(raw.date))) return;
      const e = normalizeEvent(raw);
      const k = e.currency + "|" + e.title + "|" + e.date.toISOString();
      const at = idx.get(k);
      if (at === undefined) { idx.set(k, arch.length); arch.push(e); }
      else if (!arch[at].actual && e.actual) arch[at] = e;
    });
    arch.sort((a, b) => a.date - b.date);
    saveArchive(arch);
    return arch;
  }
  function archiveEvents() { return loadArchive(); }
  function clearArchive() { try { localStorage.removeItem(ARCHIVE_KEY); } catch (e) {} }

  function unionEvents() {
    const seen = new Set();
    const out = [];
    events.concat(loadArchive()).forEach(e => {
      if (!e || !e.title || isNaN(new Date(e.date))) return;
      const k = e.currency + "|" + e.title + "|" + new Date(e.date).toISOString();
      if (seen.has(k)) return;
      seen.add(k); out.push(e);
    });
    return out.sort((a, b) => a.date - b.date);
  }

  /* Last successful live feed, cached locally (7-day validity). Upstream rate
   * limits and outages then degrade gracefully: live -> cache -> curated. */
  const FEED_KEY = "fxlens_cal_feed_v1";
  function loadFeedCache() {
    try {
      const c = JSON.parse(localStorage.getItem(FEED_KEY));
      if (c && Array.isArray(c.events) && c.events.length >= 10) return c;
    } catch (e) {}
    return null;
  }
  function saveFeedCache(evs) {
    try {
      localStorage.setItem(FEED_KEY, JSON.stringify({ t: Date.now(), events: evs.slice(0, 900).map(e => Object.assign({}, e, { date: new Date(e.date).toISOString() })) }));
    } catch (e) { /* storage full or unavailable */ }
  }

  async function refresh(force) {
    const now = new Date();
    // Cache-first: the upstream rate-limits hard, so a fresh local feed (<6h)
    // is reused without touching the network. Refresh button forces a fetch.
    if (!force) {
      const fresh = loadFeedCache();
      if (fresh && Date.now() - fresh.t < 6 * 3600e3) {
        events = fresh.events.map(normalizeEvent).sort((x, y) => x.date - y.date);
        mode = "cache"; fetchedAt = new Date(fresh.t);
        return events;
      }
    }
    try {
      const settled = await Promise.allSettled([
        fetchFFFile("thisweek"),
        fetchFFFile("nextweek"),
        fetchFFFile("lastweek")
      ]);
      const raw = [].concat(...settled.map(r => r.status === "fulfilled" && Array.isArray(r.value) ? r.value : []));
      if (raw.length >= 10) {
        events = raw.map(parseFF).filter(e => !isNaN(e.date)).sort((x, y) => x.date - y.date);
        mode = "live"; fetchedAt = new Date();
        saveFeedCache(events);
        mergeArchive(events);
        return events;
      }
      throw new Error("feed too small");
    } catch (e) {
      const cached = loadFeedCache();
      if (cached && Date.now() - cached.t < 7 * 864e5) {
        events = cached.events.map(normalizeEvent).sort((x, y) => x.date - y.date);
        mode = "cache"; fetchedAt = new Date(cached.t);
        mergeArchive(events);
        return events;
      }
      events = curatedEvents(now);
      mode = "curated"; fetchedAt = new Date();
      mergeArchive(events);
      return events;
    }
  }

  /* Period windows in the user's local time. "today" and "week" include
   * earlier hours/days so past releases in the chosen range stay reviewable. */
  function periodBounds(period, now) {
    const d = now ? new Date(now.getTime()) : new Date();
    const dayStart = x => { const t = new Date(x); t.setHours(0, 0, 0, 0); return t; };
    const addDays = (x, n) => { const t = new Date(x); t.setDate(t.getDate() + n); return t; };
    const today = dayStart(d);
    if (period === "yesterday") return [addDays(today, -1), today];
    if (period === "today") return [today, addDays(today, 1)];
    if (period === "past30") return [addDays(today, -30), addDays(today, 1)];
    const dow = (today.getDay() + 6) % 7;
    const monday = addDays(today, -dow);
    if (period === "lastweek") return [addDays(monday, -7), monday];
    if (period === "week") return [monday, addDays(monday, 7)];
    if (period === "nextweek") return [addDays(monday, 7), addDays(monday, 14)];
    if (period === "month") return [today, addDays(today, 30)];
    return null;
  }

  function getEvents(filter) {
    filter = filter || {};
    let out = unionEvents();
    if (filter.impact && filter.impact !== "All") out = out.filter(e => e.impact === filter.impact);
    if (filter.currency && filter.currency !== "All") out = out.filter(e => e.currency === filter.currency);
    if (filter.period) {
      const b = periodBounds(filter.period);
      if (b) out = out.filter(e => e.date >= b[0] && e.date < b[1]);
    } else if (filter.upcomingOnly) {
      out = out.filter(e => e.date >= new Date() - 2 * 3600e3);
    }
    return out;
  }

  function getMode() { return mode; }

  /* ---------------- expert knowledge base ---------------- */

  const KB = [
    {
      re: /non-?farm|nfp|employment change|payroll/i, vol: "Extreme",
      why: "The single most-watched US release. It anchors Fed policy expectations: strong hiring → hotter economy → hawkish Fed → USD up. Weak print → dovish repricing → USD down. Wage growth (AHE) is the inflation signal the Fed watches most.",
      trade: "Professionals rarely hold directional positions INTO the number. Standard play: wait for the initial 5–15 minute spike to exhaust, identify the post-release range, then trade the break of that range in the surprise's direction. Beware reversals when the headline beats but wages/unemployment disappoint.",
      pairs: "EUR/USD, GBP/USD, USD/JPY, XAU (gold)", expect: "50–150 pips within minutes; spreads widen sharply"
    },
    {
      re: /\bcpi\b|inflation|consumer price/i, vol: "Extreme",
      why: "Inflation is the Fed's primary mandate. A hot CPI pushes rate-hike/hold expectations up (USD stronger); a cool CPI does the opposite. Core CPI (ex food/energy) matters more than the headline.",
      trade: "Watch the core figure vs forecast — that's the market mover. Similar to NFP: let the first spike settle, then trade the range break. If CPI aligns with the last Fed guidance, the move often fades; surprises against guidance trend harder.",
      pairs: "EUR/USD, USD/JPY, USD/CHF, gold", expect: "60–120 pips on USD pairs, sustained trends if it surprises against consensus"
    },
    {
      re: /fomc|federal funds|fed (statement|rate decision)|interest rate decision.*us/i, vol: "Extreme",
      why: "The Fed sets the price of the world's reserve currency. The statement + projections (dot plot) + press conference repricing the entire future rate path. Even an unchanged decision moves markets through its language.",
      trade: "Three volatility waves: statement (14:00 ET), press conference start (14:30), and Q&A headlines. Range-trade the statement, then follow the press-conference tone — the market reverses frequently when Powell's tone diverges from the statement. Never pre-position with size.",
      pairs: "All USD pairs, DXY, gold, US indices", expect: "80–200 pips whipsaw; repeated range breaks for ~2 hours"
    },
    {
      re: /\becb\b|lagarde|euro.{0,10}(rate|policy)/i, vol: "Extreme",
      why: "The ECB decision (14:15 CET) and especially Lagarde's 14:45 press conference set euro-area rate expectations. The press conference usually outweighs the statement — watch for language shifts on 'confidence' and the inflation outlook.",
      trade: "EUR spikes on the decision, but the durable move comes 10–30 minutes into the press conference. Fade the initial knee-jerk at your peril if it aligns with new guidance. Watch EUR/USD and EUR/GBP for the cleanest expression.",
      pairs: "EUR/USD, EUR/GBP, EUR/JPY", expect: "60–150 pips on EUR crosses"
    },
    {
      re: /\bgdp\b|gross domestic/i, vol: "High",
      why: "Growth scoreboard. Markets trade it mainly as a Fed/ECB input and for confirmation of a trend already priced in — big moves need a surprise or a revision.",
      trade: "Directional bias: beat → currency up. But GDP is often pre-priced; if the currency doesn't rally on the beat within 15 minutes, the news is already in the price — that's your signal to fade.",
      pairs: "Currency of the reporting economy + its majors", expect: "30–80 pips if it surprises"
    },
    {
      re: /unemployment rate|jobs report|labor|labour/i, vol: "High",
      why: "Directly feeds central-bank mandate (employment + inflation). A rising unemployment rate can flip policy bias dovish even when hiring is solid.",
      trade: "Read it jointly with the employment-change number from the same release. Conflicting signals (e.g., rate up but hiring strong) produce choppy, two-way price action — reduce size or stand aside.",
      pairs: "Currency of the reporting economy", expect: "30–90 pips"
    },
    {
      re: /claims|jobless/i, vol: "Mild",
      why: "Weekly US labor pulse. Only matters as a trend: 3+ weeks of rising claims is the classic pre-recession warning the Fed watches.",
      trade: "Rarely a tradeable event alone; use it to confirm or question your weekly USD bias. Big misses (>20K vs forecast) can move markets on quiet Fridays.",
      pairs: "USD pairs, mildly", expect: "10–30 pips unless a large surprise"
    },
    {
      re: /\bpmi\b|purchasing managers|ism/i, vol: "Elevated",
      why: "Forward-looking business-activity gauge. Above 50 = expansion. Services PMI matters more than manufacturing for developed economies (~75% of GDP). Feeds the inflation/growth picture between CPI prints.",
      trade: "Tradeable when the deviation is >1 point vs forecast. Watch the prices-paid/employment sub-indices — they move central-bank expectations the most.",
      pairs: "Currency of the reporting economy", expect: "20–60 pips"
    },
    {
      re: /retail sales|consumer spending/i, vol: "Elevated",
      why: "Consumption is ~70% of US GDP. Strong sales → growth + inflation pressure → hawkish bias. Often revised heavily, so the trend of the last 3 prints matters more than one month.",
      trade: "Ex-auto (core) figure is the market's focus. A miss against strong recent momentum produces the sharpest moves.",
      pairs: "Currency of the reporting economy", expect: "25–60 pips"
    },
    {
      re: /\bpce\b|personal consumption/i, vol: "High",
      why: "The Fed's PREFERRED inflation gauge (core PCE). CPI gets the headlines, but the Fed targets PCE — a hot core PCE is direct hawkish evidence.",
      trade: "Moves USD similarly to CPI but with slightly less violence. End-of-month release means thinner liquidity — moves can overextend; take profits quicker.",
      pairs: "USD pairs, gold", expect: "40–90 pips"
    },
    {
      re: /speaks|testif|press conference/i, vol: "Elevated",
      why: "Central-bank speeches offer live guidance shifts. Hawkish/dovish tone changes against prior guidance are the highest-value catalysts — markets parse every word in real time.",
      trade: "Headline-driven whipsaws: follow the tape, not your read of the speech. If the speaker repeats known guidance, expect a non-event. Q&A is where surprises live.",
      pairs: "Currency of the speaker's economy", expect: "20–60 pips, headline-driven"
    },
    {
      re: /crude oil|inventories|opec/i, vol: "Elevated",
      why: "Oil inventories move crude prices, which feed inflation expectations and commodity currencies (CAD especially — Canada is a major oil exporter).",
      trade: "Direct play: USDCAD inversely correlates with crude. Unexpected large builds/draws (>5M barrels) give the cleanest CAD reaction.",
      pairs: "USD/CAD, USD/NOK, CAD crosses", expect: "15–40 pips on CAD pairs"
    },
    {
      re: /boj|ueda|japan.{0,10}(rate|policy)/i, vol: "Extreme",
      why: "BoJ policy shifts (yield-curve control, negative rates) historically trigger the largest JPY moves in G10 — policy change days have seen 200+ pip yen moves.",
      trade: "JPY is the funding currency: BoJ surprises cause violent unwind of carry trades (JPY strengthens across the board). Don't fade the first move.",
      pairs: "USD/JPY, EUR/JPY, GBP/JPY (highest volatility)", expect: "100–250 pips on policy-change risk"
    },
    {
      re: /\bmachine\b|housing|building|mortgage|confidence|sentiment|business/i, vol: "Mild",
      why: "Second-tier data: builds the macro picture but rarely changes the policy narrative alone.",
      trade: "Not standalone tradeable. Use to confirm bias. Stack 2–3 same-direction surprises in a week and the currency trends.",
      pairs: "Currency of the reporting economy", expect: "5–20 pips"
    }
  ];

  function analyzeEvent(ev) {
    const hit = KB.find(k => k.re.test(ev.title)) || {
      vol: "Mild",
      why: "Scheduled economic release. Its market impact depends on the surprise vs consensus and current policy focus.",
      trade: "Check the forecast vs previous to gauge expectations. Trade only meaningful surprises, in the direction of the surprise, after the first spike settles.",
      pairs: "Currency of the reporting economy and its major crosses", expect: "varies"
    };
    return { vol: hit.vol, why: hit.why, trade: hit.trade, pairs: hit.pairs, expect: hit.expect };
  }

  /* ---------------- advisory ---------------- */

  function fmtCountdown(date, now) {
    const ms = date - (now || new Date());
    if (ms <= 0) return "released";
    const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
    if (d > 0) return `${d}d ${h % 24}h`;
    if (h > 0) return `${h}h ${m % 60}m`;
    return `${m}m`;
  }

  /* Aggregates the next 24h into a volatility advisory for position sizing. */
  function dayAdvisory(now) {
    now = now || new Date();
    const ahead = events.filter(e => e.date >= now - 3600e3 && e.date <= now + 24 * 3600e3);
    const high = ahead.filter(e => e.impact === "High");
    const med = ahead.filter(e => e.impact === "Medium");
    const next = ahead.filter(e => e.date > now).sort((a, b) => a.date - b.date)[0] || null;
    let level, text;
    if (high.length >= 2) {
      level = "HIGH RISK";
      text = `${high.length} high-impact releases in the next 24h. Professional protocol: reduce position size to ≤50% of normal, widen stops or stand aside through the releases, and expect spread widening around the exact times.`;
    } else if (high.length === 1) {
      level = "ELEVATED RISK";
      text = `1 high-impact release in the next 24h (${next ? next.title : ""}). Avoid opening fresh positions 15 minutes before it; let the first spike settle before acting.`;
    } else if (med.length >= 2) {
      level = "MODERATE";
      text = `${med.length} medium-impact releases ahead — modest volatility expected. Standard risk management applies; watch the strongest one (${med.sort((a, b) => a.date - b.date)[0].title}).`;
    } else {
      level = "CALM";
      text = "No high-impact releases in the next 24h. Good conditions for executing technical setups without news risk.";
    }
    return { level, text, high, medium: med, next, count: ahead.length };
  }

  const api = { refresh, getEvents, getMode, analyzeEvent, dayAdvisory, fmtCountdown, curatedEvents, CCYS, periodBounds, archiveEvents, mergeArchive, clearArchive, getEventsAt: fetched => fetched };
  root.FXLensCalendar = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
