import test from "node:test";
import assert from "node:assert/strict";
import { positionAstralDisclosure as position, reserveAstralPrivacyClearance as reserve, positionAstralInline as inline, positionAstralPrivacySideLane as sideLane } from "../src/components/astralDisclosurePosition.ts";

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

test("the crest can reclaim a full action row beside, never over, the real microphone stop", () => {
  const visual = { left:469, right:810, top:0, bottom:72 };
  const stop = { left:635, right:802, top:8, bottom:52 };
  const position = sideLane(640, 240, visual, stop);
  assert.deepEqual(position, { left:477, top:8, width:152, height:56, distance:87 });
  assert.equal(position.left + position.width, stop.left - 6);
  assert.equal(sideLane(640, 240, { ...visual, bottom:68 }, stop), null);
  assert.equal(sideLane(640, 240, { ...visual, left:480 }, stop), null);
});

test("a panned viewport can use the lane after a left-pinned control without crossing its edge", () => {
  const visual = { left:200, right:680, top:320, bottom:444 };
  const stop = { left:208, right:370, top:328, bottom:372 };
  const position = sideLane(290, 240, visual, stop);
  assert.equal(position.left,stop.right+6);
  assert.equal(position.top,328);
  assert.equal(position.top + position.height, visual.bottom - 8);
  assert.equal(position.width,240);
});
