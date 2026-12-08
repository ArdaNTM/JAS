import assert from "node:assert/strict";
import test from "node:test";
import {
  astralAppearances, astralAppearanceName, createAstralAppearanceSession, DEFAULT_ASTRAL_APPEARANCE,
} from "../src/components/astralAppearance.ts";

test("the Astral presets have unique IDs and complete Turkish names and descriptions", () => {
  assert.deepEqual(astralAppearances.map(profile => profile.id), ["astral", "oled", "clear"]);
  assert.deepEqual(astralAppearances.map(profile => profile.label), ["Astral", "Gece", "Net"]);
  for (const profile of astralAppearances) {
    assert.equal(astralAppearanceName(profile.id), profile.label);
    assert.ok(profile.description.length > 10);
  }
  assert.equal(astralAppearanceName("unknown"), "Astral");
});

test("applying a valid appearance synchronously notifies the view; applying the same value does not", () => {
  const local = createAstralAppearanceSession();
  const states = [];
  const remove = local.subscribe(() => states.push(local.snapshot()));
  assert.equal(local.snapshot(), DEFAULT_ASTRAL_APPEARANCE);
  assert.equal(local.apply("oled"), true);
  assert.equal(local.apply("oled"), false);
  assert.equal(local.apply("clear"), true);
  assert.equal(local.apply(DEFAULT_ASTRAL_APPEARANCE), true);
  remove();
  assert.equal(local.apply("clear"), true);
  assert.deepEqual(states, ["oled", "clear", "astral"]);
});

test("bad values are rejected and a fresh document begins in Astral", () => {
  const current = createAstralAppearanceSession();
  const fresh = createAstralAppearanceSession();
  assert.equal(current.apply("custom"), false);
  assert.equal(current.apply(undefined), false);
  current.apply("oled");
  assert.equal(current.snapshot(), "oled");
  assert.equal(fresh.snapshot(), "astral");
});
