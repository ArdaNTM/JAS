import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hologramIsStill } from "../src/components/hologramDrawPolicy.ts";
import { createAstralFrameScheduler } from "../src/components/astralFrameScheduler.ts";

test("the production scheduler coalesces idle house interactions and parks after a finite transition", () => {
  let seq = 0, hidden = false, transitioning = false;
  const queued = new Map(), renders = [];
  const scheduler = createAstralFrameScheduler({
    request: draw => { queued.set(++seq, draw); return seq; },
    cancel: id => queued.delete(id),
    hidden: () => hidden,
    staticFrame: () => hologramIsStill("editable", transitioning, false, false, false),
  }, tick => { renders.push(tick); if (tick >= 580) transitioning = false; });
  const draw = tick => {
    assert.equal(queued.size, 1);
    const [handle, run] = queued.entries().next().value;
    queued.delete(handle);
    run(tick);
  };
  scheduler.invalidate(); draw(1); assert.equal(queued.size, 0);
  scheduler.invalidate(); scheduler.invalidate(); draw(30); assert.equal(queued.size, 0);
  transitioning = true;
  scheduler.invalidate(); draw(100); draw(400);
  hidden = true; scheduler.visibilityChanged(); assert.equal(queued.size, 0);
  scheduler.invalidate(); assert.equal(queued.size, 0);
  hidden = false; scheduler.visibilityChanged(); draw(700); assert.equal(queued.size, 0);
  scheduler.dispose(); scheduler.invalidate(); assert.equal(queued.size, 0);
  assert.deepEqual(renders, [1, 30, 100, 400, 700]);
});

test("motor playback, paused inspection and optional decorative motion remain distinct", () => {
  assert.equal(hologramIsStill("motor", false, true, false, true), false);
  assert.equal(hologramIsStill("motor", false, false, false, false), true);
  assert.equal(hologramIsStill("ambient", false, false, false, false), false);
  assert.equal(hologramIsStill("ambient", false, false, true, false), true);
  assert.equal(hologramIsStill("ambient", false, false, false, true), true);
  assert.equal(hologramIsStill("editable", true, false, false, false), false);
});

test("live scene drawing is invalidated by physical input, intent, resize and appearance changes", () => {
  const panel = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  for (const [from, to] of [["const seek =", "const hotspotRefs"], ["cameraReset.current = ()", "const projected"],
    ["const resize =", "const observer"], ["const move =", "const pickPart"],
    ["applyHandPreview.current = preview", "const up"], ["applySceneOrbit.current = (yaw, pitch)", "applySceneTurn.current"],
    ["applySceneZoom.current = delta", "const wheel"]]) {
    const start = panel.indexOf(from), end = panel.indexOf(to, start + from.length);
    assert.ok(start >= 0 && end > start);
    assert.match(panel.slice(start, end), /invalidateScene\.current\(\)/);
  }
  assert.match(panel, /transitioning \? 1 - Math\.exp\(-dt \* 7\) : 1/);
  assert.match(panel, /staticFrame: isStill/);
  assert.match(panel, /last = null;[^\n]*\n      frames\.visibilityChanged\(\)/);
  assert.match(panel, /frames\.dispose\(\)/);
});
