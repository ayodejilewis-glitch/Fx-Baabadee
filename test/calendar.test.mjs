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
