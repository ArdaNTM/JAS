import test from "node:test";
import assert from "node:assert/strict";
import { astralCanHoverHint, astralHoverRegionContains } from "../src/components/astralCrestHoverRegion.ts";

const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
const at = (region, x, y) => astralHoverRegionContains({ x, y }, region);
const crest = rect(225, 109, 343, 227);

test("mouse can cross the gap at any speed but corners outside the facing trapezoid dismiss", () => {
  const hint = rect(146, 70, 422, 99);
  const scope = { trigger: crest, hint };
  assert.equal(astralCanHoverHint(crest, hint), true);
  for (const [x, y] of [[225, 109], [284, 104], [147, 99], [420, 72], [284, 70]]) {
    assert.equal(at(scope, x, y), true);
  }
  for (const [x, y] of [[146, 104], [415, 105], [280, 69], [146, 109], [344, 110]]) {
    assert.equal(at(scope, x, y), false);
  }
});

test("a hint below a stacked status can be reached diagonally when the viewport clamps it sideways", () => {
  const hint = rect(126, 276, 246, 307);
  const scope = { trigger: crest, hint };
  assert.equal(astralCanHoverHint(crest, hint), true);
  assert.equal(at(scope, 284, 227), true);
  assert.equal(at(scope, 235, 251.5), true);
  assert.equal(at(scope, 175, 272), true);
  assert.equal(at(scope, 174, 280), true);
  assert.equal(at(scope, 129, 235), false);
  assert.equal(at(scope, 340, 272), false);
});

test("a compact label with vertical overlap is not hoverable and does not expand the active zone", () => {
  const hint = rect(181, 113, 351, 150);
  assert.equal(astralCanHoverHint(crest, hint), false);
  assert.equal(at({ trigger: crest, hint }, 260, 145), true, "the button still owns its own area");
  assert.equal(at({ trigger: crest, hint }, 205, 132), false);
  assert.equal(at({ trigger: crest, hint: null }, 205, 132), false);
  assert.equal(at({ trigger: crest, hint: null }, 260, 145), true);
});

test("touching boundaries are safe without a gap; non-finite pointer samples never latch the hint", () => {
  const hint = rect(210, 70, 345, 109);
  const scope = { trigger: crest, hint };
  assert.equal(astralCanHoverHint(crest, hint), true);
  assert.equal(at(scope, 211, 109), true);
  assert.equal(at(scope, 211, 109.01), false);
  assert.equal(at(scope, Number.NaN, 103), false);
  assert.equal(at(scope, 290, Number.POSITIVE_INFINITY), false);
});
