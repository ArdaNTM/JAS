import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { astralActivity } from "../src/spatial/astralActivity.ts";

const view = (overrides = {}) => astralActivity({
  session: "idle", task: "idle", discoveryRunning: false, sceneVisible: false, operationError: false, ...overrides,
}).mode;

test("task states are distinct; discovery needs active execution and not a stale label", () => {
  assert.equal(view(), "standby");
  assert.equal(view({ discoveryRunning: true }), "standby");
  assert.equal(view({ task: "thinking", session: "processing" }), "planning");
  assert.equal(view({ task: "executing" }), "task");
  assert.equal(view({ task: "executing", discoveryRunning: true }), "discovery");
});
test("visible scene is a context, not activity; voice and safety states take precedence", () => {
  assert.equal(view({ sceneVisible: true }), "engineering");
  assert.equal(view({ sceneVisible: true, session: "responding" }), "answering");
  assert.equal(view({ sceneVisible: true, session: "speaking" }), "speaking");
  assert.equal(view({ sceneVisible: true, session: "listening" }), "listening");
  assert.equal(view({ sceneVisible: true, session: "error" }), "error");
  assert.equal(view({ operationError: true, session: "idle" }), "error");
  assert.equal(view({ operationError: true, session: "awaiting_approval" }), "review");
});
test("HUD renders status in shared header, including the 3D view", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /sceneVisible: mainView === "hud" && Boolean\(hologramTarget\)/);
  assert.match(app, /<header className="astral-top">[\s\S]*?data-mode=\{activity.mode\} role="status">\{activity.label\}[\s\S]*?<\/header>/);
});
