import test from "node:test";
import assert from "node:assert/strict";
import { astralPresence } from "../src/components/astralPresence.ts";

test("idle makes no readiness claim when the Core is offline", () => {
  assert.equal(astralPresence("idle", true, false).label, "Hazır");
  assert.deepEqual(astralPresence("idle", false, false), {
    mode: "offline", label: "Çekirdek çevrimdışı", detail: undefined, staticOrbit: true, liveOrbit: false,
  });
});

test("wake mode describes the cue without displaying activity from background speech", () => {
  const wait = astralPresence("listening", true, true);
  assert.equal(wait.label, "“Hey AURA” bekleniyor");
  assert.equal(wait.liveOrbit, false);
  assert.equal(wait.staticOrbit, true);
  assert.equal(astralPresence("idle", true, false).staticOrbit, true);
  assert.equal(astralPresence("listening", true, false).liveOrbit, true);
  assert.equal(astralPresence("idle", true, true).mode, "idle");
  assert.equal(astralPresence("speaking", true, true).mode, "speaking");
});

test("a disconnect does not misrepresent capture, safety gating or errors", () => {
  for (const state of ["listening", "awaiting_approval", "error", "processing", "responding", "speaking"]) {
    const view = astralPresence(state, false, false);
    assert.equal(view.mode, state);
    assert.equal(view.detail, "Çekirdek çevrimdışı");
    assert.equal(view.staticOrbit, state === "awaiting_approval" || state === "error");
  }
});
