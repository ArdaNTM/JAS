import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asteroidFlightStep, startAsteroidFlight } from "../src/spatial/asteroidFlight.ts";
import { DEFAULT_PRACTICE_BRIEF, reviewAsteroidPracticeBrief } from "../src/spatial/asteroidPracticeBrief.ts";

const still = [false, false, false, false, false];
const advance = (start, ticks) => Array.from({ length: ticks }).reduce(state => asteroidFlightStep(state, still), start);

test("practice brief allows only fixed density and numbered layout, and captures an immutable copy", () => {
  for (const [density, layout] of [["javascript", 1], ["calm", 0], ["dense", 17], ["normal", 1.5], ["dense", "1"], ["calm", NaN]]) {
    assert.equal(reviewAsteroidPracticeBrief(density, layout), null);
  }
  assert.throws(() => startAsteroidFlight({ density: "normal", layout: 101 }), RangeError);
  const input = { density: "dense", layout: 16 };
  const state = startAsteroidFlight(input);
  input.layout = 1;
  assert.equal(state.scenario.layout, 16);
  assert.equal(Object.isFrozen(state.scenario), true);
  assert.deepEqual(startAsteroidFlight().scenario, DEFAULT_PRACTICE_BRIEF);
});

test("applying the same brief reproduces a course; density and layout change actual obstacles", () => {
  const dense = reviewAsteroidPracticeBrief("dense", 4);
  const calm = reviewAsteroidPracticeBrief("calm", 4);
  const different = reviewAsteroidPracticeBrief("dense", 5);
  const run = advance(startAsteroidFlight(dense), 26);
  assert.deepEqual(run, advance(startAsteroidFlight(dense), 26));
  assert.ok(run.rocks.length > advance(startAsteroidFlight(calm), 26).rocks.length);
  assert.notDeepEqual(run.rocks, advance(startAsteroidFlight(different), 26).rocks);
});

test("existing drawer entry mounts the review; applying resets, never silently starts", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const component = readFileSync(new URL("../src/components/LocalAsteroidPreview.tsx", import.meta.url), "utf8");
  assert.match(app, /games: <LocalAsteroidPreview/);
  const apply = component.split("function applyBrief()")[1].split("function run")[0];
  assert.match(apply, /if \(!reviewed \|\| !changed \|\| active\) return;/);
  assert.match(apply, /pause\(\);[\s\S]*setState\(startAsteroidFlight\(reviewed\)\)/);
  assert.doesNotMatch(apply, /setPlaying\(true\)/);
  assert.match(component, /onClick=\{applyBrief\}/);
});
