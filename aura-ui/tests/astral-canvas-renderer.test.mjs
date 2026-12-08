import test from "node:test";
import assert from "node:assert/strict";
import { createAstralCanvasRenderer } from "../src/components/astralCanvasRenderer.ts";

function fixture() {
  const events = [];
  let context = null, failAcquire = false, tries = 0;
  const renderer = createAstralCanvasRenderer({
    acquire() { tries++; if (failAcquire) throw Error("unavailable"); return context; },
    isLost: value => value.lost,
    onReadyChange: value => events.push(["ready", value]),
    invalidateBacking: () => events.push(["invalidate"]),
  });
  return { renderer, events, provide: next => { context = next; }, failAcquire: value => { failAcquire = value; }, tries: () => tries };
}

test("unavailable acquisition or an empty frame leaves the SVG in charge", () => {
  const { renderer, events, provide, failAcquire, tries } = fixture();
  assert.equal(renderer.acquire(), false);
  assert.equal(renderer.paint(() => { throw Error("unreachable"); }), false);
  assert.deepEqual(events, []);
  failAcquire(true);
  assert.equal(renderer.acquire(), false);
  assert.deepEqual(events, [["invalidate"]]);
  failAcquire(false);
  provide({ lost: false });
  assert.equal(renderer.acquire(), true);
  assert.deepEqual(events, [["invalidate"]], "getting a context does not show the canvas");
  assert.equal(renderer.paint(() => false), false);
  assert.deepEqual(events, [["invalidate"]]);
  assert.equal(renderer.paint(() => true), true);
  assert.deepEqual(events, [["invalidate"], ["ready", true]]);
  assert.equal(tries(), 3);
});

test("native loss prevents reacquisition until restoration, which still needs a paint", () => {
  const { renderer, events, provide, tries } = fixture();
  provide({ lost: false });
  renderer.acquire();
  renderer.paint(() => true);
  renderer.contextLost();
  assert.equal(renderer.hasContext(), false);
  assert.equal(renderer.acquire(), false);
  assert.equal(tries(), 1);
  assert.equal(renderer.paint(() => { throw Error("unreachable"); }), false);
  renderer.contextRestored();
  assert.equal(renderer.acquire(), true);
  assert.deepEqual(events, [["ready", true], ["ready", false], ["invalidate"]]);
  assert.equal(renderer.paint(() => true), true);
  assert.deepEqual(events.at(-1), ["ready", true]);
});

test("aborted draws and backing invalidation retire readiness immediately", () => {
  const { renderer, events, provide } = fixture();
  provide({ lost: false });
  renderer.acquire();
  renderer.paint(() => true);
  renderer.backingChanged();
  assert.deepEqual(events.slice(-2), [["invalidate"], ["ready", false]]);
  assert.equal(renderer.hasContext(), true, "lost bitmap and lost context are separate");
  renderer.paint(() => true);
  assert.equal(renderer.paint(() => { throw Error("raster failed"); }), false);
  assert.equal(renderer.hasContext(), false);
  assert.deepEqual(events.slice(-2), [["invalidate"], ["ready", false]]);
  assert.ok(renderer.acquire());
  assert.deepEqual(events.at(-1), ["ready", false]);
});

test("a context that becomes lost during a frame cannot publish that frame", () => {
  const { renderer, events, provide } = fixture();
  const context = { lost: false };
  provide(context);
  assert.ok(renderer.acquire());
  assert.equal(renderer.paint(target => { target.lost = true; return true; }), false);
  assert.deepEqual(events, []);
  assert.equal(renderer.acquire(), false);
});
