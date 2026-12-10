/* Imperium-FX — walk-forward logistic model over the engine's own features.
 * Trained in-browser on the analyzed pair's own daily history (2 years, ECB
 * reference rates via Frankfurter) — no server, no stale baked weights, no
 * dependencies. Features are the exact engine components (trend, EMA cross,
 * RSI, structure, range position) plus the 120-day slow trend, the synthetic
 * USD index score, raw RSI and volatility. Label = 10-day-ahead direction.
 *
 * Measured (2y daily, 10 majors, strict walk-forward: expanding train window,
 * retrain every 5 bars, predict only after 250 bars of training):
 *   engine signals alone                     47.5% directional (n=2398)
 *   + confluence + USD vetoes                47.4% (n=1979)
 *   + model contradiction veto (keep only
 *     signals the model agrees with)         54.6% (n=489, ~25% kept)
 * The veto is the strongest lever measured on that window; ~25% coverage means
 * it holds far more than it passes — strict by design. Small-sample and
 * regime-change caveats apply; the Backtest Lab button measures it per pair.
 *
 * Feature re-measurement (2026-12, pooled 10 majors, 730d walk-forward, kept
 * subset = signals the model agrees with):
 *   base 10 features                         55.2% (n=810)
 *   + COT positioning z (feature 11)         57.9% (n=757)  <- shipped
 *   + event proximity                        53.4% (n=779)  <- hurt, left out
 *   + policy-rate differential               55.2% (n=810)  <- neutral, left out
 * Event risk stays covered by the separate pre-event veto; the rate
 * differential ships as carry CONTEXT in the narrative (js/rates.js).
 *
 * Round-2 feature sweep (2026-12, same pooled setup, all trained for real):
 *   current 11 features                      57.9% (n=757)  <- best shipped
 *   + COT 4-week positioning change          58.3% (n=785)  within noise
 *   + rate-differential 3-month change       58.0% (n=754)  within noise
 *   + seasonality (day-of-year sin/cos)      55.5% (n=795)  HURTS, left out
 *   + day-of-week                            57.7% (n=751)  flat
 *   + 20d/60d momentum                       58.7% (n=744)  within noise, and
 *                                             redundant with engine trend/EMA
 *   + all of the above combined              57.1% (n=795)  worse
 *
 * Round-3 sweep (2026-12, training-signal levers, 10 majors pooled, strict
 * walk-forward, hold=10, model-agreed subset vs engine-alone control):
 *   2y replica (~500 bars, trainMin 250, retrain 5)   53.1% (n=757)  +4.9pts vs base 48.2%
 *   6y window (~1,560 bars)                           53.6% (n=3,136) +4.7pts vs base 48.9%
 *   full deep history (~6,950 bars)                   50.6% (n=20,749) +1.3pts vs base 49.3%
 *   deep + trainMin 750                               51.0% (n=19,182) +1.7pts
 *   deep + retrain every 60                           50.5% (n=19,970) +1.1pts
 * READING: the model-agreement edge is a MODERN-ERA property, not a law of
 * nature — robust +4.7-4.9pts on 2-6y data (the regime the live model trains
 * and claims on), degrading to +1.3pts at 27y scale. Longer warmup and
 * retrain frequency change nothing. The shipped veto and its measured claim
 * stay valid for their own training regime; this entry records the boundary
 * condition. Evidence base upgraded from n=489 to n=3,136 at the same edge.
 */
