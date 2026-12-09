import { test } from "node:test";
import assert from "node:assert/strict";
import F from "../js/feeds.js";   // load feeds first: chat/tools read FXLensFeeds at import time
import A from "../js/analyzer.js";
import T from "../js/tools.js";
import J from "../js/journal.js";
import C from "../js/chat.js";

/* ---------------- indicator math ---------------- */

test("linregSlope: rising series has positive slope", () => {
  const s = Array.from({ length: 50 }, (_, i) => 0.5 + i * 0.004);
  assert.ok(A.linregSlope(s) > 0.003);
});

test("linregSlope: falling series has negative slope", () => {
  const s = Array.from({ length: 50 }, (_, i) => 0.8 - i * 0.004);
  assert.ok(A.linregSlope(s) < -0.003);
});

test("rsi: monotonic rise is overbought, fall is oversold", () => {
  const up = Array.from({ length: 60 }, (_, i) => 0.5 + i * 0.01);
  const down = Array.from({ length: 60 }, (_, i) => 1.5 - i * 0.01);
  assert.ok(A.rsi(up) > 75, `rsi up=${A.rsi(up)}`);
  assert.ok(A.rsi(down) < 25, `rsi down=${A.rsi(down)}`);
});

test("ema/sma basic sanity", () => {
  const s = [1, 2, 3, 4, 5];
  assert.equal(A.sma(s, 5)[4], 3);
  const e = A.ema(s, 3);
  assert.ok(e[4] > 3 && e[4] < 5);
});

test("marketStructure detects uptrend and downtrend", () => {
  const up = Array.from({ length: 60 }, (_, i) => 0.5 + i * 0.006);
  const down = Array.from({ length: 60 }, (_, i) => 1.4 - i * 0.006);
  assert.equal(A.marketStructure(up).code, "uptrend");
  assert.equal(A.marketStructure(down).code, "downtrend");
});

test("downsample preserves shape and length", () => {
  const s = Array.from({ length: 400 }, (_, i) => Math.sin(i / 20));
  const d = A.downsample(s, 160);
  assert.equal(d.length, 160);
  assert.ok(Math.abs(d[159] - s[399]) < 0.2);
});

test("fillGaps interpolates missing columns", () => {
  const raw = new Array(20).fill(null);
  raw[0] = 0.2; raw[10] = 0.4; raw[19] = 0.6;
  const f = A.fillGaps(raw, 0, 20);
  assert.equal(f.length, 20);
  assert.ok(Math.abs(f[5] - 0.3) < 0.01);      // midpoint of 0.2..0.4
  assert.ok(Math.abs(f[15] - 0.5111) < 0.01);  // 0.4 + 0.2 * (5/9)
  assert.equal(f[19], 0.6);
});

/* ---------------- signal pipeline ---------------- */

function synthSeries(dir) {
  // deterministic uptrend / downtrend / flat series with noise-free shape
  if (dir === "up") return Array.from({ length: 160 }, (_, i) => 0.3 + (i / 159) * 0.5);
  if (dir === "down") return Array.from({ length: 160 }, (_, i) => 0.8 - (i / 159) * 0.5);
  return Array.from({ length: 160 }, (_, i) => 0.5 + (i % 2) * 0.0004);
}

for (const dir of ["up", "down", "flat"]) {
  test(`scoreSignal+decideSignal on ${dir} series`, () => {
    const ind = A.computeIndicators(synthSeries(dir));
    const { total } = A.scoreSignal(ind);
    const { action } = A.decideSignal(total);
    if (dir === "up") assert.equal(action, "BUY", `score=${total}`);
    if (dir === "down") assert.equal(action, "SELL", `score=${total}`);
    if (dir === "flat") assert.equal(action, "HOLD", `score=${total}`);
  });
}

test("raw chart-clarity confidence reacts to quality/volatility; calibrated output states measured odds", () => {
  const hi = A.rawConfidence(60, 0.95, 0.004, "1D", "BUY");
  const lo = A.rawConfidence(60, 0.4, 0.03, "1D", "BUY");
  assert.ok(hi > lo, `hi=${hi} lo=${lo}`);
  assert.ok(hi <= 94 && lo >= 50);
  // Calibrated display: clarity inputs no longer inflate the directional claim
  const hiC = A.computeConfidence(60, 0.95, 0.004, "1D", "BUY");
  const loC = A.computeConfidence(60, 0.4, 0.03, "1D", "BUY");
  assert.ok(hiC >= 48 && hiC <= 53, `calibrated hi=${hiC}`);
  assert.ok(loC >= 48 && loC <= 53, `calibrated lo=${loC}`);
});

