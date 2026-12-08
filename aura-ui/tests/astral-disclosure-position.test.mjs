import test from "node:test";
import assert from "node:assert/strict";
import { positionAstralDisclosure as position } from "../src/components/astralDisclosurePosition.ts";

const geometry = {
  containerTop: 180, aboveAnchor: 306, belowAnchor: 426,
  viewportTop: 0, viewportHeight: 800, naturalHeight: 260, maxHeight: 320,
};

test("a roomy viewport keeps shortcuts below the live state label", () => {
  assert.deepEqual(position(geometry), { top: 256, maxHeight: 320 });
});

test("short landscape clamps to the visible area when neither side has room", () => {
  const result = position({ ...geometry, aboveAnchor: 214, belowAnchor: 314, viewportHeight: 320 });
  assert.equal(geometry.containerTop + result.top, 52);
  assert.equal(geometry.containerTop + result.top + 260, 312);
});

test("a tall guide uses bounded inner scroll under a translated visual viewport", () => {
  const result = position({ ...geometry, viewportTop: 100, viewportHeight: 190, naturalHeight: 700, maxHeight: 360 });
  assert.equal(geometry.containerTop + result.top, 108);
  assert.equal(result.maxHeight, 174);
});

test("the upper side avoids covering the anchor when it can hold the full disclosure", () => {
  const result = position({ ...geometry, aboveAnchor: 560, belowAnchor: 680 });
  assert.equal(geometry.containerTop + result.top + 260, 550);
});
