import assert from "node:assert/strict";
import test from "node:test";
import { astralCanvasMetrics, createAstralScaleMonitor } from "../src/components/astralCanvasSurface.ts";
import { createAstralAppearanceSession } from "../src/components/astralAppearance.ts";
import { horizonDial,horizonSweep } from "../src/components/astralCrestDesign.ts";

test("fractional CSS sizes and scale round the backing pixels and use an exact transform",()=>{
  assert.deepEqual(astralCanvasMetrics(52,1.25),{width:52,pixels:65,scale:1.25});
  assert.deepEqual(astralCanvasMetrics(57.5,2.4),{width:57.5,pixels:115,scale:2});
  assert.deepEqual(astralCanvasMetrics(84,NaN),{width:84,pixels:84,scale:1});
  assert.equal(astralCanvasMetrics(0,2),null);
  assert.equal(astralCanvasMetrics(-2,1),null);
});

test("one visible-document fallback timer covers fixed viewport density changes without stale listeners",()=>{
  let scale=1,visible=true,start=0;
  let hint;
  const timers=new Map();
  const effective=[];
  const monitor=createAstralScaleMonitor({
    read:()=>scale,isVisible:()=>visible,onHint:fn=>{ hint=fn; return ()=>hint=undefined; },
    setTimer:(fn,delay)=>{ assert.equal(delay,1000); timers.set(++start,fn); return start; },
    clearTimer:id=>timers.delete(id),
  });
  const a=monitor.subscribe(value=>effective.push("A"+value));
  const b=monitor.subscribe(value=>effective.push("B"+value));
  assert.equal(timers.size,1);
  scale=2.5;
  [...timers.values()][0]();
  scale=3;
  [...timers.values()][0]();
  assert.deepEqual(effective,["A2","B2"]);
  visible=false;
  hint();
  assert.equal(timers.size,0);
  scale=1.25;
  visible=true;
  hint();
  assert.deepEqual(effective,["A2","B2","A1.25","B1.25"]);
  a();
  assert.equal(timers.size,1);
  b();
  assert.equal(timers.size,0);
  assert.equal(hint,undefined);
});

test("shape, surface and animation are atomically applied without affecting another document",()=>{
  const active=createAstralAppearanceSession(), untouched=createAstralAppearanceSession();
  let changed=0;
  active.subscribe(()=>changed++);
  assert.equal(active.applyPreferences("oled","focus","horizon"),true);
  assert.equal(active.applyPreferences("clear","still","bad"),false);
  assert.equal(active.applyPreferences("oled","focus","horizon"),false);
  assert.deepEqual([active.snapshot(),active.motionSnapshot(),active.shapeSnapshot(),changed],["oled","focus","horizon",1]);
  assert.equal(untouched.shapeSnapshot(),"armor");
  assert.doesNotMatch(horizonSweep,/z$/i);
  assert.equal(horizonDial.rim.length,2);
  assert.ok(horizonDial.rim.every(([,extent])=>extent<Math.PI/2));
});