test("calibration map: monotone, anchored to the measured deep-history rates", () => {
  assert.equal(A.calibrateConfidence(60), 49.1);
  assert.equal(A.calibrateConfidence(75), 49.1);
  assert.equal(A.calibrateConfidence(85), 49.1);
  assert.equal(A.calibrateConfidence(94), 52.4);
  let prev = -1;
  for (let c = 50; c <= 94; c++) {
    const v = A.calibrateConfidence(c);
    assert.ok(v >= prev - 1e-9, `not monotone at ${c}`);
    assert.ok(v >= 49.1 && v <= 52.4, `out of measured support at ${c}: ${v}`);
    prev = v;
  }
  assert.ok(Array.isArray(A.CONF_CALIBRATION.anchors) && A.CONF_CALIBRATION.n === 46282);
});

test("buildTradePlan anchors real prices to live rate when chart range absent", () => {
  const ind = A.computeIndicators(synthSeries("up"));
  const buy = A.buildTradePlan("BUY", ind, { currentPrice: 1.0856, timeframe: "1h" });
  assert.ok(buy.anchored && !buy.canMap);
  assert.equal(buy.entry, 1.0856);
  assert.ok(buy.stop < buy.entry && buy.tp1 > buy.entry && buy.tp2 > buy.tp1);
  assert.ok(buy.rr >= 1.5 && buy.rr <= 3.2, `rr=${buy.rr}`);
  const riskPct = Math.abs(buy.entry - buy.stop) / buy.entry;
  assert.ok(riskPct >= 0.0005 && riskPct <= 0.03, `riskPct=${riskPct}`);
  const tp1d = Math.abs(buy.tp1 - buy.entry), tp2d = Math.abs(buy.tp2 - buy.entry);
  assert.ok(tp2d >= tp1d * 1.5 && tp2d <= tp1d * 2.05, `tp2d/tp1d=${tp2d / tp1d}`);
  const sell = A.buildTradePlan("SELL", ind, { currentPrice: 149.62, timeframe: "4hrs" });
  assert.ok(sell.anchored);
  assert.ok(sell.stop > sell.entry && sell.tp1 < sell.entry && sell.tp2 < sell.tp1);
  const hold = A.buildTradePlan("HOLD", ind, { currentPrice: 1.0856 });
  assert.ok(hold.anchored === false || hold.entry != null);
});

test("HOLD plan with anchor exposes entry reference; narrative honors assumed pair", () => {
  const ind = A.computeIndicators(synthSeries("up"));
  const hold = A.buildTradePlan("HOLD", ind, { currentPrice: 1.0856 });
  assert.equal(hold.entry, 1.0856);
  const n = A.buildNarrative("HOLD", ind, hold, { assumedPairKey: "EURUSD", timeframe: "1h" }, 42);
  assert.ok(n.includes("EURUSD"), n.slice(0, 90));
});

test("signal log supports per-item removal and clearing", () => {
  const store = {};
  const fakeLS = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  };
  const origLS = globalThis.localStorage;
  globalThis.localStorage = fakeLS;
  try {
    J.clearSignals();
    J.addSignalRecord({ ts: 111, pair: "X/Y", action: "BUY", conf: 60, score: 10 });
    J.addSignalRecord({ ts: 222, pair: "Z/W", action: "SELL", conf: 55, score: -8 });
    assert.equal(J.signalLog().length, 2);
    J.removeSignal(111);
    assert.equal(J.signalLog().length, 1);
    assert.equal(J.signalLog()[0].ts, 222);
    J.removeSignal("222");
    assert.equal(J.signalLog().length, 0);
  } finally {
    globalThis.localStorage = origLS;
  }
});

test("signal log stores a full verdict snapshot for later review", () => {
  const store = {};
  const fakeLS = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  };
  const origLS = globalThis.localStorage;
  globalThis.localStorage = fakeLS;
  try {
    J.clearSignals();
    J.addSignalRecord({
      ts: 999, pair: "USDCHF", timeframe: "1D", action: "SELL", conf: 62, score: -33,
      quality: 78, mode: "candle", rr: 1.8, structure: "downtrend",
      entry: "0.8487", stop: "0.8742", tp1: "0.8100", tp2: "0.7700",
      anchored: true, canMap: false, narrative: "TREND: bearish \u00b7 momentum lower"
    });
    const rec = J.signalLog().find(r => r.ts === 999);
    assert.ok(rec, "snapshot record stored");
    assert.equal(rec.action, "SELL");
    assert.equal(rec.entry, "0.8487");
    assert.equal(rec.stop, "0.8742");
    assert.equal(rec.rr, 1.8);
    assert.equal(rec.structure, "downtrend");
    assert.ok(rec.narrative.includes("TREND"));
    assert.equal(rec.anchored, true);
  } finally {
    globalThis.localStorage = origLS;
  }
});

