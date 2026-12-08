import test from "node:test";
import assert from "node:assert/strict";
import { createAstralLiveBands } from "../src/components/astralLiveBands.ts";

const quiet = Array(64).fill(0);
const sample = quiet.with(13, .5);

test("only real matching source data establishes a visual sample and its deadline", () => {
  const signal = createAstralLiveBands();
  assert.equal(signal.accept("wake", "microphone", sample, 100), false);
  assert.equal(signal.accept("wake", null, sample, 100), false);
  assert.equal(signal.accept("listening", "playback", sample, 100), false);
  assert.equal(signal.accept("listening", "microphone", quiet, 100), false);
  assert.equal(signal.remaining(100), 0);
  assert.equal(signal.accept("listening", "microphone", sample, 100), true);
  assert.equal(signal.read("listening", 101)[13], .5);
  assert.equal(signal.read("speaking", 101), null);
  assert.equal(signal.accept("listening", "microphone", quiet, 200), false);
  assert.equal(signal.remaining(200), 250);
  assert.equal(signal.read("listening", 450), null);
});

test("clearing a retired state removes the previous capture, including on immediate re-entry", () => {
  const signal = createAstralLiveBands();
  assert.equal(signal.accept("listening", "microphone", sample, 100), true);
  signal.reset();
  assert.equal(signal.read("listening", 101), null);
  assert.equal(signal.accept("speaking", "playback", sample.with(13, 4), 102), true);
  assert.equal(signal.read("speaking", 103)[13], 1);
});
