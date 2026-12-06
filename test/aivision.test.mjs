import { test } from "node:test";
import assert from "node:assert/strict";
import AV from "../js/aivision.js";

test("aivision: parses clean JSON verdicts", () => {
  const v = AV.parseVerdict('{"action":"SELL","confidence":72,"patterns":["double top","bearish engulfing"],"summary":"Sellers in control below resistance.","support":1.0500,"resistance":1.0820,"risks":["event risk Thursday"]}');
  assert.equal(v.action, "SELL");
  assert.equal(v.confidence, 72);
  assert.equal(v.patterns.length, 2);
  assert.equal(v.resistance, 1.082);
  assert.equal(v.risks.length, 1);
});

test("aivision: parses JSON wrapped in markdown fences or chatter", () => {
  const wrapped = 'Here is my read:\n```json\n{"action":"BUY","confidence":58,"patterns":[],"summary":"Trend up.","support":null,"resistance":null,"risks":[]}\n```';
  const v = AV.parseVerdict(wrapped);
  assert.equal(v.action, "BUY");
  assert.equal(v.support, null);
});

test("aivision: clamps confidence and rejects unknown actions", () => {
  assert.equal(AV.parseVerdict('{"action":"HOLD","confidence":999}').confidence, 100);
  assert.equal(AV.parseVerdict('{"action":"HOLD","confidence":-5}').confidence, 0);
  assert.equal(AV.parseVerdict('{"action":"hold","confidence":"65"}').action, "HOLD");
  assert.throws(() => AV.parseVerdict('{"action":"MAYBE","confidence":50}'), /unknown action/);
  assert.throws(() => AV.parseVerdict("no json here"), /did not return JSON/);
});

test("aivision: settings round-trip through localStorage", () => {
  globalThis.window = globalThis;
  const saved = globalThis.localStorage;
  globalThis.localStorage = { _s: {}, getItem(k) { return this._s[k] || null; }, setItem(k, v) { this._s[k] = v; } };
  try {
    AV.setProvider("openai");
    AV.setModel("gpt-4o-mini");
    AV.setKey("test-key-123");
    assert.equal(AV.getProvider(), "openai");
    assert.equal(AV.getModel(), "gpt-4o-mini");
    assert.equal(AV.hasKey(), true);
    AV.setKey("");
    assert.equal(AV.hasKey(), false);
    AV.setModel("");
    AV.setProvider("mistral");
    assert.equal(AV.getModel(), AV.PROVIDERS.mistral.defaultModel, "empty model falls back to provider default");
  } finally {
    globalThis.localStorage = saved;
  }
});

test("aivision: analyzeImage refuses without a key", async () => {
  globalThis.window = globalThis;
  const saved = globalThis.localStorage;
  globalThis.localStorage = { _s: {}, getItem(k) { return this._s[k] || null; }, setItem(k, v) { this._s[k] = v; } };
  try {
    await assert.rejects(() => AV.analyzeImage("data:image/png;base64,AAAA", {}), /No AI key set/);
    AV.setKey("k");
    await assert.rejects(() => AV.analyzeImage("not-a-data-url", {}), /No chart image/);
  } finally {
    globalThis.localStorage = saved;
  }
});
