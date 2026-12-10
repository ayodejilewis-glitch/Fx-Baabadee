import { test } from "node:test";
import assert from "node:assert/strict";
import F from "../js/feeds.js";
import A from "../js/analyzer.js";
import B from "../js/backtest.js";
import E from "../js/events.js";

test("backtest: steady uptrend produces BUY signals that reach TP1", () => {
  const closes = Array.from({ length: 160 }, (_, i) => 1.05 + i * 0.005);
  const trades = B.simulateTrades(closes, { tf: "1D", hold: 25 });
  assert.ok(trades.length > 10, `expected many signals, got ${trades.length}`);
  assert.ok(trades.every(t => t.action === "BUY"), "uptrend should only fire BUY");
  const s = B.summarize(trades);
  assert.ok(s.hitRate > 0.85, `steady uptrend hit rate should be near 1, got ${s.hitRate}`);
});

test("backtest: steady downtrend produces SELL signals that reach TP1", () => {
  const closes = Array.from({ length: 160 }, (_, i) => 1.45 - i * 0.005);
  const trades = B.simulateTrades(closes, { tf: "1D", hold: 25 });
  assert.ok(trades.length > 10);
  assert.ok(trades.every(t => t.action === "SELL"), "downtrend should only fire SELL");
  const s = B.summarize(trades);
  assert.ok(s.hitRate > 0.85, `steady downtrend hit rate should be near 1, got ${s.hitRate}`);
});

test("backtest: every trade has a valid shape and outcome", () => {
  const closes = Array.from({ length: 130 }, (_, i) => 1.08 + Math.sin(i / 5) * 0.02);
  const trades = B.simulateTrades(closes, { tf: "1D" });
  for (const t of trades) {
    assert.ok(["BUY", "SELL"].includes(t.action));
    assert.ok(["win", "loss", "timeout"].includes(t.outcome));
    assert.ok(t.conf >= 48 && t.conf <= 53, `conf ${t.conf} out of calibrated directional bounds`);
    assert.ok(["50\u201359%", "60\u201369%", "70%+"].includes(t.band));
    assert.ok(t.bars >= 1 && t.bars <= 10 + 1);
  }
});

test("backtest: summarize and grouping math", () => {
  const fake = [
    { outcome: "win", conf: 72, action: "BUY", band: "70%+" },
    { outcome: "win", conf: 75, action: "BUY", band: "70%+" },
    { outcome: "loss", conf: 66, action: "SELL", band: "60\u201369%" },
    { outcome: "timeout", conf: 55, action: "BUY", band: "50\u201359%" }
  ];
  const s = B.summarize(fake);
  assert.equal(s.trades, 4);
  assert.equal(s.decided, 3);
  assert.equal(s.wins, 2);
  assert.equal(s.losses, 1);
  assert.ok(Math.abs(s.hitRate - 2 / 3) < 1e-9);
  const bands = B.confidenceBands(fake);
  assert.deepEqual(bands.map(b => b.key), ["50\u201359%", "60\u201369%", "70%+"]);
  assert.equal(bands.find(b => b.key === "70%+").wins, 2);
  const acts = B.byAction(fake);
  assert.equal(acts.find(a => a.key === "SELL").losses, 1);
});

test("backtest: R:R and expectancy use the engine's own 1D profile", () => {
  const rr = B.rrOf("1D");
  assert.ok(Math.abs(rr - 6) < 1e-9, `1D tp1/stop should be 6, got ${rr}`);
  const sum = { hitRate: 0.5, wins: 1, losses: 1 };
  assert.ok(Math.abs(B.expectancy(sum, rr) - (0.5 * 6 - 0.5)) < 1e-9);
  assert.equal(B.expectancy({ hitRate: null }, rr), null);
  assert.equal(B.bandOf(70), "70%+");
  assert.equal(B.bandOf(60), "60\u201369%");
  assert.equal(B.bandOf(50), "50\u201359%");
});

