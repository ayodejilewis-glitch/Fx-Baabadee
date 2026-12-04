import { test } from "node:test";
import assert from "node:assert/strict";
import V from "../js/vision.js";

test("correlation: identical bands score ~1, random band scores low", () => {
  const a = new Float32Array(128 * 32);
  for (let i = 0; i < a.length; i++) a[i] = i % 3 === 0 ? 1 : 0;
  assert.ok(Math.abs(V.correlation(a, a) - 1) < 1e-6);
  const b = new Float32Array(128 * 32);
  for (let i = 0; i < b.length; i++) b[i] = i % 2 === 0 ? 1 : 0;
  assert.ok(Math.abs(V.correlation(a, b)) < 0.9);
});

test("findSymbolBand locates a symbol-sized word in the top-left region", () => {
  const w = 400, h = 300;
  const bin = new Uint8Array(w * h);
  for (let y = 8; y < 26; y++) for (let x = 12; x < 90; x++) bin[y * w + x] = 1;
  const box = V.findSymbolBand(bin, w, h);
  assert.ok(box, "band found");
  assert.equal(box.x0, 12);
  assert.equal(box.x1, 89);
  assert.ok(box.y0 >= 8 && box.y1 <= 26);
});

test("findSymbolBand rejects when no symbol-sized word exists", () => {
  const w = 400, h = 300;
  const bin = new Uint8Array(w * h);
  assert.equal(V.findSymbolBand(bin, w, h), null);
});

test("candidate list covers the 10 majors including USDCHF", () => {
  assert.equal(V.CANDIDATES.length, 10);
  assert.ok(V.CANDIDATES.includes("USDCHF"));
  assert.ok(V.CANDIDATES.includes("EURUSD"));
});

test("pairFromName extracts the pair from chart file names", () => {
  assert.equal(V.pairFromName("TKDo1SV4-USDCHF-Dec 4-1.png"), "USDCHF");
  assert.equal(V.pairFromName("eurusd_setup.png"), "EURUSD");
  assert.equal(V.pairFromName("GBPJPY M30 trade.png"), "GBPJPY");
  assert.equal(V.pairFromName("screenshot 2026-12-04.png"), null);
  assert.equal(V.pairFromName(""), null);
});

test("findWordBands finds multiple words in the top region", () => {
  const w = 400, h = 300;
  const bin = new Uint8Array(w * h);
  for (let y = 8; y < 24; y++) for (let x = 12; x < 90; x++) bin[y * w + x] = 1;
  for (let y = 8; y < 24; y++) for (let x = 120; x < 190; x++) bin[y * w + x] = 1;
  const words = V.findWordBands(bin, w, h);
  assert.equal(words.length, 2);
  assert.equal(words[0].x0, 12);
  assert.equal(words[1].x0, 120);
});
