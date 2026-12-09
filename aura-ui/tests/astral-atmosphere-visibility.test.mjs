import test from "node:test";
import assert from "node:assert/strict";
import { ASTRAL_DRIFT, astralStarCanEnterViewport, astralStarPositions } from "../src/components/astralAtmosphereVisibility.ts";

test("the nearest visible glow and future drift both keep a decorative point eligible",()=>{
  const sky={left:0,top:0,width:1000,height:800};
  const star={x:50,y:50};
  assert.equal(astralStarCanEnterViewport(sky,star,{offsetLeft:510,offsetTop:370,width:15,height:50}),true);
  assert.equal(astralStarCanEnterViewport(sky,star,{offsetLeft:474,offsetTop:355,width:1,height:15}),true);
  assert.equal(astralStarCanEnterViewport(sky,star,{
    offsetLeft:500+ASTRAL_DRIFT.toX+ASTRAL_DRIFT.pointDiameter+ASTRAL_DRIFT.halo,
    offsetTop:400,width:30,height:30,
  }),false,"a boundary with no actual pixels is not an eligible timeline");
});

test("ornament positions stay deterministic and idle geometry needs no individual DOM reads",()=>{
  const sky={left:0,top:0,width:1280,height:800};
  const visible={offsetLeft:0,offsetTop:0,width:1280,height:800};
  const pinched={...visible,width:426.67,height:266.67};
  assert.equal(astralStarPositions.length,24);
  assert.equal(new Set(astralStarPositions.map(({x,y})=>x+":"+y)).size,24);
  assert.ok(astralStarPositions.every(point=>astralStarCanEnterViewport(sky,point,visible)));
  assert.equal(astralStarPositions.filter(point=>astralStarCanEnterViewport(sky,point,pinched)).length,6);
});