test("cross-window conflict: downtrend with recent recovery yields HOLD, not a shaky SELL", () => {
  const pts = [];
  for (let i = 0; i < 70; i++) pts.push(1.0 + i * -0.0015 + Math.sin(i / 3) * 0.002);
  for (let i = 0; i < 8; i++) pts.push(pts[pts.length - 1] + 0.002 + Math.sin(i / 2) * 0.0015);
  const ind = A.computeIndicators(pts);
  const { total } = A.scoreSignal(ind);
  let { action } = A.decideSignal(total);
  const half = pts.slice(-Math.max(12, Math.round(pts.length * 0.5)));
  const halfTotal = A.scoreSignal(A.computeIndicators(half)).total;
  assert.equal(action, "SELL", `full window SELL, score=${total}`);
  assert.ok(halfTotal >= 8 && halfTotal > 0, `half window bullish, score=${halfTotal}`);
  assert.ok(Math.sign(halfTotal) !== Math.sign(total), "windows disagree");
});

test("directional verdicts state measured odds (~49-53%); HOLD keeps its clarity band", () => {
  const weakSell = A.computeConfidence(20, 0.5, 0.02, "1m", "SELL");
  assert.ok(weakSell >= 48 && weakSell <= 53, `directional conf=${weakSell}`);
  const weakBuy = A.computeConfidence(22, 0.6, 0.02, "5m", "BUY");
  assert.ok(weakBuy >= 48 && weakBuy <= 53, `directional conf=${weakBuy}`);
  const strongBuy = A.computeConfidence(60, 0.95, 0.002, "1D", "BUY");
  assert.ok(strongBuy >= 48 && strongBuy <= 53, `strong directional conf=${strongBuy}`);
  const hold = A.computeConfidence(8, 0.9, 0.004, "1D", "HOLD");
  assert.ok(hold >= 30 && hold <= 60, `hold conf=${hold}`);
});

test("RSI extremes carry no directional credit in scoring", () => {
  const overbought = A.computeIndicators(synthSeries("up"));
  const rsiPartHigh = A.scoreSignal(overbought).parts.find(p => p.key === "rsi");
  if (overbought.rsi >= 70) assert.equal(rsiPartHigh.score, 0, `rsi=${overbought.rsi} should be neutralized`);
  const oversold = { ...overbought, rsi: 24 };
  const rsiPartLow = A.scoreSignal(oversold).parts.find(p => p.key === "rsi");
  assert.equal(rsiPartLow.score, 0, "RSI 24 should be neutralized, not counted bearish");
  const mid = { ...overbought, rsi: 45 };
  const rsiPartMid = A.scoreSignal(mid).parts.find(p => p.key === "rsi");
  assert.ok(rsiPartMid.score < 0, "RSI 45 should still read bearish");
});

test("buildTradePlan maps levels with range metadata", () => {
  const ind = A.computeIndicators(synthSeries("up"));
  const plan = A.buildTradePlan("BUY", ind, { rangeHigh: 1.1, rangeLow: 1.0, currentPrice: 1.08, priceDecimals: 4 });
  assert.ok(plan.canMap);
  assert.ok(plan.entry > 1.0 && plan.entry < 1.1);
  assert.ok(plan.stop < plan.entry, `stop=${plan.stop} entry=${plan.entry}`);
  assert.ok(plan.tp1 > plan.entry);
  assert.ok(plan.rr > 0);
  assert.ok(plan.support <= plan.entry && plan.resistance >= plan.entry);
});

test("buildNarrative returns non-empty multi-section text", () => {
  const ind = A.computeIndicators(synthSeries("down"));
  const plan = A.buildTradePlan("SELL", ind, { rangeHigh: 1.1, rangeLow: 1.0 });
  const txt = A.buildNarrative("SELL", ind, plan, { pair: "EURUSD", timeframe: "H1" }, 72);
  assert.ok(txt.includes("TREND") && txt.includes("MOMENTUM") && txt.includes("STRUCTURE") && txt.includes("CONFIDENCE"));
  assert.ok(txt.includes("EURUSD") && txt.includes("H1"));
});

/* ---------------- tools ---------------- */

test("positionSize computes sane lot size", () => {
  const r = T.positionSize(10000, 1, 1.085, 1.08, "EUR/USD");
  assert.ok(!r.error);
  assert.equal(r.riskAmount, 100);
  assert.equal(r.stopPips, 50);
  // pip value per lot ~ $10 for EURUSD → lots ≈ 100 / (50*10) = 0.2
  assert.ok(Math.abs(r.lots - 0.2) < 0.05, `lots=${r.lots}`);
});

