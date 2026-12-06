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

test("cot zAt: finds the last weekly report on or before the date, null before history", () => {
  const dates = ["2024-01-02", "2024-01-09", "2024-01-16", "2024-01-23"];
  const nets = [10, 20, 30, 40];
  // window 156 -> not enough history: null even for in-range dates
  assert.equal(COT.zAt(dates, nets, "2024-01-20", 156), null);
  // small window: latest report <= d
  assert.equal(COT.zAt(dates, nets, "2024-01-20", 2), COT.zscore(nets, 2, 2));
  assert.equal(COT.zAt(dates, nets, "2024-01-09", 2), COT.zscore(nets, 1, 2));
  assert.equal(COT.zAt(dates, nets, "2023-12-25", 2), null, "before first report");
  assert.equal(COT.zAt(null, null, "2024-01-20", 2), null);
});

test("cot zFeature: per-bar z(base) - z(quote), missing legs contribute 0", () => {
  const barDates = ["2024-01-10", "2024-01-17", "2024-01-24"];
  const base = { dates: ["2024-01-02", "2024-01-09", "2024-01-16", "2024-01-23"], nets: [10, 20, 30, 40] };
  const quote = { dates: ["2024-01-02", "2024-01-09", "2024-01-16", "2024-01-23"], nets: [-10, -20, -30, -40] };
  const f = COT.zFeature(barDates, base, quote, 2);
  assert.equal(f.length, 3);
  // each bar: z(base) - z(quote); quote nets mirror base so z(quote) = -z(base) -> feature = 2*z(base)
  for (let i = 0; i < 3; i++) {
    const expected = 2 * COT.zscore(base.nets, i + 1, 2);
    assert.ok(Math.abs(f[i] - expected) < 1e-9, `bar ${i}: ${f[i]} vs ${expected}`);
  }
  const fNoQuote = COT.zFeature(barDates, base, null, 2);
  assert.ok(Math.abs(fNoQuote[2] - COT.zscore(base.nets, 2, 2)) < 1e-9, "missing quote -> z(base) alone");
  assert.equal(COT.zFeature(null, base, quote, 2), null);
});
