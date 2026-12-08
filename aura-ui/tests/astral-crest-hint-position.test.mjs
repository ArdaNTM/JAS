import test from "node:test";
import assert from "node:assert/strict";
import { positionAstralCrestHint } from "../src/components/astralCrestHintPosition.ts";

test("the full hint prefers above the crest and falls below the status when necessary", () => {
  const box = { aboveAnchor: 160, belowAnchor: 292, height: 36, viewportTop: 0, viewportHeight: 450 };
  assert.equal(positionAstralCrestHint(box, false), 114);
  assert.equal(positionAstralCrestHint({ ...box, viewportTop: 136 }, false), 302);
  assert.equal(positionAstralCrestHint({ ...box, viewportTop: 136, viewportHeight: 130 }, false), null);
});

test("a compact hint can remain visible at high zoom without moving actual keyboard focus", () => {
  const box = { aboveAnchor: 114, belowAnchor: 234, height: 42, viewportTop: 104, viewportHeight: 136 };
  assert.equal(positionAstralCrestHint(box, true), 112);
  assert.equal(positionAstralCrestHint({ ...box, height: 123 }, true), null, "unreadable truncation never appears");
  assert.equal(positionAstralCrestHint({ ...box, viewportTop: 158, viewportHeight: 82 }, true), 166,
    "already-reserved capture stop space remains outside the hint");
});