test("backtest: short series returns no trades without crashing", () => {
  assert.deepEqual(B.simulateTrades([1, 2, 3], { tf: "1D" }), []);
  assert.deepEqual(B.simulateTrades(null, { tf: "1D" }), []);
});

test("backtest: directional accuracy is tracked and perfect on a steady trend", () => {
  const closes = Array.from({ length: 160 }, (_, i) => 1.05 + i * 0.005);
  const trades = B.simulateTrades(closes, { tf: "1D", hold: 25 });
  assert.ok(trades.length > 10);
  assert.ok(trades.every(t => t.dirOk === true), "uptrend: every BUY should end above entry");
  assert.ok(trades.every(t => typeof t.mfeR === "number" && t.mfeR > 0), "mfeR should be positive in an uptrend");
});

test("backtest: collectSignals + resolveAt reproduce the default simulation", () => {
  const closes = Array.from({ length: 140 }, (_, i) => 1.08 + Math.sin(i / 5) * 0.02);
  const sigs = B.collectSignals(closes, { tf: "1D" });
  const defaultTrades = B.simulateTrades(closes, { tf: "1D" });
  const at6 = B.resolveAt(sigs, closes, 6);
  assert.equal(sigs.length, defaultTrades.length);
  assert.deepEqual(at6.map(t => t.outcome), defaultTrades.map(t => t.outcome));
  const at1 = B.resolveAt(sigs, closes, 1);
  const s1 = B.summarize(at1);
  assert.ok(s1.hitRate == null || s1.hitRate >= (B.summarize(defaultTrades).hitRate || 0), "closer target should not reduce hit rate");
});

test("backtest: adaptive target needs CAL_MIN calibration signals and stays within [1, maxR]", () => {
  const few = Array.from({ length: 75 }, (_, i) => 1.05 + Math.sin(i / 7) * 0.01);
  const sigsFew = B.collectSignals(few, { tf: "1D" });
  assert.equal(B.adaptiveTargetR(sigsFew, few, 6), null, "too few signals -> no calibration");
  const many = Array.from({ length: 220 }, (_, i) => 1.05 + Math.sin(i / 9) * 0.015 + i * 0.0004);
  const sigsMany = B.collectSignals(many, { tf: "1D" });
  const cal = B.adaptiveTargetR(sigsMany, many, 6);
  assert.ok(cal != null, "enough signals should calibrate");
  assert.ok(cal.k >= 1 && cal.k <= 6, `calibrated target ${cal.k} outside [1,6]`);
  assert.ok(cal.n >= B.CAL_MIN);
});

test("backtest: confluence veto keeps trend-aligned signals and kills opposed ones", () => {
  const uptrend = Array.from({ length: 200 }, (_, i) => 1.05 + i * 0.005);
  const sigsBase = B.collectSignals(uptrend, { tf: "1D" }).filter(s => s.idx >= 120);
  const sigsConf = B.collectSignals(uptrend, { tf: "1D", slowWindow: 120 });
  assert.equal(sigsConf.length, sigsBase.length, "steady uptrend: slow window agrees, nothing vetoed");
  assert.ok(sigsConf.every(s => s.action === "BUY"));

  /* Long downtrend then a sharp late bounce: fast window screams BUY while the
   * 120-bar trend is still bearish -> the confluence veto must step in. */
  const mixed = [];
  for (let i = 0; i < 190; i++) mixed.push(1.50 - i * 0.004);           // deep downtrend
  for (let i = 0; i < 60; i++) mixed.push(mixed[189] + (i + 1) * 0.010); // sharp bounce
  const base = B.collectSignals(mixed, { tf: "1D" }).filter(s => s.idx >= 120);
  const conf = B.collectSignals(mixed, { tf: "1D", slowWindow: 120 });
  assert.ok(conf.length < base.length, `expected vetoes in counter-trend bounce, base=${base.length} conf=${conf.length}`);
});

