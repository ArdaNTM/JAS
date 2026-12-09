import test from "node:test";
import assert from "node:assert/strict";
import { positionAstralUtility } from "../src/components/astralUtilityPlacement.ts";

const bounds = (left, top, right, bottom) => ({ left, top, right, bottom });

test("normal anchors stay below or beside the emblem instead of masking it", () => {
  const box = positionAstralUtility({
    viewport: bounds(0,0,1280,800), trigger: bounds(1085,32,1248,76), crest: bounds(560,325,704,490),
  });
  assert.deepEqual(box, { left:978, width:270, top:82, height:710, placement:"below" });
  const narrow = positionAstralUtility({
    viewport: bounds(0,0,390,760), trigger: bounds(208,15,374,60), crest: bounds(139,345,251,490),
  });
  assert.equal(narrow.placement, "below");
  assert.equal(narrow.top + narrow.height, 340);
});

test("magnification selects an above lane or bounded overlay when one action will not fit below", () => {
  const above = positionAstralUtility({ viewport:bounds(240,15,344,130), trigger:bounds(200,88,364,124) });
  assert.equal(above.placement, "above");
  assert.ok(above.top + above.height < 88);
  const overlay = positionAstralUtility({ viewport:bounds(237,15,341,100), trigger:bounds(211,15,375,57) });
  assert.deepEqual(overlay, { left:245, width:88, top:23, height:69, placement:"overlay" });
});

test("an overlapping live privacy control is excluded even when compact, unaffected if horizontally disjoint", () => {
  const viewport = bounds(200,10,360,170);
  const trigger = bounds(200,119,365,163);
  const privacy = bounds(209,18,355,71);
  const overlay = positionAstralUtility({viewport,trigger,privacy});
  assert.equal(overlay.placement,"overlay");
  assert.ok(overlay.top > privacy.bottom);
  assert.ok(overlay.top + overlay.height <= viewport.bottom - 8);
  const disjoint = positionAstralUtility({viewport,trigger,privacy:bounds(0,18,190,150)});
  assert.equal(disjoint.placement,"above");
  assert.ok(disjoint.height > overlay.height);
  const occupied = positionAstralUtility({viewport,trigger,privacy:viewport});
  assert.equal(occupied.height,0,"no lane may occlude a real privacy stop");
});
