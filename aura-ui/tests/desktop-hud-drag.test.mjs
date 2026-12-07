import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDesktopHudDrag } from "../src/spatial/desktopHudDrag.ts";

function fixture() {
  const view = new EventTarget();
  let next = 0, captured = null, calls = [], accept;
  const drag = createDesktopHudDrag(view, () => "işaret-" + ++next);
  const api = {
    hudDragStart(id, ticket) {
      calls.push(["start", id, ticket]);
      return new Promise(resolve => { accept = resolve; });
    },
    async hudDragEnd(ticket, commit) { calls.push(["end", ticket, commit]); return true; },
  };
  return {
    calls, drag, capture: () => captured, accept: value => accept(value),
    start(overrides = {}) {
      drag.start({ button: 0, isPrimary: true, pointerId: 7, currentTarget: {
        setPointerCapture(id) { captured = id; },
        hasPointerCapture(id) { return captured === id; },
        releasePointerCapture() { captured = null; },
      }, ...overrides }, "mavi-ev", api);
    },
    emit(type, pointerId = 7) { view.dispatchEvent(Object.assign(new Event(type), { pointerId })); },
  };
}

test("actual HUD drag follows only its primary pointer and completes final release without waiting for IPC", async () => {
  const f = fixture();
  f.start({ button: 2 });
  f.start({ isPrimary: false });
  assert.equal(f.calls.length, 0);
  f.start();
  f.start();
  assert.equal(f.capture(), 7);
  f.emit("pointerup", 3);
  assert.equal(f.calls.length, 1);
  f.emit("pointerup");
  assert.equal(f.capture(), null);
  f.accept(true);
  await Promise.resolve();
  f.emit("lostpointercapture");
  assert.deepEqual(f.calls, [["start", "mavi-ev", "işaret-1"], ["end", "işaret-1", true]]);
});

test("capture loss, focus loss and rejected IPC retire only their own active HUD drag", async () => {
  const f = fixture();
  for (const reason of ["lostpointercapture", "pointercancel", "blur", "pagehide"]) {
    f.start();
    f.emit(reason);
    assert.equal(f.capture(), null);
    f.accept(true);
    await Promise.resolve();
  }
  assert.equal(f.calls.filter(call => call[0] === "end" && call[2] === false).length, 4);
  f.start();
  f.accept(false);
  await Promise.resolve();
  assert.equal(f.capture(), null);
  f.start();
  f.drag.cancel();
  f.emit("pointerup");
  assert.deepEqual(f.calls.at(-1), ["end", "işaret-6", false]);
  assert.match(readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8"),
    /panelDrag\.current\?\.start\(e, id, window\.auraDesktop\)/);
});

test("scoped keyboard cancellation cannot end another panel's pointer ownership", () => {
  const f = fixture();
  f.start();
  assert.equal(f.drag.cancel("başka-panel"), false);
  assert.equal(f.capture(), 7);
  assert.equal(f.drag.cancel("mavi-ev"), true);
  assert.equal(f.capture(), null);
  assert.equal(f.drag.cancel("mavi-ev"), false);
  f.emit("pointerup");
  assert.deepEqual(f.calls, [["start", "mavi-ev", "işaret-1"], ["end", "işaret-1", false]]);
});