test("backtest: collectSignals with slowWindow starts at the slow window for fair comparison", () => {
  const closes = Array.from({ length: 140 }, (_, i) => 1.08 + Math.sin(i / 5) * 0.02);
  const sigs = B.collectSignals(closes, { tf: "1D", slowWindow: 120 });
  assert.ok(sigs.every(s => s.idx >= 120), "confluence signals must start at the slow window");
});

test("backtest: eventFilter vetoes only signals inside the pre-event window", () => {
  const dates = ["2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const sigs = [
    { idx: 0, action: "BUY" },  // Thu -> NFP next day (1 day before) -> veto
    { idx: 1, action: "BUY" },  // Mon -> FOMC Wed (2 days) -> veto
    { idx: 2, action: "BUY" },  // Tue -> FOMC Wed (1 day) -> veto
    { idx: 3, action: "SELL" }, // FOMC day itself -> veto
    { idx: 4, action: "SELL" }, // after -> keep
    { idx: 5, action: "SELL" }  // well clear -> keep
  ];
  const ef = B.eventFilter(sigs, dates, 3);
  assert.equal(ef.enabled, true);
  assert.equal(ef.vetoed, 4, `expected 4 vetoes, got ${ef.vetoed}`);
  assert.equal(ef.sigs.length, 2);
  assert.deepEqual(ef.sigs.map(s => s.idx), [4, 5]);
});

test("backtest: calibration bands measure directional delivery vs the claim", () => {
  const uptrend = Array.from({ length: 200 }, (_, i) => 1.05 + i * 0.005);
  const trades = B.simulateTrades(uptrend, { tf: "1D", hold: 25 });
  const cal = B.calibrationFromTrades(trades);
  assert.equal(cal.total, trades.length);
  assert.ok(cal.overall > 0.99, "uptrend: directional accuracy should be ~100%");
  assert.ok(trades.every(t => t.dirOk), "every trade dirOk in uptrend");
  for (const b of cal.bands) {
    assert.ok(["50\u201359%", "60\u201369%", "70%+"].includes(b.band));
    assert.equal(b.dirHits, b.n, "uptrend: all dirHits");
    if (b.n) assert.ok(b.dirRate > 0.99);
    assert.ok(["too few", "overconfident", "slightly high", "calibrated", "underconfident"].includes(b.verdict));
  }
  const seventy = cal.bands.find(b => b.band === "70%+");
  if (seventy.n >= 8) assert.equal(seventy.verdict, "underconfident", "100% delivery above the 70% claim");
});

test("backtest: calibrationVerdict thresholds", () => {
  const mk = (n, dirHits, lo) => B.calibrationVerdict({ n, dirRate: dirHits / n, claimedLo: lo });
  assert.equal(mk(5, 5, 70), "too few");
  assert.equal(mk(20, 10, 70), "overconfident");   // 50% vs 70% claim
  assert.equal(mk(20, 13, 70), "slightly high");   // 65% vs 70%
  assert.equal(mk(20, 14, 70), "calibrated");      // 70% exactly
  assert.equal(mk(20, 18, 70), "underconfident");  // 90% vs 70%
  assert.equal(mk(20, 6, 50), "overconfident");    // 30% vs 50% claim, gap -0.20 <= -0.15
});

test("deliveryVerdict: measured-claim gate classifier thresholds", () => {
  assert.equal(B.deliveryVerdict(0.55, 20, 50), "pass");   // beats its own 50% claim
  assert.equal(B.deliveryVerdict(0.62, 30, 60), "pass");
  assert.equal(B.deliveryVerdict(0.71, 20, 70), "pass");
  assert.equal(B.deliveryVerdict(0.58, 20, 60), "close");  // within 5 pts below the claim
  assert.equal(B.deliveryVerdict(0.5, 20, 60), "low");     // 10 pts below the 60% claim
  assert.equal(B.deliveryVerdict(0.44, 20, 50), "low");
  assert.equal(B.deliveryVerdict(0.9, 20, 70), "pass");    // 90% still clears a 70% claim
  assert.equal(B.deliveryVerdict(1.0, 19, 50), "unmeasured"); // n < 20
  assert.equal(B.deliveryVerdict(null, 0, 50), "unmeasured");
  assert.equal(B.deliveryVerdict(undefined, 0, 70), "unmeasured");
  assert.equal(B.GATE_MIN_N, 20);
});

