import { test } from "node:test";
import assert from "node:assert/strict";
import ID from "../js/intraday.js";
import A from "../js/analyzer.js";
import B from "../js/backtest.js";

test("intraday: provider errors map to actionable guidance", async () => {
  const e401 = ID.friendlyHttpError(new Response(JSON.stringify({ message: "Invalid API key" }), { status: 401 }));
  const m401 = await e401;
  assert.ok(m401.includes("401") && m401.includes("Invalid API key"), m401);
  assert.ok(m401.includes("rejected your API key"), "401 must explain the key was rejected");
  assert.ok(m401.includes("Daily resolution keeps working"), "401 must state the fallback");
  const m429 = await ID.friendlyHttpError(new Response("{}", { status: 429 }));
  assert.ok(m429.includes("rate limit"), m429);
  const m500 = await ID.friendlyHttpError(new Response("{}", { status: 500 }));
  assert.equal(m500, "HTTP 500");
});

test("intraday: Twelve Data payload normalizes to sorted OHLC bars", () => {
  const j = { values: [
    { datetime: "2026-12-04 12:00:00", open: "1.0510", high: "1.0530", low: "1.0500", close: "1.0520" },
    { datetime: "2026-12-04 13:00:00", open: "1.0520", high: "1.0540", low: "1.0515", close: "1.0535" }
  ] };
  const bars = ID.normalizeTD(j);
  assert.equal(bars.length, 2);
  assert.ok(bars[0].t < bars[1].t, "sorted oldest first");
  assert.equal(bars[1].h, 1.054);
  assert.equal(bars[0].c, 1.052);
});

test("intraday: provider errors surface as readable messages", () => {
  assert.throws(() => ID.normalizeTD({ status: "error", message: "plan limit" }), /plan limit/);
  assert.throws(() => ID.normalizeAV({ "Note": "rate limit reached" }, "15min"), /rate limit/);
  assert.throws(() => ID.normalizeAV({}, "15min"), /no bars/);
});

test("intraday: Alpha Vantage payload normalizes", () => {
  const j = { "Time Series FX (15min)": {
    "2026-12-04 12:00": { "1. open": "1.10", "2. high": "1.11", "3. low": "1.09", "4. close": "1.105" },
    "2026-12-04 12:15": { "1. open": "1.105", "2. high": "1.12", "3. low": "1.10", "4. close": "1.115" }
  } };
  const bars = ID.normalizeAV(j, "15min");
  assert.equal(bars.length, 2);
  assert.ok(bars[0].t < bars[1].t);
  assert.equal(bars[1].l, 1.10);
});

test("intraday: resolveAtOHLC checks the stop before the target within a bar", () => {
  const closes = Array.from({ length: 100 }, (_, i) => 1.05 + Math.sin(i / 6) * 0.01);
  const sigs = B.collectSignals(closes, { tf: "1D" });
  assert.ok(sigs.length > 0, "fixture should fire signals");
  const bars = closes.map(c => ({ t: 0, o: c, h: c * 1.0001, l: c * 0.9999, c }));
  const at6 = B.resolveAtOHLC(sigs, bars, 6);
  const daily = B.resolveAt(sigs, closes, 6);
  assert.equal(at6.length, daily.length);
  for (const t of at6) {
    assert.ok(["win", "loss", "timeout"].includes(t.outcome));
    assert.ok(typeof t.dirOk === "boolean");
  }
  /* Wide-bar fixture: a single bar whose high reaches the 6R target wins. */
  const sig = { idx: 0, action: "BUY", conf: 70, entry: 1.0, long: true, stopDist: 0.01, band: "70%+", last: 2 };
  const wide = [{ t: 0, o: 1, h: 1, l: 1, c: 1 }, { t: 1, o: 1, h: 1.065, l: 0.999, c: 1.05 }, { t: 2, o: 1.05, h: 1.06, l: 1.04, c: 1.05 }];
  const one = B.resolveAtOHLC([sig], wide, 6);
  assert.equal(one[0].outcome, "win", "high reaching 6R target should win");
  const stopped = B.resolveAtOHLC([{ ...sig, entry: 1.0, long: true, stopDist: 0.01 }], [{ t: 0, o: 1, h: 1, l: 1, c: 1 }, { t: 1, o: 1, h: 1.07, l: 0.988, c: 1.0 }, { t: 2, o: 1.0, h: 1.01, l: 0.99, c: 1.0 }], 6);
  assert.equal(stopped[0].outcome, "loss", "stop-first: bar touching both stop and target counts as a loss");
});

test("intraday: runIntraday fails cleanly without a key", async () => {
  globalThis.window = globalThis;
  await assert.rejects(() => B.runIntraday("EURUSD", "1h"), /No API key set/);
});
