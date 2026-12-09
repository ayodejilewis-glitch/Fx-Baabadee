import { test } from "node:test";
import assert from "node:assert/strict";
import A from "../js/analyzer.js";

/* Stub a browser canvas so extractSeriesFromImage runs in Node. */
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

const BG = [16, 20, 28]; // dark chart background
function paintLineChart(data, w, h) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    data[i] = BG[0]; data[i + 1] = BG[1]; data[i + 2] = BG[2]; data[i + 3] = 255;
  }
  // blue uptrend line, 4px thick, rising across full width
  for (let x = 6; x < w - 6; x++) {
    const yc = Math.round(h - 20 - (x / w) * (h * 0.7));
    for (let dy = -2; dy <= 2; dy++) {
      const y = yc + dy;
      if (y < 0 || y >= h) continue;
      const i = (y * w + x) * 4;
      data[i] = 20; data[i + 1] = 120; data[i + 2] = 255; data[i + 3] = 255;
    }
  }
  // grey grid lines (should be ignored by the classifier)
  for (const gx of [50, 150, 250]) for (let y = 0; y < h; y++) {
    const i = (y * w + gx) * 4;
    data[i] = 40; data[i + 1] = 44; data[i + 2] = 52; data[i + 3] = 255;
  }
}

test("classifyPixel separates line / bullish / bearish / background", () => {
  const bg = { r: 16, g: 20, b: 28 };
  assert.equal(A.classifyPixel(16, 20, 28, bg), 0);                 // background
  assert.equal(A.classifyPixel(40, 44, 52, bg), 0);                 // grey grid
  assert.equal(A.classifyPixel(20, 120, 255, bg), 1);               // blue line
  assert.equal(A.classifyPixel(30, 200, 80, bg), 2);                // green candle
  assert.equal(A.classifyPixel(230, 60, 60, bg), 3);                // red candle
});

test("full pipeline: synthetic uptrend screenshot yields BUY with confidence", () => {
  const img = makeCanvasStub(300, 200, paintLineChart);
  const r = A.analyzeChart(img, { pair: "EURUSD", timeframe: "H1", rangeHigh: 1.1, rangeLow: 1.0, currentPrice: 1.085 });
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "BUY");
  assert.ok(r.confidence >= 48 && r.confidence <= 53, `confidence=${r.confidence}`);
  assert.ok(r.mode === "line", `mode=${r.mode}`);
  assert.ok(r.plan.entry > 1.0 && r.plan.entry < 1.1);
  assert.ok(r.narrative.includes("EURUSD"));
});

test("analyzeAndAnnotate draws overlay without errors", () => {
  let drew = 0;
  const ctx = {
    clearRect() { drew++; },
    drawImage() { drew++; },
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {}, fillText() {},
    setLineDash() {},
    strokeStyle: null, fillStyle: null, lineWidth: null, font: null
  };
  globalThis.document = {
    createElement: () => makeCanvasStub(300, 200, paintLineChart),
  };
  const img = makeCanvasStub(300, 200, paintLineChart);
  const overlay = { getContext: () => ctx, width: 0, height: 0 };
  const r = A.analyzeAndAnnotate(img, { pair: "EURUSD" }, overlay);
  assert.ok(!r.error);
  assert.equal(overlay.width, 300);
  assert.ok(drew >= 2);
});
