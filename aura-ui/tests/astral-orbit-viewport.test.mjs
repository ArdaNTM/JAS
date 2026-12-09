import test from "node:test";
import assert from "node:assert/strict";
import { intersectsAstralViewport } from "../src/components/astralOrbitViewport.ts";

test("the optical artwork is inactive when it is wholly beyond a zoomed visual viewport",()=>{
  const canvas={left:440,right:840,top:199,bottom:600};
  assert.equal(intersectsAstralViewport(canvas,{offsetLeft:0,offsetTop:0,width:426.67,height:266.67}),false);
  assert.equal(intersectsAstralViewport(canvas,{offsetLeft:0,offsetTop:0,width:1280,height:800}),true);
  assert.equal(intersectsAstralViewport(canvas,{offsetLeft:439,offsetTop:290,width:1,height:26}),false,
    "a boundary touch has no painted area");
  assert.equal(intersectsAstralViewport(canvas,{offsetLeft:439,offsetTop:290,width:2,height:26}),true,
    "a returning sliver of actual artwork remains visible");
});

test("mobile pan and a zero or invalid viewport cannot present hidden pixels as visible",()=>{
  const canvas={left:46.8,right:343.2,top:252.55,bottom:548.95};
  assert.equal(intersectsAstralViewport(canvas,{offsetLeft:278,offsetTop:556,width:97.5,height:190}),false);
  assert.equal(intersectsAstralViewport(canvas,{offsetLeft:278,offsetTop:530,width:97.5,height:190}),true);
  assert.equal(intersectsAstralViewport(canvas,{offsetLeft:0,offsetTop:0,width:390,height:0}),false);
  assert.equal(intersectsAstralViewport({...canvas,left:Number.NaN},{offsetLeft:0,offsetTop:0,width:390,height:760}),false);
});
