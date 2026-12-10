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

test("aivision ensembleStatus: agree / dissent / partial / none", () => {
  assert.deepEqual(AV.ensembleStatus("BUY", { action: "BUY", confidence: 70 }), { status: "agree", label: "AGREE" });
  assert.deepEqual(AV.ensembleStatus("SELL", { action: "BUY", confidence: 70 }), { status: "dissent", label: "DISSENT" });
  assert.deepEqual(AV.ensembleStatus("BUY", { action: "HOLD", confidence: 40 }), { status: "partial", label: "PARTIAL DISAGREE" });
  assert.deepEqual(AV.ensembleStatus("HOLD", { action: "SELL", confidence: 60 }), { status: "partial", label: "PARTIAL DISAGREE" });
  assert.deepEqual(AV.ensembleStatus("BUY", null), { status: "none", label: "no AI read" });
  assert.deepEqual(AV.ensembleStatus("BUY", {}), { status: "none", label: "no AI read" });
});

test("aivision ensemble toggle: defaults on, round-trips, persists independently of key", () => {
  globalThis.window = globalThis;
  const saved = globalThis.localStorage;
  globalThis.localStorage = { _s: {}, getItem(k) { return this._s[k] || null; }, setItem(k, v) { this._s[k] = v; } };
  try {
    assert.equal(AV.getEnsemble(), true, "default on");
    AV.setEnsemble(false);
    assert.equal(AV.getEnsemble(), false);
    AV.setKey("k"); AV.setEnsemble(true);
    assert.equal(AV.hasKey(), true);
    assert.equal(AV.getEnsemble(), true);
  } finally {
    globalThis.localStorage = saved;
  }
});

test("aivision: default Mistral model is a live id (pixtral-12b-2409 was retired 2025-12-31)", () => {
  assert.equal(AV.PROVIDERS.mistral.defaultModel, "ministral-14b-latest");
  assert.notEqual(AV.PROVIDERS.mistral.defaultModel, "pixtral-12b-2409");
  // transparent migration: a user with the retired id saved resolves to the replacement
  assert.equal(AV.RETIRED["pixtral-12b-2409"], "ministral-14b-latest");
  assert.equal(AV.resolveModel(), "ministral-14b-latest");
});

