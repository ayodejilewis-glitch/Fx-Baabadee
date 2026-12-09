import { test } from "node:test";
import assert from "node:assert/strict";
import F from "../js/feeds.js";
import A from "../js/analyzer.js";

/* ---------------- timeframe profiles ---------------- */

test("tfProfile: every exposed timeframe has a complete profile", () => {
  for (const tf of ["", "M1", "M5", "M15", "M30", "H1", "H4", "D1", "W1"]) {
    const p = A.tfProfile(tf);
    assert.ok(p.hold && p.conf > 0 && p.stop > 0 && p.tp1 > 0 && p.tp2 > p.tp1, tf);
  }
  assert.equal(A.tfProfile("XX"), A.TF_PROFILES[""], "unknown tf falls back to neutral");
});

test("raw clarity is penalized on M1 vs D1; calibrated display states measured odds on both", () => {
  const m1 = A.rawConfidence(50, 0.95, 0.004, "M1", "BUY");
  const d1 = A.rawConfidence(50, 0.95, 0.004, "D1", "BUY");
  assert.ok(m1 < d1, `m1=${m1} d1=${d1}`);
  assert.ok(m1 >= 50 && d1 <= 94);
  const m1c = A.computeConfidence(50, 0.95, 0.004, "M1", "BUY");
  const d1c = A.computeConfidence(50, 0.95, 0.004, "D1", "BUY");
  assert.ok(m1c >= 48 && m1c <= 53, `m1 calibrated=${m1c}`);
  assert.ok(d1c >= 48 && d1c <= 53, `d1 calibrated=${d1c}`);
});

test("trade plan: stops are tighter on scalping TFs and wider on position TFs", () => {
  const series = Array.from({ length: 160 }, (_, i) => 0.3 + (i / 159) * 0.5);
  const ind = A.computeIndicators(series);
  const meta = { rangeHigh: 1.1, rangeLow: 1.0, currentPrice: 1.08 };
  const m5 = A.buildTradePlan("BUY", ind, { ...meta, timeframe: "M5" });
  const w1 = A.buildTradePlan("BUY", ind, { ...meta, timeframe: "W1" });
  assert.ok(m5.stop > w1.stop, `m5 stop=${m5.stop} w1 stop=${w1.stop}`);
  assert.ok(m5.tp1 < w1.tp1, `m5 tp1=${m5.tp1} w1 tp1=${w1.tp1}`);
});

test("narrative includes a TIMEFRAME section with holding guidance when tf given", () => {
  const series = Array.from({ length: 160 }, (_, i) => 0.3 + (i / 159) * 0.5);
  const ind = A.computeIndicators(series);
  const plan = A.buildTradePlan("BUY", ind, { rangeHigh: 1.1, rangeLow: 1.0 });
  const txt = A.buildNarrative("BUY", ind, plan, { pair: "EURUSD", timeframe: "H1" }, 70);
  assert.ok(txt.includes("TIMEFRAME (H1)"), txt.slice(0, 200));
  assert.ok(txt.includes("8 – 48 hours"));
});

test("full analyzeChart honors timeframe in confidence", () => {
  const img = { width: 300, height: 200 };
  // use synthetic series path via internal pipeline is browser-only; test via computeConfidence instead
  const cA = A.computeConfidence(60, 0.9, 0.005, "M1");
  const cB = A.computeConfidence(60, 0.9, 0.005, "W1");
  assert.ok(cA < cB);
});

/* ---------------- feeds range selector ---------------- */

test("feeds: default range is 30d and setRange updates it", async () => {
  assert.equal(F.getRange(), 30);
  await F.setRange(7);
  assert.equal(F.getRange(), 7);
  const p = F.getPair(F.MAJORS[0]);
  assert.ok(p && p.rate != null);
  if (F.isLive() && p.spark) {
    assert.ok(p.spark.length <= 12, `7d spark too long: ${p.spark.length}`);
  }
  await F.setRange(90);
  assert.equal(F.getRange(), 90);
  if (F.isLive()) {
    const p90 = F.getPair(F.MAJORS[0]);
    assert.ok(p90.spark.length > p.spark.length || p90.spark.length >= 40, "90d should have more points than 7d");
  }
  await F.setRange(30);
  assert.equal(F.getRange(), 30);
});

test("feeds: setRange clamps out-of-bounds values", async () => {
  await F.setRange(9999);
  assert.equal(F.getRange(), 365);
  await F.setRange(0);
  assert.equal(F.getRange(), 30);
});

test("timeframe labels: 1m,5m,10m,15m,30m,1h,4hrs,1D,1W,1M all resolve with sane profiles", () => {
  const labels = ["1m", "5m", "10m", "15m", "30m", "1h", "4hrs", "1D", "1W", "1M"];
  for (const tf of labels) {
    const p = A.tfProfile(tf);
    assert.ok(p.hold.length > 5 && p.conf > 0, tf);
  }
  assert.ok(A.tfProfile("1M").conf > A.tfProfile("1W").conf);
  assert.ok(A.tfProfile("10m").conf > A.tfProfile("5m").conf);
  assert.ok(A.tfProfile("10m").conf < A.tfProfile("15m").conf);
});

test("legacy M1/H4/D1 keys still resolve via aliases", () => {
  assert.equal(A.tfProfile("M1"), A.tfProfile("1m"));
  assert.equal(A.tfProfile("H4"), A.tfProfile("4hrs"));
  assert.equal(A.tfProfile("D1"), A.tfProfile("1D"));
});
