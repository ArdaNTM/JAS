import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asteroidFlightStep, startAsteroidFlight, isAsteroidPreviewRequest } from "../src/spatial/asteroidFlight.ts";
const still = [false, false, false, false, false];
const repeat = (state, input, times) => { for (let i=0; i<times; i++) state=asteroidFlightStep(state,input); return state; };

test("deterministic avoidance with bounded movement", () => {
  const input = [false,true,true,false,false];
  const a=repeat(startAsteroidFlight(), input,80), b=repeat(startAsteroidFlight(),input,80);
  assert.deepEqual(a,b); assert.ok(a.rocks.length); assert.ok(a.x<=313 && a.y>=7);
});
test("boost accelerates and expends a rechargeable reserve", () => {
  const s=startAsteroidFlight(); const b=asteroidFlightStep(s,[false,true,false,false,true]);
  assert.ok(b.x>asteroidFlightStep(s,[false,true,false,false,false]).x); assert.equal(b.reserve,87);
  assert.equal(asteroidFlightStep(b,still).reserve,88); assert.equal(asteroidFlightStep(s,[false,false,false,false,true]).reserve,90);
});
test("collision ends the fixed-step simulation", () => {
  const s=startAsteroidFlight(); const c=asteroidFlightStep({...s,rocks:[{id:1,x:s.x,y:s.y,radius:10}]},still);
  assert.equal(c.crashed,true); assert.equal(asteroidFlightStep(c,still),c);
});
test("fixed Turkish phrase opens only the inert local preview", () => {
  assert.ok(isAsteroidPreviewRequest("Asteroitlerden kaçma oyununu aç!"));
  assert.ok(isAsteroidPreviewRequest("Asteroit kaçış oyunu aç"));
  assert.equal(isAsteroidPreviewRequest("Asteroit kaçış oyunu aç ve dosya indir"),false);
  assert.equal(isAsteroidPreviewRequest("Asteroit kaçış oyunu aç\n"),false);
  const read = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  assert.match(read("App.tsx"), /isAsteroidPreviewRequest\(text\)[\s\S]*?showDrawer\("games"\)/);
  assert.match(read("components/LocalAsteroidPreview.tsx"), /useState\(false\)/);
  assert.match(read("components/SystemDrawer.tsx"), /id !== "games" \|\| section === id/);
});
