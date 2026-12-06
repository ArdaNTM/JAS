import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { connectHudScene } from "../src/components/hudSceneConnection.ts";

const turn = () => new Promise(resolve => setImmediate(resolve));
const which = (displayId, interactive) => ({ displayId, interactive, panels: [] });
function fixture() {
  let scene, mode, resolve, reject, detached = 0;
  const promise = new Promise((ok, no) => { resolve = ok; reject = no; });
  const desktop = {
    onHudScene: callback => { scene = callback; return () => detached++; },
    onHudInteractive: callback => { mode = callback; return () => detached++; },
    hudGetScene: () => promise,
  };
  return { desktop, scene: (...args) => scene(...args), mode: value => mode(value), resolve, reject,
    detached: () => detached };
}

test("late initial IPC never rolls back a native scene or newer interactive event", async () => {
  const mock = fixture(), updates = [];
  const close = connectHudScene(mock.desktop, update => updates.push(update));
  mock.scene(which(2, false));
  mock.mode(true);
  mock.resolve(which(1, false));
  await turn();
  assert.deepEqual(updates, [which(2, false), which(2, true)]);
  close();
  assert.equal(mock.detached(), 2);
});

test("interactive event before bootstrap is kept without fabricating a panel or window", async () => {
  const mock = fixture(), updates = [];
  connectHudScene(mock.desktop, update => updates.push(update));
  mock.mode(true);
  assert.deepEqual(updates, []);
  mock.resolve(which(1, false));
  await turn();
  assert.deepEqual(updates, [which(1, true)]);
  mock.scene(which(1, false));
  assert.deepEqual(updates.at(-1), which(1, false));
});

test("connection cleanup blocks callbacks and failed bootstrap does not stop future native events", async () => {
  const first = fixture(), updates = [];
  const close = connectHudScene(first.desktop, update => updates.push(update));
  close();
  first.resolve(which(1, true));
  first.scene(which(2, false));
  first.mode(true);
  await turn();
  assert.deepEqual(updates, []);

  const second = fixture();
  const closeSecond = connectHudScene(second.desktop, update => updates.push(update));
  second.reject(new Error("Native unavailable"));
  await turn();
  second.scene(which(3, false));
  assert.deepEqual(updates, [which(3, false)]);
  closeSecond();

  const renderer = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
  assert.match(renderer, /useEffect\(\(\) => connectHudScene<Scene>\(window\.auraDesktop, setScene\), \[\]\)/);
  assert.doesNotMatch(renderer, /\.hudGetScene\?\.\(\)\.then\(setScene\)/);
});
