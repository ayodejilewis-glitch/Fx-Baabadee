import { test } from "node:test";
import assert from "node:assert/strict";
import J from "../js/journal.js";

const savedLS = globalThis.localStorage;
function mockLS(seed) {
  globalThis.localStorage = { _s: { ...(seed || {}) }, getItem(k) { return this._s[k] ?? null; }, setItem(k, v) { this._s[k] = v; } };
}
test.afterEach(() => { globalThis.localStorage = savedLS; });

test("bandOf: calibrated confidence band boundaries match the delivery gate", () => {
  assert.equal(J.bandOf(75), "70%+");
  assert.equal(J.bandOf(70), "70%+");
  assert.equal(J.bandOf(69), "60–69%");
  assert.equal(J.bandOf(60), "60–69%");
  assert.equal(J.bandOf(59), "50–59%");
  assert.equal(J.bandOf(33), "50–59%");
});

test("rMultipleFor: plan outcomes are fixed R; manual exits are scored from prices", () => {
  const rec = { action: "BUY", entry: "1.1000", stop: "1.0900", conf: 55 };
  assert.equal(J.rMultipleFor(rec, "tp"), 1);
  assert.equal(J.rMultipleFor(rec, "sl"), -1);
  assert.equal(J.rMultipleFor(rec, "flat"), 0);
  assert.equal(J.rMultipleFor(rec, "manual", "1.1200"), 2);   // 2x risk above entry
  const sell = { action: "SELL", entry: "1.1000", stop: "1.1100", conf: 55 };
  assert.equal(J.rMultipleFor(sell, "manual", "1.0800"), 2);  // short in favor
  assert.equal(J.rMultipleFor(sell, "manual", "1.0950"), 0.5);   // short in favor, half the risk
  assert.equal(J.rMultipleFor(sell, "manual", "1.1050"), -0.5);  // short against, half the risk
  assert.equal(J.rMultipleFor(rec, "manual", null), null);    // no price => unrated
  assert.equal(J.rMultipleFor({ action: "BUY" }, "manual", "1.10"), null);
  assert.equal(J.rMultipleFor({ action: "HOLD" }, "tp"), null); // HOLD has no plan
  assert.equal(J.rMultipleFor(null, "tp"), null);
});

test("resolveOutcome stores outcome, R and exit price; clearOutcome removes them", () => {
  mockLS();
  J.addSignalRecord({ ts: 1000, action: "BUY", conf: 55, entry: "1.1000", stop: "1.0900", tp1: "1.1200", pair: "EURUSD" });
  const rec = J.resolveOutcome(1000, "manual", "1.1150");
  assert.equal(rec.outcome, "manual");
  assert.equal(rec.rMultiple, 1.5);
  assert.equal(rec.exitPrice, 1.115);
  assert.equal(typeof rec.outcomeTs, "number");
  const cleared = J.clearOutcome(1000);
  assert.equal(cleared.outcome, undefined);
  assert.equal(cleared.rMultiple, undefined);
  assert.equal(J.resolveOutcome(9999, "tp"), null); // unknown ts
});

test("outcomeStats: empty log is all nulls/zeros, HOLD records ignored, open count correct", () => {
  mockLS();
  const s0 = J.outcomeStats([]);
  assert.equal(s0.resolved, 0);
  assert.equal(s0.winRate, null);
  assert.equal(s0.avgR, null);
  assert.equal(s0.bands.length, 3);
  const s1 = J.outcomeStats([{ action: "BUY", conf: 55 }, { action: "SELL", conf: 62 }, { action: "HOLD", conf: 40, outcome: "tp" }]);
  assert.equal(s1.resolved, 0);
  assert.equal(s1.open, 2); // HOLD never counts as an open plan
});

test("outcomeStats: mixed log — wins/losses/flats, winRate, avgR, unrated handling", () => {
  const log = [
    { ts: 1, action: "BUY", conf: 55, outcome: "tp", rMultiple: 1 },
    { ts: 2, action: "SELL", conf: 55, outcome: "sl", rMultiple: -1 },
    { ts: 3, action: "BUY", conf: 55, outcome: "flat", rMultiple: 0 },
    { ts: 4, action: "SELL", conf: 65, outcome: "manual", rMultiple: 2 },
    { ts: 5, action: "BUY", conf: 75, outcome: "manual", rMultiple: null }, // unrated
    { ts: 6, action: "BUY", conf: 80 },                                     // open
    { ts: 7, action: "HOLD", conf: 40 }
  ];
  const s = J.outcomeStats(log);
  assert.equal(s.resolved, 5);
  assert.equal(s.rated, 4);
  assert.equal(s.unrated, 1);
  assert.equal(s.wins, 2);
  assert.equal(s.losses, 1);
  assert.equal(s.flats, 1);
  assert.equal(s.winRate, 0.5);
  assert.equal(s.avgR, 0.5);
  assert.equal(s.rSum, 2);
  assert.equal(s.open, 1);
});