test("gate history: upsert replaces same-day, appends others, caps length", () => {
  const mk = (date, r) => ({ date, cells: { "EUR/USD": { "70%+": [r, 10] } } });
  let h = B.upsertDailySnapshot([], "2026-12-04", mk("2026-12-04", 0.5).cells, 3);
  h = B.upsertDailySnapshot(h, "2026-12-05", mk("2026-12-05", 0.6).cells, 3);
  h = B.upsertDailySnapshot(h, "2026-12-05", mk("2026-12-05", 0.7).cells, 3); // same-day replace, latest wins
  assert.equal(h.length, 2);
  assert.equal(h[1].cells["EUR/USD"]["70%+"][0], 0.7);
  h = B.upsertDailySnapshot(h, "2026-12-06", mk("2026-12-06", 0.8).cells, 3);
  h = B.upsertDailySnapshot(h, "2026-12-07", mk("2026-12-07", 0.9).cells, 3); // cap=3 drops oldest
  assert.equal(h.length, 3);
  assert.equal(h[0].date, "2026-12-05");
});

test("gate history: delta vs lookback snapshot", () => {
  const mk = (date, r) => ({ date, cells: { "EUR/USD": { "70%+": [r, 10] } } });
  const h = [mk("2026-11-28", 0.5), mk("2026-12-01", 0.55), mk("2026-12-06", 0.62)];
  const d = B.gateDelta(h, "2026-12-06", "EUR/USD", "70%+", 7);
  // target = 2026-11-29; latest snapshot <= target is 2026-11-28 (0.5) → delta 0.12
  assert.ok(d && Math.abs(d.delta - 0.12) < 1e-9);
  assert.equal(d.pastDate, "2026-11-28");
  assert.equal(d.pastRate, 0.5);
  assert.equal(B.gateDelta(h, "2026-11-28", "EUR/USD", "70%+", 7), null); // no past snapshot
  assert.equal(B.gateDelta(h, "2026-12-06", "EUR/USD", "60–69%", 7), null); // band missing
  assert.equal(B.gateDelta([mk("2026-12-06", null)], "2026-12-06", "EUR/USD", "70%+", 7), null); // unmeasured rate
});

test("pairGateVerdict: coin-flip classifier thresholds", () => {
  assert.equal(B.pairGateVerdict(0.5, 20), "pass");
  assert.equal(B.pairGateVerdict(0.642, 137), "pass");
  assert.equal(B.pairGateVerdict(0.49, 100), "close");
  assert.equal(B.pairGateVerdict(0.45, 100), "close");
  assert.equal(B.pairGateVerdict(0.449, 100), "low");
  assert.equal(B.pairGateVerdict(0.265, 136), "low");
  assert.equal(B.pairGateVerdict(0.9, 19), "unmeasured");  // n < 20
  assert.equal(B.pairGateVerdict(null, 0), "unmeasured");
  assert.equal(B.pairGateVerdict(undefined, 500), "unmeasured");
});

