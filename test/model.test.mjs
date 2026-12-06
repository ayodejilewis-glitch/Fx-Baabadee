import { test } from "node:test";
import assert from "node:assert/strict";
import A from "../js/analyzer.js"; // must import before model.js (module reads it at import time)
import M from "../js/model.js";

test("trainLogistic: converges on linearly separable synthetic data", () => {
  const X = [], y = [];
  for (let i = 0; i < 200; i++) {
    const up = i % 2 === 0;
    X.push([1, up ? 0.9 : -0.9, up ? 0.8 : -0.8, 0, 0, 0, 0, 0, 0, 0]);
    y.push(up ? 1 : 0);
  }
  const w = M.trainLogistic(X, y);
  assert.ok(w, "weights returned");
  const pUp = M.predict(w, [1, 0.9, 0.8, 0, 0, 0, 0, 0, 0, 0]);
  const pDown = M.predict(w, [1, -0.9, -0.8, 0, 0, 0, 0, 0, 0, 0]);
  assert.ok(pUp > 0.8, "pUp=" + pUp);
  assert.ok(pDown < 0.2, "pDown=" + pDown);
});

test("trainLogistic: rejects malformed feature matrices", () => {
  assert.equal(M.trainLogistic([[1, 2, 3]], [1]), null);
  assert.equal(M.trainLogistic([], []), null);
  assert.equal(M.predict(null, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), null);
});

test("buildFeatures: 10 features with bias, defined for a valid window", () => {
  const closes = Array.from({ length: 200 }, (_, i) => 1.0 + i * 0.001);
  const x = M.buildFeatures(closes, 199, null);
  assert.equal(x.length, 10);
  assert.equal(x[0], 1);
  for (const v of x) assert.ok(Number.isFinite(v), "feature not finite: " + v);
});

test("trainPairModel + modelProbability: trains on 2y-like history and outputs a probability", () => {
  // trending series with a sine wiggle -> labels are learnable
  const closes = [];
  for (let i = 0; i < 500; i++) closes.push(1.0 + i * 0.0004 + 0.002 * Math.sin(i / 7));
  const model = M.trainPairModel(closes, null);
  assert.ok(model && model.w && model.n > 200, "model trained");
  const prob = M.modelProbability(model, closes, null);
  assert.ok(prob !== null && prob > 0 && prob < 1, "prob=" + prob);
  assert.ok(prob > 0.5, "strong uptrend should read prob > 0.5, got " + prob);
});

test("trainPairModel: insufficient history returns null", () => {
  assert.equal(M.trainPairModel([1, 2, 3], null), null);
  assert.equal(M.trainPairModel(Array.from({ length: 100 }, (_, i) => 1 + i * 0.001), null), null);
});

test("walkForward: expanding-window evaluation with base and kept subsets", () => {
  const closes = [];
  for (let i = 0; i < 500; i++) closes.push(1.0 + i * 0.0004 + 0.004 * Math.sin(i / 9));
  const r = M.walkForward(closes, null);
  assert.ok(r, "walkForward returned");
  assert.ok(r.base.n > 0, "base signals fired: " + r.base.n);
  assert.ok(r.preds.length > 0, "model predictions made");
  assert.ok(r.kept.n <= r.base.n, "kept subset cannot exceed base");
  const rate = r.rate(r.base);
  assert.ok(rate > 0 && rate <= 1);
});
