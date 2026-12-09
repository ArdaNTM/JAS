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

test("short visual frames use left or right columns while the live stop retains its gutter", () => {
  const view = bounds(0,0,500,78);
  const trigger = bounds(240,35,412,77);
  const rightStop = bounds(338,7,490,55);
  const nearRight = positionAstralUtility({viewport:view,trigger,privacy:rightStop});
  assert.deepEqual(nearRight,{left:62,width:270,top:8,height:62,placement:"overlay"});
  const leftStop = bounds(95,14,252,58);
  const nearLeft = positionAstralUtility({viewport:view,trigger,privacy:leftStop});
  assert.deepEqual(nearLeft,{left:258,width:234,top:8,height:62,placement:"overlay"});
  const exposed = positionAstralUtility({viewport:view,trigger,privacy:bounds(338,-80,490,-10)});
  assert.equal(exposed.left,142,"offscreen stop cannot force a sideways placement");
});

test("native-frame geometry never places an open action over the live stop across bounded combinations", () => {
  let sideways=0, noSpace=0;
  for (const w of [90,104,181,255,320,341,480,546])
    for (const h of [26,54,70,78,87,135])
      for (const shift of [0,42,1100])
        for (const fraction of [.1,.4,.7]) {
          const left=shift, top=17+shift/2;
          const viewport=bounds(left,top,left+w,top+h);
          const privacy=bounds(left+w*fraction,top+7,left+w*fraction+166,top+51);
          const trigger=bounds(left+w*.55,top+30,left+w*.55+165,top+74);
          const box=positionAstralUtility({viewport,trigger,privacy});
          if (!box.height) {noSpace++; continue;}
          const right=box.left+box.width,bottom=box.top+box.height;
          assert.ok(box.left>=left+8&&right<=left+w-8&&box.top>=top+8&&bottom<=top+h-8,
            JSON.stringify({viewport,privacy,trigger,box}));
          assert.ok(right<=privacy.left||box.left>=privacy.right||bottom<=privacy.top||box.top>=privacy.bottom);
          if ((right<=privacy.left-6||box.left>=privacy.right+6)&&box.height>=54&&box.width>=150) sideways++;
        }
  assert.ok(sideways>30);
  assert.ok(noSpace>0);
});

test("do not leave a blank sliver when one physical action cannot fit", () => {
  const view=bounds(0,0,112,92), trigger=bounds(24,43,186,87), privacy=bounds(14,8,103,54);
  assert.equal(positionAstralUtility({viewport:view,trigger,privacy}).height,0);
  assert.equal(positionAstralUtility({viewport:bounds(4,4,125,48),trigger}).height,0);
  const reopened=positionAstralUtility({viewport:bounds(0,0,112,169),trigger,privacy});
  assert.ok(reopened.height>=54 && reopened.top>privacy.bottom);
});