test("buildUSDIndex: weighted basket, forward-fill, insufficient-data null", () => {
  const mk = (n, f) => ({ dates: Array.from({ length: n }, (_, i) => new Date(Date.parse("2026-01-01T00:00:00Z") + i * 864e5).toISOString().slice(0, 10)), closes: Array.from({ length: n }, (_, i) => f(i)) });
  // flat basket → flat index
  const flat = { "EUR/USD": mk(100, () => 1.1), "USD/JPY": mk(100, () => 150), "GBP/USD": mk(100, () => 1.27), "USD/CAD": mk(100, () => 1.36), "AUD/USD": mk(100, () => 0.65), "USD/CHF": mk(100, () => 0.88) };
  const idx = B.buildUSDIndex(flat);
  assert.ok(Array.isArray(idx) && idx.length === 100);
  assert.ok(Math.abs(idx[0] - idx[99]) < 1e-9, "flat basket should give a flat index");
  // USD/JPY doubles → index rises (yen weakens, dollar strengthens)
  const rising = Object.assign({}, flat, { "USD/JPY": mk(100, i => 150 + i) });
  const idx2 = B.buildUSDIndex(rising);
  assert.ok(idx2[99] > idx2[0], "stronger USD vs JPY should raise the index");
  // gaps in one member are forward-filled, not dropped
  const gappy = Object.assign({}, flat, { "EUR/USD": (() => { const s = mk(100, () => 1.1); delete s.dates[10]; s.dates = s.dates.filter(Boolean); s.closes = s.closes.filter((_, i) => i !== 10); return s; })() });
  const idx3 = B.buildUSDIndex(gappy);
  assert.ok(Array.isArray(idx3) && idx3.length >= 99, "forward-fill should keep aligned dates, got " + (idx3 && idx3.length));
  // too few basket members → null
  assert.equal(B.buildUSDIndex({ "EUR/USD": mk(100, () => 1.1) }), null);
  assert.equal(B.buildUSDIndex(null), null);
});

test("tuneOHLC: walk-forward grid on synthetic trending bars", () => {
  // 400 bars of a steady intraday uptrend with noise → configs should resolve trades
  const bars = Array.from({ length: 400 }, (_, i) => {
    const c = 1.05 + i * 0.0004 + Math.sin(i / 7) * 0.0008;
    return { t: i, o: c - 0.0004, h: c + 0.0009, l: c - 0.0009, c };
  });
  const t = B.tuneOHLC(bars, { interval: "1h" });
  assert.ok(t, "tuner should run");
  assert.equal(t.rows.length, 16); // 4 thresholds × 4 windows × default targetR
  assert.ok(t.defaultRow && t.defaultRow.isDefault);
  assert.ok(t.bestOOS, "best OOS config should exist");
  t.rows.forEach(r => {
    assert.ok(r.inS && r.outS && typeof r.outS.n === "number");
    assert.ok(r.outS.n > 0, "out-of-sample should have trades on a trending series");
  });
  const v = B.tuneVerdict(t);
  assert.ok(["no-edge", "tuned", "keep-default", "insufficient"].includes(v.verdict), v.label);
});

test("tuneVerdict: no-edge when every config lands below breakeven OOS", () => {
  const t = {
    rows: [
      { th: 18, window: 60, targetR: 5, isDefault: true, inS: { n: 50, expectancy: -0.6 }, outS: { n: 20, expectancy: -0.7 } },
      { th: 30, window: 40, targetR: 5, isDefault: false, inS: { n: 45, expectancy: -0.55 }, outS: { n: 18, expectancy: -0.3 } }
    ],
    defaultRow: null, bestOOS: null
  };
  t.defaultRow = t.rows[0]; t.bestOOS = t.rows[1];
  const v = B.tuneVerdict(t);
  assert.equal(v.verdict, "no-edge");
  assert.ok(v.label.includes("NO measured edge"));
});

test("tuneVerdict: tuned when a config beats default OOS by >=0.10R and is positive", () => {
  const t = {
    rows: [
      { th: 18, window: 60, targetR: 5, isDefault: true, inS: { n: 50, expectancy: 0.02 }, outS: { n: 20, expectancy: 0.01 } },
      { th: 25, window: 80, targetR: 5, isDefault: false, inS: { n: 48, expectancy: 0.2 }, outS: { n: 18, expectancy: 0.25 } }
    ],
    defaultRow: null, bestOOS: null
  };
  t.defaultRow = t.rows[0]; t.bestOOS = t.rows[1];
  const v = B.tuneVerdict(t);
  assert.equal(v.verdict, "tuned");
  assert.ok(v.label.includes("\u00b125"));
});

