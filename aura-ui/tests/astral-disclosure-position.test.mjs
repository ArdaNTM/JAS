import test from "node:test";
import assert from "node:assert/strict";
import { positionAstralDisclosure as position, reserveAstralPrivacyClearance as reserve, positionAstralInline as inline } from "../src/components/astralDisclosurePosition.ts";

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


test("a docked privacy control reserves space only across the guide's horizontal span", () => {
  const privacy = { top: 8, bottom: 52, left: 424, right: 560 };
  assert.deepEqual(reserve({ left: 114, right: 454 }, 0, 320, privacy), { top: 52, height: 268 });
  assert.deepEqual(reserve({ left: 114, right: 415 }, 0, 320, privacy), { top: 0, height: 320 });
  assert.deepEqual(reserve({ left: 114, right: 454 }, 80, 320, privacy), { top: 80, height: 320 });
  assert.deepEqual(reserve({ left: 114, right: 454 }, 0, 320), { top: 0, height: 320 });
});
test("the guide stays within a visually zoomed or panned viewport", () => {
  assert.equal(inline(284, 340, 0, 379), 31);
  assert.equal(inline(284, 179, 120, 195), 128);
  assert.equal(inline(780, 340, 0, 1280), 610);
});