test("aivision: Gemini provider exists as the free-tier path (Mistral free API tier removed 2026)", () => {
  assert.equal(AV.PROVIDERS.gemini.url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
  assert.equal(AV.PROVIDERS.gemini.defaultModel, "gemini-3.5-flash-lite");
  // same OpenAI-compatible image part shape as the OpenAI provider
  assert.deepEqual(AV.PROVIDERS.gemini.image("data:image/png;base64,AAA"), { type: "image_url", image_url: { url: "data:image/png;base64,AAA" } });
});

test("aivision: testConnection refuses gracefully without a key", async () => {
  const res = await AV.testConnection();
  assert.equal(res.ok, false);
  assert.equal(res.layer, "key");
});

test("aivision: retired Gemini 2.5 Flash id migrates to 3.8 Flash (shut down for new projects 2026-12-01)", () => {
  assert.equal(AV.RETIRED["gemini-2.5-flash"], "gemini-3.8-flash");
});

test("aivision: Gemini thinking is throttled to low (3.8 Flash defaults to HIGH and can blow timeouts)", () => {
  assert.equal(AV.PROVIDERS.gemini.extra.reasoning_effort, "low");
  assert.equal(AV.PROVIDERS.mistral.extra, undefined);
});

test("aivision: vision payload sanity - token headroom for thinking models + downscale helper exists", () => {
  assert.equal(AV.PROVIDERS.gemini.maxTokens, 4000);
  assert.equal(typeof AV.maybeDownscale, "function");
  // in Node (no DOM) the helper passes data through unchanged
  return AV.maybeDownscale("data:image/png;base64,AAA").then(d => assert.equal(d, "data:image/png;base64,AAA"));
});

test("aivision: default Gemini model is the fast lite id with a fallback chain (3.8-flash reads timed out in the field)", () => {
  assert.equal(AV.PROVIDERS.gemini.defaultModel, "gemini-3.5-flash-lite");
  assert.equal(AV.PROVIDERS.gemini.fastModel, "gemini-3.5-flash-lite");
  assert.equal(AV.PROVIDERS.mistral.fastModel, undefined);
});

test("parseVerdict: AI trade plan (entry/stopLoss/takeProfit) extracted, R:R-valid numbers kept", () => {
  const v = AV.parseVerdict('{"action":"BUY","confidence":64,"entry":1.0845,"stopLoss":1.0800,"takeProfit":1.0920,"support":null,"resistance":1.0960}');
  assert.equal(v.action, "BUY");
  assert.equal(v.entry, 1.0845);
  assert.equal(v.stopLoss, 1.0800);
  assert.equal(v.takeProfit, 1.0920);
});

test("parseVerdict: missing/non-numeric plan fields become null (HOLD shape)", () => {
  const v = AV.parseVerdict('{"action":"HOLD","confidence":40,"entry":null,"stopLoss":"n/a","takeProfit":null}');
  assert.equal(v.entry, null);
  assert.equal(v.stopLoss, null);
  assert.equal(v.takeProfit, null);
});

test("PROMPT asks the model for its own entry/stop/target, independent and null on HOLD", () => {
  assert.ok(/"entry".*"stopLoss".*"takeProfit"/.test(AV.PROMPT.replace(/\\"/g, '"')));
  assert.ok(/independent of any other system/i.test(AV.PROMPT));
  assert.ok(/set entry, entryType, entryReason, stopLoss and takeProfit to null/i.test(AV.PROMPT));
});

test("parseVerdict: entryType normalized (market/pullback-limit) and entryReason kept", () => {
  const v = AV.parseVerdict('{"action":"SELL","confidence":60,"entry":1.0877,"entryType":"pullback-limit","entryReason":"Sell the retest of broken support from below.","stopLoss":1.091,"takeProfit":1.082}');
  assert.equal(v.entryType, "pullback-limit");
  assert.ok(/retest of broken support/.test(v.entryReason));
  const m = AV.parseVerdict('{"action":"BUY","confidence":60,"entry":1.0850,"entryType":"Market"}');
  assert.equal(m.entryType, "market");
  const alias = AV.parseVerdict('{"action":"SELL","confidence":60,"entry":1.09,"entryType":"limit"}');
  assert.equal(alias.entryType, "pullback-limit");
  const junk = AV.parseVerdict('{"action":"SELL","confidence":60,"entry":1.09,"entryType":"soon"}');
  assert.equal(junk.entryType, null);
});

test("PROMPT asks for entryType (market vs pullback-limit) and a one-line entryReason", () => {
  assert.ok(/"entryType"\s*:\s*"market\|pullback-limit"/.test(AV.PROMPT.replace(/\\"/g, '"')));
  assert.ok(/may never fill/i.test(AV.PROMPT));
  assert.ok(/entryReason/i.test(AV.PROMPT));
});

test("entryTypeMismatch: 'market' labeled entries more than 10 pips from live are flagged", () => {
  assert.equal(AV.MARKET_TOL_PIPS, 10);
  assert.equal(AV.entryTypeMismatch("market", 5), false);
  assert.equal(AV.entryTypeMismatch("market", 10), false);   // boundary: within tolerance
  assert.equal(AV.entryTypeMismatch("market", 10.1), true);
  assert.equal(AV.entryTypeMismatch("market", 183.7), true); // the GBPUSD case from the field
  assert.equal(AV.entryTypeMismatch("market", null), false); // no live price: trust the label
  assert.equal(AV.entryTypeMismatch("pullback-limit", 183.7), false);
  assert.equal(AV.entryTypeMismatch(null, 183.7), false);
});

test("effectiveEntryType: overrides far 'market' labels, keeps near ones, infers when unlabeled", () => {
  assert.equal(AV.effectiveEntryType("market", 183.7), "pullback-limit");
  assert.equal(AV.effectiveEntryType("market", 3), "market");
  assert.equal(AV.effectiveEntryType("pullback-limit", 183.7), "pullback-limit");
  assert.equal(AV.effectiveEntryType(null, 3), "market");           // inferred from distance
  assert.equal(AV.effectiveEntryType(null, 50), "pullback-limit");  // inferred from distance
  assert.equal(AV.effectiveEntryType(null, null), null);            // nothing to go on
  assert.equal(AV.effectiveEntryType("market", null), "market");    // no distance: label stands
});