test("tuneVerdict: insufficient data shapes", () => {
  assert.equal(B.tuneVerdict(null).verdict, "insufficient");
  assert.equal(B.tuneVerdict({ rows: [] }).verdict, "insufficient");
  const t = { rows: [{ th: 18, window: 60, targetR: 5, isDefault: true, inS: { n: 3, expectancy: null }, outS: { n: 4, expectancy: null } }], defaultRow: null, bestOOS: null };
  assert.equal(B.tuneVerdict(t).verdict, "insufficient"); // <10 OOS trades
});

/* ---- Mean-reversion intraday strategy (collectMRSignals) ---- */
import { createRequire } from "module";
const req = createRequire(import.meta.url);

test("collectMRSignals: fires on sine-wave extremes, session filter respects UTC hours", () => {
  const B2 = req("../js/backtest.js");
  const bars = [], closes = [];
  for (let i = 0; i < 400; i++) {
    // mostly flat with a sharp stretch every 60 bars (classic reversion setup)
    const spike = i % 60 === 30 ? -0.004 : 0;
    const c = 1.08 + 0.0001 * Math.sin(i) + spike;
    closes.push(c);
    bars.push({ t: Date.UTC(2026, 10, 3) + i * 3600e3, o: c, h: c, l: c, c });
  }
  const sigs = B2.collectMRSignals(closes, bars, { session: true, vetoDrift: false });
  assert.ok(sigs.length > 0, "signals should fire on a sine wave");
  for (const s of sigs) {
    const h = new Date(bars[s.idx].t).getUTCHours();
    assert.ok(h >= 7 && h < 20, "signal hour " + h + " outside London/NY session");
    assert.ok(["BUY", "SELL"].includes(s.action));
    assert.ok(s.stopDist > 0);
  }
  // without the session filter, more (or equal) signals should fire
  const all = B2.collectMRSignals(closes, bars, { session: false, vetoDrift: false });
  assert.ok(all.length >= sigs.length);
});

test("collectMRSignals: drift veto suppresses fades against a strong multi-day trend", () => {
  const B2 = req("../js/backtest.js");
  const bars = [], closes = [];
  // strong steady downtrend with a small sine wiggle -> extremes exist but veto must suppress them
  for (let i = 0; i < 400; i++) {
    const c = 1.20 - i * 0.00008 + 0.0006 * Math.sin(2 * Math.PI * i / 48);
    closes.push(c);
    bars.push({ t: Date.UTC(2026, 10, 3) + i * 3600e3, o: c, h: c, l: c, c });
  }
  const noVeto = B2.collectMRSignals(closes, bars, { session: false, vetoDrift: false });
  const veto = B2.collectMRSignals(closes, bars, { session: false, vetoDrift: true });
  assert.ok(noVeto.length > 0, "baseline should produce signals");
  const longs = veto.filter(s => s.action === "BUY").length;
  // in a persistent downtrend every surviving signal that is long faded the drift -> suppressed
  const noVetoLongs = noVeto.filter(s => s.action === "BUY").length;
  assert.ok(veto.length < noVeto.length || longs === 0, "veto should suppress knife-catching");
  assert.ok(longs <= noVetoLongs);
  // falling-knife check: long signals in a downtrend must be zero
  assert.equal(longs, 0);
});

test("collectMRSignals: mismatched inputs return empty without crashing", () => {
  const B2 = req("../js/backtest.js");
  assert.deepEqual(B2.collectMRSignals(null, null), []);
  assert.deepEqual(B2.collectMRSignals([1, 2, 3], []), []);
});

