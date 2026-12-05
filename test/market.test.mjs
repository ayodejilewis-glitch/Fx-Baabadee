import { test } from "node:test";
import assert from "node:assert/strict";
import F from "../js/feeds.js";

test("fxMarketOpen: Friday before 5pm ET is open", () => {
  const fri = new Date("2026-12-04T15:00:00Z"); // 10:00 ET
  assert.equal(fri.getUTCDay(), 5);
  assert.equal(F.fxMarketOpen(fri), true);
});

test("fxMarketOpen: Friday after 5pm ET is closed", () => {
  assert.equal(F.fxMarketOpen(new Date("2026-12-04T22:01:00Z")), false);
});

test("fxMarketOpen: Saturday is closed all day", () => {
  assert.equal(F.fxMarketOpen(new Date("2026-12-05T12:00:00Z")), false);
  assert.equal(F.fxMarketOpen(new Date("2026-12-05T23:00:00Z")), false);
});

test("fxMarketOpen: Sunday before 5pm ET closed, after open", () => {
  assert.equal(F.fxMarketOpen(new Date("2026-12-06T15:00:00Z")), false);
  assert.equal(F.fxMarketOpen(new Date("2026-12-06T23:00:00Z")), true);
});

test("fxMarketOpen: Monday is open", () => {
  assert.equal(F.fxMarketOpen(new Date("2026-12-07T15:00:00Z")), true);
});

test("fxReopenLabel returns a Sunday target when closed", () => {
  const label = F.fxReopenLabel(new Date("2026-12-05T18:00:00Z"));
  assert.match(label, /Sunday|today/);
});

test("crypto instruments are exposed for 24/7 display", () => {
  assert.ok(Array.isArray(F.CRYPTO) && F.CRYPTO.length >= 2);
  assert.equal(typeof F.refreshCrypto, "function");
  assert.equal(typeof F.getCrypto, "function");
});
