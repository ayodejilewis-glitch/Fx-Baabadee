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

function paintDowntrend(data, w, h) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    data[i] = BG[0]; data[i + 1] = BG[1]; data[i + 2] = BG[2]; data[i + 3] = 255;
  }
  for (let x = 6; x < w - 6; x++) {
    const yc = Math.round(20 + (x / w) * (h * 0.7));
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

/* ---------------- 90% delivery gate ---------------- */

const bandsFixture = (rate) => [
  { band: "70%+", claimedLo: 70, n: 20, dirHits: Math.round(20 * rate), dirRate: rate },
  { band: "60\u201369%", claimedLo: 60, n: 20, dirHits: Math.round(20 * rate), dirRate: rate },
  { band: "50\u201359%", claimedLo: 50, n: 20, dirHits: Math.round(20 * rate), dirRate: rate }
];

test("delivery gate: band beating its own measured claim keeps the signal", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { deliveryGate: { bands: bandsFixture(0.95), total: 60 } }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "BUY");
  assert.equal(r.gate.enabled, true);
  assert.equal(r.gate.pass, true);
  assert.ok(r.narrative.includes("DELIVERY GATE"), r.narrative.slice(-300));
});

test("delivery gate: band below its own claim is held to HOLD", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { deliveryGate: { bands: bandsFixture(0.45), total: 60 } }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.equal(r.gate.pass, false);
  assert.ok(r.confidence <= 60, "HOLD confidence should sit in the 30-60 band, got " + r.confidence);
  assert.ok(r.narrative.includes("no signal is issued"), r.narrative.slice(-300));
});

test("delivery gate: unmeasured band is held (strict)", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { deliveryGate: { bands: [], total: 0 } }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.equal(r.gate.unmeasured, true);
  assert.ok(r.narrative.includes("unmeasured"), r.narrative.slice(-300));
});

test("delivery gate: small-sample band (n<20) is treated as unmeasured even with a perfect rate", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const bands = bandsFixture(1.0).map(b => Object.assign({}, b, { n: 15 }));
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { deliveryGate: { bands, total: 45 } }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.equal(r.gate.unmeasured, true);
});

test("delivery gate: already-HOLD verdicts are untouched by the gate", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { proFilters: true, dailyCloses: downTrend, deliveryGate: { bands: bandsFixture(0.5), total: 60 } }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.equal(r.gate, null); // gate never ran — verdict was already HOLD from the confluence veto
});

/* ---------------- pair gate (50% pooled minimum) ---------------- */

test("pair gate: pair below 50% measured accuracy is held to HOLD", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { pairGate: { dirRate: 0.265, n: 136, min: 0.5, minN: 20 } }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.equal(r.pairGate.pass, false);
  assert.ok(r.confidence <= 60, "HOLD confidence should sit in the 30-60 band, got " + r.confidence);
  assert.ok(r.narrative.includes("worse than a coin flip"), r.narrative.slice(-300));
});

test("pair gate: pair above 50% measured accuracy keeps the signal", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { pairGate: { dirRate: 0.642, n: 137, min: 0.5, minN: 20 } }));
  assert.ok(!r.error, r.error || "");
  assert.notEqual(r.action, "HOLD");
  assert.equal(r.pairGate.pass, true);
  assert.ok(r.narrative.includes("cleared for trading"), r.narrative.slice(-300));
});

test("pair gate: unmeasured pair passes through with a warning", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { pairGate: { dirRate: null, n: 0, min: 0.5, minN: 20 } }));
  assert.ok(!r.error, r.error || "");
  assert.notEqual(r.action, "HOLD");
  assert.equal(r.pairGate.unmeasured, true);
  assert.ok(r.narrative.includes("unmeasured"), r.narrative.slice(-300));
});

test("pair gate: small-sample pair (n<20) is treated as unmeasured", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { pairGate: { dirRate: 0.9, n: 12, min: 0.5, minN: 20 } }));
  assert.ok(!r.error, r.error || "");
  assert.notEqual(r.action, "HOLD");
  assert.equal(r.pairGate.unmeasured, true);
});

test("pair gate: off by default — no meta.pairGate means no intervention", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, {}));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.pairGate, null);
});

/* ---------------- USD-index veto (dollar side) ---------------- */

test("decideSignal: custom threshold parameter", () => {
  assert.equal(A.decideSignal(14).action, "HOLD");   // default ±18
  assert.equal(A.decideSignal(14, 12).action, "BUY"); // lowered threshold admits it
  assert.equal(A.decideSignal(-25, 30).action, "HOLD"); // raised threshold rejects it
  assert.equal(A.decideSignal(-30, 30).action, "SELL");
  assert.equal(A.decideSignal(-25, 12).action, "SELL");
  assert.equal(A.decideSignal(0, 12).action, "HOLD");
});

test("USD veto: BUY on a pair whose USD side fights a strong dollar trend is held", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  // chart says BUY EUR/USD (long EUR, short USD); USD index rising = strong dollar → conflict
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { proFilters: true, usdIndex: { closes: upTrend, usdFirst: false } }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.ok(r.pro && r.pro.usd && r.pro.usd.veto, "usd veto should fire");
  assert.ok(r.narrative.includes("DOLLAR VETO"), r.narrative.slice(-300));
});

test("USD veto: aligned dollar trend keeps the signal", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  // USD index falling = weak dollar → BUY EUR/USD agrees
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { proFilters: true, usdIndex: { closes: downTrend, usdFirst: false } }));
  assert.ok(!r.error, r.error || "");
  assert.notEqual(r.action, "HOLD");
  assert.ok(r.pro && r.pro.usd && !r.pro.usd.veto);
  assert.ok(r.narrative.includes("DOLLAR CHECK"), r.narrative.slice(-300));
});