test("backtest: DEEP_DAYS reaches back to 1999-era history", () => {
  const B2 = req("../js/backtest.js");
  assert.equal(B2.DEEP_DAYS, 9900);
  // start date implied by DEEP_DAYS must land before 2000-01-01
  const start = new Date(Date.now() - (B2.DEEP_DAYS + 14) * 864e5);
  assert.ok(start.getUTCFullYear() < 2000, `deep start should precede 2000, got ${start.toISOString()}`);
});

test("backtest: calibrationFromTrades keeps band structure on a large (deep-history-scale) trade set", () => {
  const B2 = req("../js/backtest.js");
  const bands = ["50\u201359%", "60\u201369%", "70%+"];
  const trades = [];
  const sizes = { "50\u201359%": 400, "60\u201369%": 1200, "70%+": 3500 };
  bands.forEach((band, bi) => {
    for (let i = 0; i < sizes[band]; i++) trades.push({ band, dirOk: (i + bi) % 2 === 0 });
  });
  const cal = B2.calibrationFromTrades(trades);
  assert.equal(cal.total, 5100);
  assert.equal(cal.bands.length, 3);
  assert.deepEqual(cal.bands.map(b => b.band), bands);
  cal.bands.forEach(b => {
    assert.equal(b.n, sizes[b.band]);
    assert.equal(b.dirHits, Math.floor(sizes[b.band] / 2));
    assert.ok(Math.abs(b.dirRate - 0.5) < 1e-9);
  });
  assert.equal(cal.dirHits, cal.bands.reduce((a, b) => a + b.dirHits, 0));
  assert.ok(Math.abs(cal.overall - 0.5) < 1e-9);
});

test("backtest regimeOf: trending / ranging / mixed classification from the slow trend", () => {
  const B2 = req("../js/backtest.js");
  const up = Array.from({ length: 200 }, (_, i) => 1.0 + i * 0.004);   // strong trend
  const flat = Array.from({ length: 200 }, (_, i) => 1.10 + 0.0008 * Math.sin(i / 3)); // range
  const rUp = B2.regimeOf(up, 199, 0.001);
  const rFlat = B2.regimeOf(flat, 199, 0.001);
  assert.equal(rUp.trend, "trending");
  assert.equal(rFlat.trend, "ranging");
  assert.equal(typeof rUp.vol, "number");
  assert.equal(B2.regimeOf(up, 50, 0.001), null, "i < 119 -> null");
  assert.equal(B2.regimeOf(null, 199, 0.001), null);
});

test("backtest regimeStats: trades split by regime with rates, deep-scale parity check", () => {
  const B2 = req("../js/backtest.js");
  const closes = Array.from({ length: 300 }, (_, i) => 1.0 + i * 0.002 + 0.01 * Math.sin(i / 5));
  const trades = [
    { idx: 200, dirOk: true }, { idx: 210, dirOk: false }, { idx: 220, dirOk: true },
    { idx: 230, dirOk: false }, { idx: 240, dirOk: true }
  ];
  const rs = B2.regimeStats(trades, closes);
  assert.ok(rs.threshold > 0, "vol threshold computed");
  const totalN = Object.values(rs.buckets).filter(b => ["trending", "mixed", "ranging"].includes(b.key || "")).length;
  // trend buckets + vol buckets + combo buckets all present; rates in [0,1]
  for (const k of Object.keys(rs.buckets)) {
    const b = rs.buckets[k];
    assert.ok(b.n > 0 && b.rate >= 0 && b.rate <= 1, k + " -> " + b.rate);
  }
  assert.ok(rs.buckets.trending || rs.buckets.mixed || rs.buckets.ranging, "trend bucket exists");
  // regimeOf directly with the same threshold must classify every trade index
  trades.forEach(t => assert.ok(B2.regimeOf(closes, t.idx, rs.threshold) !== null));
  // consistent with the measured deep-scale finding: helper exists and is deterministic
  const rs2 = B2.regimeStats(trades, closes);
  assert.deepEqual(rs.buckets, rs2.buckets);
});
