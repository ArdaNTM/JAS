import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLiveSceneGrab } from "../src/spatial/liveSceneHand.ts";
import { paintSceneHandCursor } from "../src/spatial/sceneHandCursor.ts";

test("the scene cursor follows accepted mirrored hand results without changing layout or replaying invalid input", () => {
  const transformations = [], states = [];
  let hidden = true;
  const element = {
    style: {
      get transform() { return transformations.at(-1) ?? ""; },
      set transform(value) { transformations.push(value); },
      set left(_value) { assert.fail("cursor must not change its layout position"); },
      set top(_value) { assert.fail("cursor must not change its layout position"); },
    },
    dataset: {},
    get hidden() { return hidden; },
    set hidden(value) { hidden = value; states.push(value); },
  };
  const observations = [];
  const grab = createLiveSceneGrab(action => observations.push(action), cursor => paintSceneHandCursor(element, cursor), true);
  const pinched = { confidence: .96, thumb: { x: .20, y: .5 }, index: { x: .30, y: .5 } };
  const pinch = { ...pinched, thumb: { x: .235, y: .5 }, index: { x: .265, y: .5 } };
  grab.consume([pinched]);
  assert.equal(element.dataset.grabbed, "false");
  assert.deepEqual(transformations, ["translate(75%, 50%)"]);
  for (let index = 0; index < 3; index++) grab.consume([pinch]);
  assert.equal(element.dataset.grabbed, "true");
  assert.equal(observations.length, 1, "cursor is not an extra scene/model event");
  assert.deepEqual(transformations, ["translate(75%, 50%)"], "repeated coordinates cause no style writes");
  grab.consume([]);
  assert.deepEqual(states, [false, true]);
  paintSceneHandCursor(element, { x: Infinity, y: .5, grabbed: true });
  assert.equal(element.hidden, true);
  assert.deepEqual(transformations, ["translate(75%, 50%)"]);
  paintSceneHandCursor(element, { x: 0, y: 1, grabbed: false });
  assert.deepEqual(transformations, ["translate(75%, 50%)", "translate(0%, 100%)"]);
  assert.deepEqual(states, [false, true, false]);
});

test("production scene cursor stays viewport-relative, non-interactive and honors reduced motion", () => {
  const source = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/astral-hud.css", import.meta.url), "utf8");
  assert.match(source, /paintSceneHandCursor\(handCursorRef\.current, cursor\)/);
  assert.match(source, /className="astral-hand-cursor" aria-hidden="true" hidden>\s*<span className="astral-hand-cursor-dot"/);
  assert.match(source, /onCursor=\{paintHandCursor\}/);
  assert.match(source, /if \(document\.hidden\) \{ cancelPointer\(\); handMotion\.reset\(\); paintHandCursor\(null\);/);
  const block = css.match(/\.astral-hand-cursor\s*\{([^}]+)\}/)[1];
  assert.match(block, /position:\s*absolute;\s*inset:\s*0;/);
  assert.match(block, /pointer-events:\s*none;/);
  assert.match(block, /transition:\s*transform\s+72ms\s+linear;/);
  assert.doesNotMatch(block, /transition:[^;]*(?:left|top)/);
  assert.match(css, /\.astral-hand-cursor\[data-grabbed="true"\]\s+\.astral-hand-cursor-dot/);
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.astral-hand-cursor\s*\{\s*transition:\s*none/);
});
