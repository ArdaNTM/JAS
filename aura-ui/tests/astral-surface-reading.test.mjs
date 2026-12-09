import test from "node:test";
import assert from "node:assert/strict";
import { surfaceReadingOffset } from "../src/components/astralSurfaceReading.ts";

const geometry={scrollTop:400,contentHeight:1400,viewportHeight:300,laneTop:40,laneBottom:246,
  itemTop:4,itemBottom:426,lineHeight:22};

test("comparison reading navigation stays within the gallery instead of the rest of the workshop",()=>{
  for (const [key,expected] of [
    ["Home",364],["End",580],["ArrowUp",378],["ArrowDown",422],["PageUp",364],["PageDown",580],
    ["Tab",null],["Escape",null],["Enter",null],
  ]) assert.equal(surfaceReadingOffset(key,geometry),expected);
});

test("reading controls do not reverse direction or exceed a clipped scrollport",()=>{
  assert.equal(surfaceReadingOffset("ArrowUp",{...geometry,itemTop:120}),400);
  assert.equal(surfaceReadingOffset("ArrowDown",{...geometry,itemBottom:211}),400);
  assert.equal(surfaceReadingOffset("End",{...geometry,contentHeight:720}),420);
  assert.equal(surfaceReadingOffset("ArrowDown",{...geometry,lineHeight:Number.NaN}),418);
});