test("positionSize rejects bad input", () => {
  assert.ok(T.positionSize(10000, 1, 1.085, 1.085, "EUR/USD").error);
});

test("profitLoss long winner", () => {
  const r = T.profitLoss("EUR/USD", "BUY", 1.08, 1.09, 1);
  assert.ok(r.win);
  assert.ok(Math.abs(r.pnl - 1000) < 5, `pnl=${r.pnl}`);
  assert.ok(Math.abs(r.pips - 100) < 0.5);
});

test("profitLoss short loser", () => {
  const r = T.profitLoss("EUR/USD", "SELL", 1.08, 1.09, 0.1);
  assert.ok(!r.win);
  assert.ok(r.pnl < 0);
});

test("riskReward verdicts", () => {
  assert.equal(T.riskReward(1.08, 1.075, 1.09).rr, 2);
  assert.ok(T.riskReward(1.08, 1.079, 1.0805).rr < 1);
  assert.ok(T.riskReward(1.08, 1.079, 1.0805).verdict.cls === "bad");
  assert.ok(T.riskReward(1.08, 1.08, 1.09).error);
});

test("sessionStatus returns four sessions with progress", () => {
  const ss = T.sessionStatus();
  assert.equal(ss.length, 4);
  for (const s of ss) assert.ok(s.progress >= 0 && s.progress <= 1);
});

/* ---------------- journal ---------------- */

test("journal add/stats/remove round-trip (memory stub)", () => {
  const store = {};
  const fakeLS = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  };
  const origLS = globalThis.localStorage;
  globalThis.localStorage = fakeLS;
  try {
    J.addTrade({ pair: "EUR/USD", dir: "BUY", entry: 1.08, exit: 1.09, lots: 1, pnl: 100 });
    J.addTrade({ pair: "GBP/USD", dir: "SELL", entry: 1.27, exit: 1.28, lots: 1, pnl: -80 });
    J.addTrade({ pair: "USD/JPY", dir: "BUY", entry: 149, lots: 0.5, pnl: null });
    const s = J.stats();
    assert.equal(s.total, 3);
    assert.equal(s.closed, 2);
    assert.equal(s.wins, 1);
    assert.equal(s.winRate, 50);
    assert.ok(Math.abs(s.pl - 20) < 0.001);
    const usageBefore = J.signalUsage();
    J.consumeSignal();
    const usageAfter = J.signalUsage();
    assert.equal(usageAfter.count, usageBefore.count + 1);
    J.removeTrade(1);
    // removeTrade filtered by id — our ids are Date.now(), only remove matching
  } finally {
    globalThis.localStorage = origLS;
  }
});

/* ---------------- chat ---------------- */

test("chat: analyze intent returns BUY/SELL verdict for a pair", () => {
  const r = C.reply("analyze EURUSD");
  assert.ok(/BUY|SELL|HOLD/.test(r), r);
  assert.ok(r.includes("EUR/USD"));
});

test("chat: convert intent", () => {
  const r = C.reply("convert 500 usd to eur");
  assert.ok(r.includes("USD") && r.includes("EUR"), r);
});

test("chat: risk reward intent with numbers", () => {
  const r = C.reply("risk reward entry 1.0850 stop 1.0800 target 1.0950");
  assert.ok(r.includes("Risk : Reward"), r);
});

test("chat: sessions intent", () => {
  const r = C.reply("market sessions");
  assert.ok(r.includes("London") || r.includes("weekend"), r);
});

test("chat: fallback gives guidance", () => {
  const r = C.reply("what is the weather");
  assert.ok(r.toLowerCase().includes("analyze"), r);
});

test("chat: position size with full numbers", () => {
  const r = C.reply("position size 10000 balance risk 1% entry 1.0850 stop 1.0800 EURUSD");
  assert.ok(r.includes("lots"), r);
});

/* ---------------- feeds ---------------- */

test("feeds: crossRate math", () => {
  const rates = { USD: 1, EUR: 0.9, JPY: 150, GBP: 0.8 };
  // crossRate is internal; test via convert fallback path using getLatest-free math
  // indirect: pipValue with no live data still returns structure
  const v = F.pipValue("EUR/USD", 1);
  assert.ok(v.valueInQuote > 0);
  assert.equal(v.quote, "USD");
});

test("feeds: pipSize maps JPY pairs to 2 decimals", () => {
  assert.equal(F.pipSize("USD/JPY"), 2);
  assert.equal(F.pipSize("EUR/USD"), 4);
});

test("feeds: MAJORS list well-formed", () => {
  for (const m of F.MAJORS) {
    assert.equal(m.pair.length, 7);
    assert.ok(m.from && m.to && m.pip);
  }
});