test("USD veto: too-short index series is ignored", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { proFilters: true, usdIndex: { closes: upTrend.slice(0, 60), usdFirst: false } }));
  assert.ok(!r.error, r.error || "");
  assert.notEqual(r.action, "HOLD");
  assert.ok(r.pro && r.pro.usd && !r.pro.usd.enabled);
});

/* ---- COT crowd veto ---- */
test("COT crowd veto: BUY into a max-long crowded base currency is held", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, {
    proFilters: true, cot: { EUR: { z: 2.1, net: 120000, date: "2026-12-01" }, USD: null }
  }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.ok(r.pro && r.pro.cot && r.pro.cot.enabled && r.pro.cot.veto, "cot veto should fire");
  assert.ok(r.narrative.includes("CROWD VETO"), r.narrative.slice(-300));
});

test("COT crowd veto: uncrowded positioning keeps the signal", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, {
    proFilters: true, cot: { EUR: { z: 0.4, net: 20000, date: "2026-12-01" }, USD: null }
  }));
  assert.ok(!r.error, r.error || "");
  assert.notEqual(r.action, "HOLD");
  assert.ok(r.pro && r.pro.cot && !r.pro.cot.veto);
  assert.ok(r.narrative.includes("CROWD CHECK"), r.narrative.slice(-300));
});

test("COT crowd veto: selling a max-short crowded quote currency is held", () => {
  // USD/JPY SELL = short JPY (quote); crowd max-short JPY -> with the crowd -> veto
  const img = makeCanvasStub(300, 200, paintDowntrend);
  const meta = Object.assign({}, BASE_META, { pair: "USDJPY", timeframe: "H1", rangeHigh: 1.1, rangeLow: 1.0, currentPrice: 1.085 });
  const r = A.analyzeChart(img, Object.assign({}, meta, {
    proFilters: true, cot: { JPY: { z: -1.8, net: -90000, date: "2026-12-01" }, USD: null }
  }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.ok(r.pro && r.pro.cot && r.pro.cot.veto);
});

test("COT crowd veto: pair with no mapped COT legs passes through", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const meta = Object.assign({}, BASE_META, { pair: "NZDUSD", timeframe: "H1", rangeHigh: 1.1, rangeLow: 1.0, currentPrice: 1.085 });
  const r = A.analyzeChart(img, Object.assign({}, meta, {
    proFilters: true, cot: { EUR: { z: 2.0, net: 100000, date: "2026-12-01" } }
  }));
  assert.ok(!r.error, r.error || "");
  assert.notEqual(r.action, "HOLD");
  assert.ok(r.pro && r.pro.cot && r.pro.cot.enabled);
  assert.equal(r.pro.cot.veto, false);
});

/* ---- Walk-forward model veto ---- */
test("model veto: signal contradicting the trained model direction is held", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  // chart reads BUY (up); model probability reads strongly down -> veto
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, {
    proFilters: true, model: { prob: 0.18, n: 470 }
  }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.ok(r.pro && r.pro.model && r.pro.model.enabled && r.pro.model.veto, "model veto should fire");
  assert.ok(r.narrative.includes("MODEL VETO"), r.narrative.slice(-300));
});

test("model check: model agreeing with the call keeps the signal", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, {
    proFilters: true, model: { prob: 0.82, n: 470 }
  }));
  assert.ok(!r.error, r.error || "");
  assert.notEqual(r.action, "HOLD");
  assert.ok(r.pro && r.pro.model && !r.pro.model.veto);
  assert.ok(r.narrative.includes("MODEL CHECK"), r.narrative.slice(-300));
});

test("model: absent or null probability leaves the signal untouched", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, {
    proFilters: true, model: { prob: null, n: 0 }
  }));
  assert.ok(!r.error, r.error || "");
  assert.notEqual(r.action, "HOLD");
  assert.ok(r.pro && r.pro.model && !r.pro.model.enabled);
});

test("heldCall: a vetoed verdict reports the chart's pre-filter call", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, {
    proFilters: true, model: { prob: 0.18, n: 470 }
  }));
  assert.ok(!r.error, r.error || "");
  assert.equal(r.action, "HOLD");
  assert.equal(r.heldCall, "BUY");
  const r2 = A.analyzeChart(img, Object.assign({}, BASE_META, {
    proFilters: true, model: { prob: 0.82, n: 470 }
  }));
  assert.equal(r2.heldCall, null, "no heldCall when the signal stands");
});

test("pro filters: regime context line appears with sufficient daily history and quotes the measured regime when available", () => {
  const img = makeCanvasStub(300, 200, paintUptrend);
  const r = A.analyzeChart(img, Object.assign({}, BASE_META, { proFilters: true, dailyCloses: upTrend }));
  assert.ok(r.narrative.includes("REGIME CONTEXT"), "regime narrative present");
  assert.ok(/trending|ranging|mixed/.test(r.narrative), "regime classified");
  // with the pair gate's measured regime split, the narrative quotes it
  const r2 = A.analyzeChart(img, Object.assign({}, BASE_META, {
    proFilters: true, dailyCloses: upTrend,
    pairGate: { dirRate: 0.51, n: 4600, min: 0.5, minN: 20,
      regimes: { threshold: 0.004, buckets: { "trending · low-vol": { n: 1200, ok: 620, rate: 0.5167 } } } }
  }));
  assert.ok(r2.narrative.includes("26-year history"), "quotes measured regime rate");
  // too few closes -> no regime line
  const img3 = makeCanvasStub(300, 200, paintUptrend);
  const r3 = A.analyzeChart(img3, Object.assign({}, BASE_META, { proFilters: true, dailyCloses: upTrend.slice(0, 50) }));
  assert.ok(!r3.narrative.includes("REGIME CONTEXT"), "no regime line on shallow history");
});
