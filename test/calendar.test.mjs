import { test } from "node:test";
import assert from "node:assert/strict";
import F from "../js/feeds.js";
import C from "../js/calendar.js";

test("curated fallback: FOMC Dec 2026 decision included", () => {
  const ev = C.curatedEvents(new Date("2026-12-01T00:00:00Z"));
  const fomc = ev.find(e => /FOMC/.test(e.title) && e.date.getUTCMonth() === 11 && e.date.getUTCFullYear() === 2026);
  assert.ok(fomc, "FOMC Dec 2026 missing");
  assert.equal(fomc.impact, "High");
  assert.equal(fomc.currency, "USD");
  assert.equal(fomc.approx, false);
});

test("curated fallback: NFP lands on first Friday at 13:30 UTC", () => {
  const now = new Date("2026-12-10T00:00:00Z");
  const ev = C.curatedEvents(now);
  const nfp = ev.find(e => /Non-Farm/.test(e.title));
  assert.ok(nfp);
  assert.equal(nfp.date.getUTCDay(), 5);
  assert.equal(nfp.date.getUTCHours(), 13);
  assert.equal(nfp.date.getMinutes(), 30);
});

test("curated fallback: ECB Dec 17 2026 decision at 13:15 UTC", () => {
  const ev = C.curatedEvents(new Date("2026-12-01T00:00:00Z"));
  const ecb = ev.find(e => /ECB Monetary Policy/.test(e.title) && e.date.getUTCDate() === 17 && e.date.getUTCMonth() === 11);
  assert.ok(ecb);
  assert.equal(ecb.date.getUTCHours(), 13);
  assert.equal(ecb.date.getUTCMinutes(), 15);
});

test("refresh() loads a sorted, well-formed calendar (live or curated)", async () => {
  const ev = await C.refresh();
  assert.ok(ev.length >= 10, `only ${ev.length} events`);
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i].date >= ev[i - 1].date, "not sorted");
  for (const e of ev) {
    assert.ok(e.title && e.currency && ["High", "Medium", "Low"].includes(e.impact));
    assert.ok(e.date instanceof Date && !isNaN(e.date));
  }
  assert.ok(["live", "curated"].includes(C.getMode()));
});

test("analyzeEvent: NFP gets Extreme-vol expert brief with actionable guidance", () => {
  const a = C.analyzeEvent({ title: "Non-Farm Employment Change (NFP)", currency: "USD", impact: "High" });
  assert.equal(a.vol, "Extreme");
  assert.ok(a.why.includes("Fed"));
  assert.ok(/spike|range/i.test(a.trade));
  assert.ok(a.pairs.includes("EUR/USD"));
});

test("analyzeEvent: FOMC, ECB, CPI all Extreme; claims Mild", () => {
  assert.equal(C.analyzeEvent({ title: "FOMC Statement & Rate Decision" }).vol, "Extreme");
  assert.equal(C.analyzeEvent({ title: "ECB Monetary Policy Decision & Press Conference" }).vol, "Extreme");
  assert.equal(C.analyzeEvent({ title: "CPI y/y (US inflation)" }).vol, "Extreme");
  assert.equal(C.analyzeEvent({ title: "Unemployment Claims (weekly)" }).vol, "Mild");
});

test("dayAdvisory returns a valid level and bounded event lists", async () => {
  await C.refresh();
  const adv = C.dayAdvisory();
  assert.ok(["HIGH RISK", "ELEVATED RISK", "MODERATE", "CALM"].includes(adv.level), adv.level);
  assert.ok(adv.high.length + adv.medium.length <= adv.count || adv.count === 0);
  assert.ok(adv.text.length > 30);
});

test("fmtCountdown: past events show released, future show units", () => {
  assert.equal(C.fmtCountdown(new Date(Date.now() - 60000)), "released");
  const soon = C.fmtCountdown(new Date(Date.now() + 90 * 60000));
  assert.match(soon, /^\d+[hm] \d+m$|^\d+h \d+m$/);
});

test("getEvents filters by impact and currency", async () => {
  await C.refresh();
  const high = C.getEvents({ impact: "High" });
  assert.ok(high.every(e => e.impact === "High"));
  const usd = C.getEvents({ currency: "USD" });
  assert.ok(usd.every(e => e.currency === "USD"));
});

test("periodBounds: today covers the local day", () => {
  const now = new Date(2026, 11, 5, 15, 30);
  const [a, b] = C.periodBounds("today", now);
  assert.equal(a.getFullYear(), 2026);
  assert.equal(a.getMonth(), 11);
  assert.equal(a.getDate(), 5);
  assert.equal(a.getHours(), 0);
  assert.equal(b.getDate(), 6);
  assert.equal(b.getHours(), 0);
});

test("periodBounds: this week runs Monday to Sunday", () => {
  const now = new Date(2026, 11, 5, 15, 0);
  assert.equal(now.getDay(), 6);
  const [a, b] = C.periodBounds("week", now);
  assert.equal(a.getDay(), 1);
  assert.equal(a.getDate(), 30);
  assert.equal(a.getMonth(), 10);
  assert.equal(b.getDate(), 7);
  assert.equal(b.getDay(), 1);
});

test("periodBounds: next week follows this week", () => {
  const now = new Date(2026, 11, 5, 15, 0);
  const [a, b] = C.periodBounds("nextweek", now);
  assert.equal(a.getDate(), 7);
  assert.equal(b.getDate(), 14);
});

test("periodBounds: 30-day window crosses the month boundary; all is open", () => {
  const now = new Date(2026, 11, 5, 15, 0);
  const [a, b] = C.periodBounds("month", now);
  assert.equal(a.getDate(), 5);
  assert.equal(b.getMonth(), 0);
  assert.equal(b.getDate(), 4);
  assert.equal(C.periodBounds("all", now), null);
});

