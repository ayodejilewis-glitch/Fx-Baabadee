import { test } from "node:test";
import assert from "node:assert/strict";
import COT from "../js/cot.js";

test("cot zscore: flat series yields null (zero stdev) and short series yields null", () => {
  assert.equal(COT.zscore([5, 5, 5, 5], 3), null);
  assert.equal(COT.zscore([1, 2, 3], 2, 156), null);
});

test("cot zscore: rising series tail scores positive vs 3y window", () => {
  const nets = [];
  for (let i = 0; i < 200; i++) nets.push(1000 + i); // linear rise
  const z = COT.zscore(nets, 199, 156);
  assert.ok(z !== null && z > 1.5, "z=" + z);
  const zEarly = COT.zscore(nets, 10, 156);
  assert.equal(zEarly, null);
});

test("cot extremeOf: classifies crowded sides at the measured 1.5 threshold", () => {
  assert.equal(COT.extremeOf(2.1), "long");
  assert.equal(COT.extremeOf(-1.8), "short");
  assert.equal(COT.extremeOf(1.5), "long");   // boundary inclusive
  assert.equal(COT.extremeOf(-1.5), "short");
  assert.equal(COT.extremeOf(1.4), null);
  assert.equal(COT.extremeOf(0), null);
  assert.equal(COT.extremeOf(null), null);
});

test("cot parseRows + summarize: sorts by date and takes latest net", () => {
  const { dates, nets } = COT.parseRows([
    { report_date_as_yyyy_mm_dd: "2026-11-24T00:00:00.000", noncomm_positions_long_all: "100", noncomm_positions_short_all: "40" },
    { report_date_as_yyyy_mm_dd: "2026-12-01T00:00:00.000", noncomm_positions_long_all: "120", noncomm_positions_short_all: "30" }
  ]);
  assert.deepEqual(dates, ["2026-11-24", "2026-12-01"]);
  assert.deepEqual(nets, [60, 90]);
  const s = COT.summarize(dates, nets);
  assert.equal(s.date, "2026-12-01");
  assert.equal(s.net, 90);
});

test("cot fetchAll: caches to localStorage and serves from cache within TTL", async () => {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    // 160 weekly rows with a rising net position (module needs >= Z_WINDOW/4 rows)
    const rows = [];
    for (let i = 0; i < 160; i++) {
      const d = new Date(Date.UTC(2023, 6, 4) + i * 7 * 86400e3).toISOString().slice(0, 10);
      rows.push({ report_date_as_yyyy_mm_dd: d + "T00:00:00.000",
        noncomm_positions_long_all: String(200 + i), noncomm_positions_short_all: "50" });
    }
    return { ok: true, json: async () => rows };
  };
  const store = {};
  const fakeLS = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  };
  const realLS = globalThis.localStorage;
  globalThis.localStorage = fakeLS;
  try {
    const a = await COT.fetchAll(true);
    assert.ok(a.EUR && a.EUR.net === 309, "EUR summarized from stub (last row 359 long - 50 short)");
    const n = calls.length;
    assert.ok(n >= Object.keys(COT.MARKETS).length, "one request per mapped market");
    const b = await COT.fetchAll(false); // within TTL -> no new calls
    assert.equal(calls.length, n);
    assert.equal(b.EUR.net, 309);
  } finally {
    globalThis.localStorage = realLS;
  }
});