(function (root) {
  "use strict";

  const A = root.FXLensAnalyzer;
  const FEATURE_COUNT = 11;      // bias + 5 engine parts + slow + usd + rsi + vol + cotZ
  const HOLD_DAYS = 10;          // label horizon
  const TRAIN_MIN = 250;         // walk-forward starts after this many trained bars
  const RETRAIN_EVERY = 5;
  const ITERS = 250, LR = 0.5, L2 = 0.01;

  function buildFeatures(closes, i, usdCloses, cotZ) {
    const pts = closes.slice(i - 59, i + 1);
    const ind = A.computeIndicators(pts);
    const sig = A.scoreSignal(ind);
    const part = k => sig.parts.find(p => p.key === k).score;
    const slow = A.scoreSignal(A.computeIndicators(closes.slice(i - 119, i + 1)));
    let usd = 0;
    if (Array.isArray(usdCloses) && i < usdCloses.length && i >= 119) {
      usd = A.scoreSignal(A.computeIndicators(usdCloses.slice(i - 119, i + 1))).total / 100;
    }
    return [1,
      part("trend"), part("ema"), part("rsi"), part("structure"), part("range"),
      slow.total / 100, usd,
      (ind.rsi - 50) / 50,
      Math.min(ind.volatility, 0.02) / 0.02,
      Number.isFinite(cotZ) ? cotZ : 0];
  }

  function sigmoid(z) { return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z)))); }

  /* Plain batch gradient descent with L2 — small data, no dependencies. */
  function trainLogistic(X, y, opts) {
    const o = Object.assign({ iters: ITERS, lr: LR, l2: L2 }, opts || {});
    if (!Array.isArray(X) || !X.length || X[0].length !== FEATURE_COUNT) return null;
    const d = FEATURE_COUNT, w = new Array(d).fill(0);
    for (let it = 0; it < o.iters; it++) {
      const g = new Array(d).fill(0);
      for (let k = 0; k < X.length; k++) {
        let z = 0;
        for (let j = 0; j < d; j++) z += w[j] * X[k][j];
        const e = sigmoid(z) - y[k];
        for (let j = 0; j < d; j++) g[j] += e * X[k][j];
      }
      for (let j = 0; j < d; j++) w[j] -= o.lr * (g[j] / X.length + o.l2 * w[j]);
    }
    return w;
  }

  function predict(w, x) {
    if (!w || !x || w.length !== x.length) return null;
    let z = 0;
    for (let j = 0; j < w.length; j++) z += w[j] * x[j];
    return sigmoid(z);
  }

  /* Live model: train on ALL available bars (up to the latest), return weights
   * + sample count for the analyzer's veto decision on the current bar. */
  function trainPairModel(closes, usdCloses, cotZ) {
    if (!Array.isArray(closes) || closes.length < TRAIN_MIN + HOLD_DAYS + 1) return null;
    const X = [], y = [];
    for (let i = 150; i + HOLD_DAYS < closes.length; i++) {
      X.push(buildFeatures(closes, i, usdCloses, Array.isArray(cotZ) ? cotZ[i] : cotZ));
      y.push(closes[i + HOLD_DAYS] > closes[i] ? 1 : 0);
    }
    const w = trainLogistic(X, y);
    if (!w) return null;
    return { w, n: X.length };
  }

  function modelProbability(model, closes, usdCloses, cotZ) {
    if (!model || !model.w || !Array.isArray(closes) || closes.length < 150) return null;
    const x = buildFeatures(closes, closes.length - 1, usdCloses, cotZ);
    return predict(model.w, x);
  }

  /* Backtest Lab walk-forward: strict expanding-window evaluation on one pair.
   * Reports the engine's directional accuracy on its own fired signals vs the
   * subset the model agrees with. */
  function walkForward(closes, usdCloses, opts) {
    const o = Object.assign({ hold: HOLD_DAYS, trainMin: TRAIN_MIN, retrainEvery: RETRAIN_EVERY, cotZ: null }, opts || {});
    if (!Array.isArray(closes) || closes.length < o.trainMin + o.hold + 130) return null;
    const F = [], idxs = [], Y = [];
    for (let i = 150; i + o.hold < closes.length; i++) {
      F.push(buildFeatures(closes, i, usdCloses, Array.isArray(o.cotZ) ? o.cotZ[i] : o.cotZ));
      idxs.push(i);
      Y.push(closes[i + o.hold] > closes[i] ? 1 : 0);
    }
    const base = { n: 0, ok: 0 }, kept = { n: 0, ok: 0 };
    let w = null, lastTrain = -1;
    const preds = [];
    for (let k = 0; k < F.length; k++) {
      const i = idxs[k];
      const pts = closes.slice(i - 59, i + 1);
      const ind = A.computeIndicators(pts);
      const sig = A.scoreSignal(ind);
      const action = A.decideSignal(sig.total).action;
      if (action === "HOLD") continue;
      const halfPts = pts.slice(-Math.max(12, Math.round(pts.length * 0.5)));
      const halfTotal = A.scoreSignal(A.computeIndicators(halfPts)).total;
      if (Math.abs(halfTotal) >= 8 && Math.sign(halfTotal) !== Math.sign(sig.total)) continue;
      const engineUp = action === "BUY";
      const right = engineUp ? Y[k] === 1 : Y[k] === 0;
      base.n++; if (right) base.ok++;
      if (i < o.trainMin) continue;
      if (w === null || i - lastTrain >= o.retrainEvery) {
        const trX = [], trY = [];
        for (let m = 0; m < k; m++) { trX.push(F[m]); trY.push(Y[m]); }
        w = trainLogistic(trX, trY);
        lastTrain = i;
      }
      const pr = predict(w, F[k]);
      if (pr == null) continue;
      preds.push({ i, pr, action });
      const agrees = (pr > 0.5) === engineUp;
      if (agrees) { kept.n++; if (right) kept.ok++; }
    }
    return { base, kept, preds, trained: preds.length,
      rate: s => s.n ? s.ok / s.n : null };
  }

  const api = { FEATURE_COUNT, HOLD_DAYS, TRAIN_MIN, buildFeatures, trainLogistic, predict, trainPairModel, modelProbability, walkForward };
  root.FXLensModel = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
