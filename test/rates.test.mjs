import { test } from "node:test";
import assert from "node:assert/strict";
import RT from "../js/rates.js";

test("rates splitCsv: quote-aware, embedded commas and doubled quotes survive", () => {
  const f = RT.splitCsv('D,US,368,0,,"From 1 Jul 1954, to 18 Dec 1985: ""mid-point"" rate",4,SRC,,Title,2026-11-30,3.875,A,F,');
  assert.equal(f.length, 15);
  assert.equal(f[1], "US");
  assert.equal(f[5], 'From 1 Jul 1954, to 18 Dec 1985: "mid-point" rate');
  assert.equal(f[10], "2026-11-30");
  assert.equal(f[11], "3.875");
});

test("rates parseCsv: builds sorted step series per area and aliases XM to EUR", () => {
  const csv = [
    "FREQ,REF_AREA,UNIT_MEASURE,UNIT_MULT,TIME_FORMAT,COMPILATION,DECIMALS,SOURCE_REF,SUPP_INFO_BREAKS,TITLE,TIME_PERIOD,OBS_VALUE,OBS_STATUS,OBS_CONF,OBS_PRE_BREAK",
    'D,US,368,0,,"x, y",4,S,,T,2024-01-02,5.33,A,F,',
    'D,US,368,0,,"x, y",4,S,,T,2023-12-20,5.50,A,F,',
    'D,XM,368,0,,"x, y",4,S,,T,2024-01-02,4.00,A,F,',
    'D,JP,368,0,,"x, y",4,S,,T,2024-01-02,-0.10,A,F,'
  ].join("\n");
  const data = RT.parseCsv(csv);
  assert.ok(Array.isArray(data.US) && data.US.length === 2);
  assert.deepEqual(data.US[0], ["2023-12-20", 5.5], "sorted by date");
  assert.deepEqual(data.US[1], ["2024-01-02", 5.33]);
  assert.ok(data.EUR || data.EU, "XM aliased");
  assert.deepEqual((data.EU || data.EUR)[0], ["2024-01-02", 4]);
  assert.ok(data.JP[0][1] === -0.1);
});

test("rates rateAt: step lookup returns the last value on or before the date", () => {
  const steps = [["2023-12-20", 5.5], ["2024-01-02", 5.33], ["2024-03-21", 5.13]];
  assert.equal(RT.rateAt(steps, "2023-12-19"), null, "before first value");
  assert.equal(RT.rateAt(steps, "2023-12-20"), 5.5);
  assert.equal(RT.rateAt(steps, "2024-01-15"), 5.33);
  assert.equal(RT.rateAt(steps, "2026-01-01"), 5.13);
  assert.equal(RT.rateAt(null, "2024-01-02"), null);
  assert.equal(RT.rateAt([], "2024-01-02"), null);
});

test("rates differential: base minus quote latest policy rates for a 6-letter pair", () => {
  const data = {
    US: [["2024-01-02", 5.33]],
    EU: [["2024-01-02", 4.0]],
    JP: [["2024-01-02", -0.1]]
  };
  const d1 = RT.differential("EURUSD", data);
  assert.deepEqual(d1, { base: "EUR", quote: "USD", baseRate: 4.0, quoteRate: 5.33, diff: -1.33 });
  const d2 = RT.differential("USD/JPY", data);
  assert.equal(d2.diff, 5.43);
  assert.equal(d2.fav, undefined);
  assert.equal(RT.differential("XYZ123", data), null, "unknown currency");
  assert.equal(RT.differential("EUR", data), null, "malformed pair");
  assert.equal(RT.differential("EURUSD", null), null);
});

test("rates constants: 8 major areas covered, BIS host + store configured", () => {
  assert.equal(Object.keys(RT.AREAS).length, 8);
  assert.equal(RT.AREAS.EUR, "XM", "euro area is XM in BIS WS_CBPOL");
  assert.ok(RT.HOST.includes("stats.bis.org"));
  assert.ok(RT.TTL >= 24 * 3600e3 / 2);
});
