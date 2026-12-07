import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { subscribeDesktopHudScene } from "../src/spatial/desktopHudSceneSubscription.ts";

const initial = { interactive: true, displayRevision: 7, panels: ["old"] };
const moved = { interactive: false, displayRevision: 8, panels: ["current"] };
const flush = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  let sendScene, sendInteraction, resolveRead, rejectRead, reads = 0, detached = 0;
  let promise = new Promise((resolve, reject) => { resolveRead = resolve; rejectRead = reject; });
  const updates = [];
  const desktop = {
    onHudScene(listener) { sendScene = listener; return () => detached++; },
    onHudInteractive(listener) { sendInteraction = listener; return () => detached++; },
    hudGetScene() { reads++; return promise; },
  };
  return { desktop, updates, get reads() { return reads; }, get detached() { return detached; },
    scene: value => sendScene(value), interactive: value => sendInteraction(value),
    resolve: value => resolveRead(value), fail: error => rejectRead(error) };
}

test("a live topology and passive HUD state cannot be overwritten by a delayed bootstrap", async () => {
  const x = fixture();
  const off = subscribeDesktopHudScene(x.desktop, scene => x.updates.push(scene));
  await flush();
  assert.equal(x.reads, 1);
  x.scene(moved);
  x.resolve(initial);
  await flush();
  assert.deepEqual(x.updates, [moved]);
  x.interactive(true);
  x.interactive(false);
  assert.deepEqual(x.updates, [moved, { ...moved, interactive: true }, moved]);
  off();
  assert.equal(x.detached, 2);
});

test("an early interaction change supersedes the bootstrap flag but keeps the initial layout", async () => {
  const x = fixture();
  const off = subscribeDesktopHudScene(x.desktop, scene => x.updates.push(scene));
  await flush();
  x.interactive(true);
  x.interactive(false);
  assert.equal(x.updates.length, 0, "an interaction event alone cannot open a HUD without geometry");
  x.resolve(initial);
  await flush();
  assert.deepEqual(x.updates, [{ ...initial, interactive: false }]);
  off();
});

test("late callbacks cannot repopulate a closed HUD, and a failed bootstrap still allows a live event", async () => {
  const closed = fixture();
  const detach = subscribeDesktopHudScene(closed.desktop, scene => closed.updates.push(scene));
  await flush();
  detach();
  closed.resolve(initial);
  closed.interactive(true);
  closed.scene(moved);
  await flush();
  assert.deepEqual(closed.updates, []);
  const recovered = fixture();
  const off = subscribeDesktopHudScene(recovered.desktop, scene => recovered.updates.push(scene));
  await flush();
  recovered.fail(new Error("synthetic native failure"));
  await flush();
  assert.deepEqual(recovered.updates, []);
  recovered.scene(moved);
  assert.deepEqual(recovered.updates, [moved]);
  off();
  const source = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
  assert.match(source, /useEffect\(\(\) => subscribeDesktopHudScene<Scene>\(window.auraDesktop, setScene\), \[\]\)/);
});
