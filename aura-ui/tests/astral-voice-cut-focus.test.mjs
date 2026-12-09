import test from "node:test";
import assert from "node:assert/strict";
import { cutWithAstralFocus } from "../src/components/astralVoiceCutFocus.ts";

function surface() {
  const frames = [];
  const page = {
    body: {}, dialog: null, targetActions: null,
    documentElement: { clientWidth: 800, clientHeight: 600 },
    defaultView: { requestAnimationFrame: callback => frames.push(callback) },
    querySelector: locator => locator === "dialog[open]" ? page.dialog : null,
  };
  const makeTarget = () => ({
    ownerDocument: page,
    isConnected: true,
    getClientRects: () => [{}],
    matches: () => false,
    closest: () => null,
    getBoundingClientRect: () => ({ top: 20, bottom: 60, left: 20, right: 180 }),
    focus() { page.activeElement = this; },
  });
  const primary = makeTarget();
  const fallback = makeTarget();
  const actions = {
    isConnected: true, replacement: null, primary,
    querySelector(selector) {
      if (selector === "[data-astral-voice-cut]") return this.replacement;
      if (selector === ".astral-home-utility-toggle") return fallback;
      if (selector === ".astral-capture-anchor[data-capture-active=true] > button.astral-capture-stop") return this.primary;
      assert.fail("Unbounded focus lookup: " + selector);
    },
  };
  const source = { ...makeTarget(), parentElement: actions };
  page.activeElement = source;
  let cutCount = 0;
  return {
    actions, source, primary, fallback, page, frames,
    run(trusted = true, removesControl = true) {
      cutWithAstralFocus({ source, trusted }, () => {
        cutCount++;
        if (removesControl) {
          source.isConnected = false;
          if (page.activeElement === source) page.activeElement = page.body;
        }
      });
      assert.equal(cutCount, 1, "handoff cannot repeat the actual voice interruption");
    },
    next() { frames.shift()?.(); },
  };
}

test("a deliberate focused cut returns to a current available control, without activating it", () => {
  for (const microphoneRemains of [true, false]) {
    const screen = surface();
    if (!microphoneRemains) screen.actions.primary = null;
    screen.run();
    assert.equal(screen.frames.length, 1);
    assert.equal(screen.page.activeElement, screen.page.body, "focus recovery waits for the UI commit");
    screen.next();
    assert.equal(screen.page.activeElement, microphoneRemains ? screen.primary : screen.fallback);
    assert.equal(screen.frames.length, 0);
  }
});

test("do not steal focus from another action, an open dialog, or a fresh cut", () => {
  const changed = [
    value => { value.page.activeElement = {}; },
    value => { value.page.dialog = {}; },
    value => { value.actions.replacement = {}; },
    value => { value.actions.isConnected = false; },
  ];
  for (const change of changed) {
    const screen = surface();
    screen.run();
    change(screen);
    const before = screen.page.activeElement;
    screen.next();
    assert.equal(screen.page.activeElement, before);
  }
});

test("simulation, pointer actions without focus, or a cut that remains visible cannot move focus", () => {
  const scripted = surface();
  scripted.run(false);
  assert.equal(scripted.frames.length, 0);
  const external = surface();
  external.page.activeElement = external.fallback;
  external.run();
  assert.equal(external.frames.length, 0);
  assert.equal(external.page.activeElement, external.fallback);
  const stillPresent = surface();
  stillPresent.run(true, false);
  stillPresent.next();
  assert.equal(stillPresent.page.activeElement, stillPresent.source);
});