test("archive: merge dedups and upgrades records when actual arrives", () => {
  const store = {};
  const fakeLS = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const origLS = globalThis.localStorage;
  globalThis.localStorage = fakeLS;
  try {
    C.clearArchive();
    const d = "2026-12-02T13:30:00.000Z";
    C.mergeArchive([{ title: "CPI y/y (US inflation)", currency: "USD", date: new Date(d), impact: "High", forecast: "3.1%", previous: "3.0%" }]);
    C.mergeArchive([{ title: "CPI y/y (US inflation)", currency: "USD", date: new Date(d), impact: "High", forecast: "3.1%", previous: "3.0%", actual: "3.2%" }]);
    const arch = C.archiveEvents();
    assert.equal(arch.length, 1, "dedup by currency+title+date");
    assert.equal(arch[0].actual, "3.2%", "actual upgrades the archived record");
    assert.equal(arch[0].date.toISOString(), d);
  } finally { globalThis.localStorage = origLS; }
});

test("getEvents period 'lastweek' and 'past30' reach into archived past events", () => {
  const store = {};
  const fakeLS = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const origLS = globalThis.localStorage;
  globalThis.localStorage = fakeLS;
  try {
    C.clearArchive();
    // Anchor test events to the REAL current week so the test is date-proof:
    // monday = start of the current Mon-Sun week window used by periodBounds.
    const monday = C.periodBounds("week", new Date())[0];
    const at = d => new Date(d.getTime());
    C.mergeArchive([
      { title: "Old release", currency: "USD", date: at(new Date(monday.getTime() - 20 * 864e5)), impact: "High", forecast: "1", previous: "2" },
      { title: "Last-week release", currency: "EUR", date: at(new Date(monday.getTime() - 3.5 * 864e5)), impact: "High", forecast: "1", previous: "2" },
      { title: "This-week release", currency: "USD", date: at(new Date(monday.getTime() + 60000)), impact: "Medium", forecast: "1", previous: "2" },
      { title: "Future release", currency: "USD", date: at(new Date(monday.getTime() + 15 * 864e5)), impact: "Low", forecast: "1", previous: "2" }
    ]);
    const lw = C.getEvents({ period: "lastweek" });
    assert.ok(lw.some(e => e.title === "Last-week release"), "last week event found");
    assert.ok(!lw.some(e => e.title === "This-week release"), "this-week excluded from lastweek");
    const p30 = C.getEvents({ period: "past30" });
    assert.ok(p30.some(e => e.title === "Old release"), "30-day window includes month-old event");
    assert.ok(p30.some(e => e.title === "Last-week release"), "last-week event inside 30-day window");
    assert.ok(p30.some(e => e.title === "This-week release"), "this-week event inside 30-day window");
    assert.ok(!p30.some(e => e.title === "Future release"), "past30 window excludes far-future events");
  } finally { globalThis.localStorage = origLS; }
});

test("periodBounds: lastweek, yesterday and past30", () => {
  const now = new Date(2026, 11, 5, 15, 0); // Saturday
  const [la, lb] = C.periodBounds("lastweek", now);
  assert.equal(la.getDate(), 23);
  assert.equal(la.getMonth(), 10);
  assert.equal(lb.getDate(), 30);
  const [ya, yb] = C.periodBounds("yesterday", now);
  assert.equal(ya.getDate(), 4);
  assert.equal(yb.getDate(), 5);
  const [pa, pb] = C.periodBounds("past30", now);
  assert.equal(pa.getDate(), 5);
  assert.equal(pa.getMonth(), 10);
  assert.equal(pb.getDate(), 6);
});

test("curated schedule now covers the past month for review", () => {
  const now = new Date(2026, 11, 5, 12, 0);
  const ev = C.curatedEvents(now);
  const nov = ev.filter(e => e.date.getMonth() === 10 && e.date.getFullYear() === 2026);
  assert.ok(nov.length >= 5, `expected past-month curated events, got ${nov.length}`);
  const fomcOct = ev.find(e => /FOMC/.test(e.title) && e.date.getUTCMonth() === 9);
  assert.ok(fomcOct, "Oct 28 2026 FOMC (45-day lookback) included");
});

test("curated fallback is extensive: 100+ events across all major currencies", () => {
  const now = new Date(2026, 11, 7, 12, 0);
  const ev = C.curatedEvents(now);
  assert.ok(ev.length >= 100, `expected 100+ curated events over 3 months, got ${ev.length}`);
  const ccys = new Set(ev.map(e => e.currency));
  ["USD", "EUR", "GBP", "JPY", "AUD", "CAD", "CHF", "NZD", "CNY"].forEach(c =>
    assert.ok(ccys.has(c), `curated schedule missing ${c} events`));
  // Central-bank decisions beyond FOMC/ECB are present
  ["BoE", "BoJ", "RBA", "BoC", "SNB"].forEach(b =>
    assert.ok(ev.some(e => e.title.includes(b)), `missing ${b} decision in curated schedule`));
  // Weekly recurring US patterns: EIA crude Wednesdays and rig count Fridays
  assert.ok(ev.filter(e => /EIA Crude/.test(e.title)).length >= 10, "weekly EIA crude events missing");
  assert.ok(ev.filter(e => /Baker Hughes/.test(e.title)).length >= 10, "weekly rig count events missing");
  // All events well-formed and sorted
  ev.forEach(e => assert.ok(e.title && e.currency && !isNaN(e.date) && e.source === "curated"));
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i].date >= ev[i - 1].date, "curated events must be date-sorted");
});