test("outcomeStats: per-band rows carry the band's claimed floor for the promise comparison", () => {
  const log = [
    { ts: 1, action: "BUY", conf: 55, outcome: "tp", rMultiple: 1 },
    { ts: 2, action: "SELL", conf: 58, outcome: "sl", rMultiple: -1 },
    { ts: 3, action: "BUY", conf: 65, outcome: "tp", rMultiple: 1 },
    { ts: 4, action: "SELL", conf: 72, outcome: "tp", rMultiple: 1 }
  ];
  const s = J.outcomeStats(log);
  const b50 = s.bands.find(b => b.band === "50–59%");
  const b60 = s.bands.find(b => b.band === "60–69%");
  const b70 = s.bands.find(b => b.band === "70%+");
  assert.deepEqual([b50.claimLo, b50.n, b50.delivered, b50.rate], [50, 2, 1, 0.5]);
  assert.deepEqual([b60.claimLo, b60.n, b60.delivered, b60.rate], [60, 1, 1, 1]);
  assert.deepEqual([b70.claimLo, b70.n, b70.delivered, b70.rate], [70, 1, 1, 1]);
});

test("scanOutcomeBars: walks daily closes and reports the first level crossed", () => {
  const dates = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
  // long plan: entry 1.10, stop 1.09, tp 1.12
  const long = { entry: "1.1000", stop: "1.0900", tp: "1.1200", long: true };
  assert.deepEqual(J.scanOutcomeBars(dates, [1.0950, 1.1210], long), { kind: "tp", exitPrice: 1.121, date: "2026-12-02" });
  assert.deepEqual(J.scanOutcomeBars(dates, [1.0880, 1.11], long), { kind: "sl", exitPrice: 1.088, date: "2026-12-01" });
  assert.equal(J.scanOutcomeBars(dates, [1.0950, 1.1050, 1.1100], long), null);   // never hits either level
  // short plan: entry 1.10, stop 1.11, tp 1.08
  const short = { entry: "1.1000", stop: "1.1100", tp: "1.0800", long: false };
  assert.deepEqual(J.scanOutcomeBars(dates, [1.1050, 1.0790], short), { kind: "tp", exitPrice: 1.079, date: "2026-12-02" });
  assert.deepEqual(J.scanOutcomeBars(dates, [1.1110], short), { kind: "sl", exitPrice: 1.111, date: "2026-12-01" });
  assert.equal(J.scanOutcomeBars(dates, [1.10, 1.1120], { entry: "1.1000", stop: "1.1100", tp: "1.0800", long: "SELL" }).kind, "sl"); // direction from action string
});

test("scanOutcomeBars: invalid or missing plans are never auto-resolved", () => {
  const d = ["2026-12-01"], c = [1.2];
  assert.equal(J.scanOutcomeBars(d, c, { entry: 1.1, stop: 1.12, tp: 1.09, long: true }), null); // inverted long
  assert.equal(J.scanOutcomeBars(d, c, { entry: 1.1, stop: 1.09, tp: 1.09, long: true }), null); // zero reward
  assert.equal(J.scanOutcomeBars(d, c, { entry: null, stop: 1.09, tp: 1.12, long: true }), null);
  assert.equal(J.scanOutcomeBars(d, [], { entry: 1.1, stop: 1.09, tp: 1.12, long: true }), null);
  assert.equal(J.scanOutcomeBars(d, [1.09, 1.13], { entry: 1.1, stop: 1.09, tp: 1.12, long: true }).kind, "sl"); // stop priority on same bar
});

test("resolveOutcome: auto option stamps provenance without breaking manual marking", () => {
  mockLS();
  J.addSignalRecord({ ts: 2000, action: "SELL", conf: 62, entry: "1.1000", stop: "1.1100", tp1: "1.0800", pair: "EURUSD" });
  const rec = J.resolveOutcome(2000, "tp", "1.0790", { auto: true, note: "🤖 auto: daily close crossed the target on 2026-12-02" });
  assert.equal(rec.outcome, "tp");
  assert.equal(rec.rMultiple, 1);
  assert.equal(rec.auto, true);
  assert.ok(rec.autoNote.includes("2026-12-02"));
  J.addSignalRecord({ ts: 3000, action: "BUY", conf: 55, entry: "1.1000", stop: "1.0900", tp1: "1.1200", pair: "EURUSD" });
  const manual = J.resolveOutcome(3000, "tp");
  assert.equal(manual.auto, undefined);
  assert.equal(manual.rMultiple, 1);
});
