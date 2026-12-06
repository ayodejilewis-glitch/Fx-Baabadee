import { test } from "node:test";
import assert from "node:assert/strict";
import E from "../js/events.js";

test("events: first Fridays are correct", () => {
  const f = E.firstFridays(2025, 2025);
  assert.equal(f[0], "2025-01-03");   // Jan 2025: first Friday is the 3rd
  assert.equal(f[10], "2025-11-07");  // Nov 2025
  assert.equal(f.length, 12);
});

test("events: known decision days present in the high-impact set", () => {
  const s = E.highImpactDates();
  assert.ok(s.has("2026-01-28"), "FOMC Jan 2026");
  assert.ok(s.has("2026-12-09"), "FOMC Dec 2026");
  assert.ok(s.has("2026-06-11"), "ECB Jun 2026");
  assert.ok(s.has("2026-12-17"), "ECB Dec 2026");
  assert.ok(s.has("2026-12-04"), "NFP Dec 2026 (first Friday)");
  assert.ok(!s.has("2026-12-06"), "a random Sunday is not an event");
});

test("events: daysUntilNextEvent counts calendar days, inclusive of event day", () => {
  assert.equal(E.daysUntilNextEvent("2026-12-07", 3), 2);  // -> FOMC 2026-12-09
  assert.equal(E.daysUntilNextEvent("2026-12-09", 3), 0);  // event day itself
  assert.equal(E.daysUntilNextEvent("2026-12-10", 3), null); // just after
});
