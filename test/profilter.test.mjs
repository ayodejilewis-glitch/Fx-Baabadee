import { test } from "node:test";
import assert from "node:assert/strict";
import A from "../js/analyzer.js";

/* Stub a browser canvas so extractSeriesFromImage runs in Node (same pattern as
 * extraction.test.mjs): a blue uptrend line across a dark chart. */
function makeCanvasStub(w, h, painter) {
  const data = new Uint8ClampedArray(w * h * 4);
  painter(data, w, h);
  const ctx = {
    drawImage() {},
    getImageData: () => ({ data, width: w, height: h })
  };
  const canvas = { width: w, height: h, getContext: () => ctx };
  globalThis.document = { createElement: () => canvas };
  return { width: w, height: h };
}

const BG = [16, 20, 28];
function paintUptrend(data, w, h) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    data[i] = BG[0]; data[i + 1] = BG[1]; data[i + 2] = BG[2]; data[i + 3] = 255;
  }
  for (let x = 6; x < w - 6; x++) {
    const yc = Math.round(h - 20 - (x / w) * (h * 0.7));
    for (let dy = -2; dy <= 2; dy++) {
      const y = yc + dy;
      if (y < 0 || y >= h) continue;
      const i = (y * w + x) * 4;
      data[i] = 20; data[i + 1] = 120; data[i + 2] = 255; data[i + 3] = 255;
    }
  }
}

const BASE_META = { pair: "EURUSD", timeframe: "H1", rangeHigh: 1.1, rangeLow: 1.0, currentPrice: 1.085 };
const downTrend = Array.from({ length: 160 }, (_, i) => 1.5 - i * 0.002); // 160 daily closes, falling
const upTrend = Array.from({ length: 160 }, (_, i) => 1.0 + i * 0.002);   // 160 daily closes, rising

test("pro filters off: chart verdict is untouched and r.pro is absent", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "BUY");
  assert.equal(r.pro, null);
});

test("pro filters: opposing 120-day daily trend vetoes BUY down to HOLD", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { proFilters: true, dailyCloses: downTrend }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.equal(r.pro.confluence.enabled, true);
  assert.equal(r.pro.confluence.veto, true);
  assert.ok(r.pro.confluence.slowScore <= -8, "slowScore=" + r.pro.confluence.slowScore);
  assert.ok(r.narrative.includes("HIGHER-TIMEFRAME VETO"), r.narrative.slice(-300));
});

test("pro filters: agreeing daily trend keeps BUY and reports confluence", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { proFilters: true, dailyCloses: upTrend }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "BUY");
  assert.equal(r.pro.confluence.veto, false);
  assert.ok(r.narrative.includes("CONFLUENCE"), r.narrative.slice(-300));
});

test("pro filters: high-impact event within 1 day vetoes a directional call", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { proFilters: true, eventDays: 0, eventLabel: "FOMC rate decision" }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.equal(r.pro.event.veto, true);
  assert.ok(r.narrative.includes("EVENT VETO"), r.narrative.slice(-300));
});

test("pro filters: event 2-3 days out warns but keeps the directional call", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { proFilters: true, eventDays: 2, eventLabel: "US non-farm payrolls" }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "BUY");
  assert.equal(r.pro.event.veto, false);
  assert.ok(r.narrative.includes("EVENT-AWARE RISK"), r.narrative.slice(-300));
});

test("pro filters: too-short daily history leaves the confluence check disabled", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { proFilters: true, dailyCloses: upTrend.slice(0, 50) }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "BUY");
  assert.equal(r.pro.confluence.enabled, false);
});
