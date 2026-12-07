// Windows CI source-level invariants; Electron native rendering is a local smoke test.
import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const main = readFileSync(new URL("../electron-main.cjs", import.meta.url), "utf8");
const preload = readFileSync(new URL("../electron-preload.cjs", import.meta.url), "utf8");
const start = readFileSync(new URL("../../scripts/start_aura.ps1", import.meta.url), "utf8");

for (const fragment of [
  "AURA_HUD_MODE", "transparent: true", "frame: false",
  "alwaysOnTop: true", "skipTaskbar: true", "setIgnoreMouseEvents(true",
  "setContentProtection(true)", 'globalShortcut.register("Control+Alt+H"',
  'nodeIntegration: false', 'contextIsolation: true', 'sandbox: true',
  "setWindowOpenHandler", 'if (HUD_MODE)', "hudWindow",
]) {
  assert.ok(main.includes(fragment), `HUD shell lost invariant: ${fragment}`);
}
assert.match(main,
  /app\.whenReady\(\)\.then\(\(\)\s*=>\s*\{\s*if\s*\(HUD_MODE\)\s*\{[\s\S]*?\}\s*else\s*\{\s*if\s*\(!RECOVERY_MODE\)\s*startBackend\(\);\s*createWindow\(\);\s*\}/,
  "HUD mode must not start another backend");
for (const fragment of ["contextBridge.exposeInMainWorld", "hudSetInteractive", "aura-hud-set-interactive"]) {
  assert.ok(preload.includes(fragment), `HUD preload lost invariant: ${fragment}`);
}
assert.match(start, /AURA_HUD_ENABLED/);
assert.match(start, /AURA_HUD_MODE/);
assert.match(start, /taskkill\.exe\s+\/F\s+\/T\s+\/PID/);
console.log("PASS: governed Electron HUD shell / click-through invariants");

const hud = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/hud.css", import.meta.url), "utf8");
for (const fragment of ["screen.getAllDisplays()", "display-added", "display-removed",
  "display-metrics-changed", "hudWindows", "setIgnoreMouseEvents", "moveDraggedPanel",
  "aura-hud-set-regions", "aura-hud-publish-panel"]) {
  assert.ok(main.includes(fragment), "Multi-display HUD invariant missing: " + fragment);
}
for (const fragment of ["useContinuousAuraVoice", "hud-canvas", "model_estimate", "confirmed: true", "hud-region"]) {
  assert.ok(hud.includes(fragment), "Spatial HUD contract missing: " + fragment);
}
assert.ok(css.includes("100vw") && css.includes("100vh"), "Spatial canvas must use full viewport");
console.log("PASS: spatial panel and consented wake-word presentation invariants");

for (const fragment of ["hudGetScene", "hudPublishPanel", "hudUpdatePanel", "hudDragStart", "hudSetRegions"]) {
  assert.ok(preload.includes(fragment), "HUD IPC API missing " + fragment);
}
assert.ok(hud.includes("Wikimedia Commons · Dış kaynakta arandı") && hud.includes("hud-media"), "Real licensed media surface missing");
assert.ok(hud.includes("trusted_session_token"), "Trusted ScreenRead token must be scoped to explicit capture calls");


// Execute the production spectrum helper using a deterministic analyser fixture.
// The real browser mic and playback are wired to the same helper.
const ts = await import("typescript");
const source = readFileSync(new URL("../src/voice/audioSpectrum.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { createSpectrumPublisher } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
const events = [];
const previousWindow = globalThis.window;
try {
  globalThis.window = { dispatchEvent: event => events.push(event) };
  let level = 0;
  let reads = 0;
  const analyser = { frequencyBinCount: 128, getByteFrequencyData: bins => { reads++; bins.fill(level); } };
  const publish = createSpectrumPublisher(analyser, "microphone");
  publish(100);
  assert.equal(events[0].detail.source, "microphone");
  assert.equal(events[0].detail.bands.length, 64);
  assert.ok(events[0].detail.bands.every(value => value === 0));
  level = 255;
  publish(110);
  assert.equal(reads, 1, "Spectrum publication must be rate limited");
  publish(140);
  assert.ok(events[1].detail.bands.every(value => value === 1));
  level = 128;
  publish(180);
  assert.ok(events[2].detail.bands.every(value => Math.abs(value - 128 / 255) < 1e-8));
  createSpectrumPublisher(analyser, "playback")(200);
  assert.equal(events[3].detail.source, "playback");
} finally { globalThis.window = previousWindow; }
const cockpit = readFileSync(new URL("../src/components/AstralCore.tsx", import.meta.url), "utf8");
const singleMic = readFileSync(new URL("../src/voice/useAuraVoice.ts", import.meta.url), "utf8");
assert.ok(cockpit.includes("aura:audio-spectrum") && cockpit.includes("prefers-reduced-motion"));
assert.ok(singleMic.includes("getFloatTimeDomainData") && !singleMic.includes("Math.sin(phase)"));
console.log("PASS: real spectrum measurement, source isolation, silence and throttling");

test("the Electron HUD relocates an existing panel after unplug and clamps it after resize", () => {
  const handles = new Map(), windows = [], shortcuts = new Map();
  let ready, primary = 1, cursor = { x: 0, y: 0 }, dragTick = null;
  let listed = [{ id: 2, bounds: { x: -1600, y: -200, width: 1600, height: 900 } },
    { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }];
  class Window extends EventEmitter {
    constructor(opts) {
      super();
      this.bounds = { x: opts.x, y: opts.y, width: opts.width, height: opts.height };
      this.focusable = opts.focusable;
      this.focused = false;
      this.blurs = 0;
      this.sceneSends = 0;
      this.webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler() {}, send: (channel, data) => { this.last = data; if (channel === "aura-hud-scene") this.sceneSends++; }, isDestroyed: () => this.dead === true,
      });
      windows.push(this);
    }
    getBounds() { return this.bounds; }
    setBounds(bounds) { this.bounds = bounds; }
    isDestroyed() { return this.dead === true; }
    setContentProtection() {}
    setIgnoreMouseEvents(ignore) { this.ignores = ignore; }
    setAlwaysOnTop() {}
    loadURL() {}
    showInactive() {}
    isFocused() { return this.focused; }
    focus() {
      assert.equal(this.focusable, true, "overlay becomes focusable before requesting focus");
      for (const w of windows) w.focused = w === this;
    }
    blur() {
      assert.ok(windows.every(win => win.isDestroyed() || !win.focusable), "all overlays reject focus before blur");
      this.focused = false; this.blurs++;
    }
    setFocusable(value) { this.focusable = value; }
    close() { this.dead = true; this.emit("closed"); }
  }
  const screen = Object.assign(new EventEmitter(), {
    getAllDisplays: () => [...listed], getPrimaryDisplay: () => listed.find(d => d.id === primary),
    getCursorScreenPoint: () => cursor,
    getDisplayNearestPoint: () => listed.find(d => cursor.x >= d.bounds.x && cursor.x < d.bounds.x + d.bounds.width),
  });
  const app = Object.assign(new EventEmitter(), { whenReady: () => ({ then: fn => { ready = fn; } }) });
  const electron = {
    app, BrowserWindow: Window, ipcMain: { handle: (name, fn) => handles.set(name, fn) },
    nativeImage: { createEmpty() {} }, Tray: class { setToolTip() {} setContextMenu() {} },
    Menu: { buildFromTemplate() {} },
    globalShortcut: { register: (name, fn) => shortcuts.set(name, fn) }, screen,
  };
  const require = createRequire(import.meta.url);
  runInNewContext(main, {
    require: name => name === "electron" ? electron : name === "child_process"
      ? { spawn: () => assert.fail("HUD started a backend") } : require(name),
    process: { platform: "win32", env: { AURA_HUD_MODE: "1" } }, __dirname: ".",
    setInterval: fn => { dragTick = fn; return 1; }, clearInterval: () => { dragTick = null; },
  });
  ready();
  const [left, right] = windows;
  assert.ok(windows.every(win => !win.focusable && !win.focused && win.ignores), "first paint is mouse and keyboard passive");
  const call = (name, w, ...args) => handles.get("aura-hud-" + name)({ sender: w.webContents }, ...args);
  let turn = 0;
  const newTicket = () => "12345678-1234-4abc-8abc-" + String(++turn).padStart(12, "0");
  const regions = [{ label: "Pencere", source: "model_estimate", verified: false, x: .1, y: .1, width: .3, height: .3 }];
  const revision = call("get-scene", right).displayRevision;
  assert.equal(call("set-regions", left, regions, revision), false);
  assert.equal(call("set-regions", right, regions, revision), true);
  assert.equal(call("get-scene", right).regions[0].label, "Pencere");
  screen.emit("display-metrics-changed");
  assert.equal(call("get-scene", right).regions.length, 1, "an unchanged primary keeps the marker");
  const panelId = call("publish-panel", right, { title: "Mavi ev" });
  let first = call("get-scene", left).panels[0];
  assert.equal(first.id, panelId);
  assert.ok(first.x < 0 && first.y >= -192);
  assert.equal(call("get-scene", right).panels.length, 0);
  assert.equal(call("dismiss-panel", left, panelId), false, "click-through panel cannot be dismissed");
  assert.equal(call("move-panel", left, panelId, 1), false, "passive scene cannot transfer panels");
  assert.equal(call("nudge-panel", left, panelId, "right"), "unavailable", "passive scene cannot reposition panels");
  shortcuts.get("Control+Alt+H")();
  assert.equal(left.focusable, true);
  assert.equal(right.isFocused(), true, "explicit shortcut can focus the primary HUD");
  assert.equal(call("dismiss-panel", right, panelId), false, "owner window cannot dismiss another display's panel");
  assert.equal(call("drag-start", right, panelId, newTicket()), false);
  const position = () => {
    const panel = call("get-scene", left).panels[0];
    return [panel.x, panel.y, panel.displayId];
  };
  const initialPosition = position();
  assert.equal(call("nudge-panel", right, panelId, "right"), "unavailable", "cannot reposition a foreign panel");
  assert.equal(call("nudge-panel", left, panelId, ["right"]), "unavailable", "cannot coerce a forged direction");
  assert.equal(call("nudge-panel", left, panelId, "__proto__"), "unavailable");
  assert.deepEqual(position(), initialPosition);
  assert.equal(call("nudge-panel", left, panelId, "right"), "moved");
  assert.equal(call("nudge-panel", left, panelId, "up"), "moved");
  assert.deepEqual(position(), [initialPosition[0] + 24, initialPosition[1] - 24, 2]);
  assert.equal(call("nudge-panel", left, panelId, "left"), "moved");
  assert.equal(call("nudge-panel", left, panelId, "down"), "moved");
  assert.deepEqual(position(), initialPosition);
  cursor = { x: first.x + 5, y: first.y + 5 };
  const oldTicket = newTicket();
  assert.equal(call("drag-start", left, panelId, oldTicket), true);
  assert.equal(call("nudge-panel", left, panelId, "left"), "unavailable", "cannot interfere with pointer drag");
  const counts = () => windows.map(win => win.sceneSends);
  const initialCounts = counts();
  for (let tick = 0; tick < 32; tick++) dragTick();
  assert.deepEqual(counts(), initialCounts, "stationary pointer sends no scene snapshots");
  listed.push({ id: 4, bounds: { x: 1920, y: 0, width: 800, height: 600 } });
  // Simulate topology outside this drag; a real display change stops the old drag.
  screen.emit("display-added");
  const third = windows.at(-1);
  first = call("get-scene", left).panels[0];
  cursor = { x: first.x + 5, y: first.y + 5 };
  const crossTicket = newTicket();
  assert.equal(call("drag-start", left, panelId, crossTicket), true);
  assert.equal(call("drag-end", left, oldTicket, true), false, "an older release cannot retire a fresh drag");
  assert.equal(call("drag-end", right, crossTicket, true), false, "another HUD window cannot retire a drag");
  assert.equal(call("drag-start", left, panelId, "not-a-ticket"), false);
  const oneScreen = counts();
  cursor = { x: first.x + 20, y: first.y + 20 };
  dragTick();
  assert.deepEqual(counts(), [oneScreen[0] + 1, oneScreen[1], oneScreen[2]], "same-screen move updates only that screen");
  const crossScreen = counts();
  cursor = { x: 200, y: 180 };
  dragTick();
  assert.deepEqual(counts(), [crossScreen[0] + 1, crossScreen[1] + 1, crossScreen[2]], "cross-screen move updates origin and destination only");
  assert.equal(left.last.panels.some(panel => panel.id === panelId), false);
  assert.equal(right.last.panels.some(panel => panel.id === panelId), true);
  assert.equal(third.last.panels.some(panel => panel.id === panelId), false);
  // Return to the left screen to test removal of the actively dragged display.
  cursor = { x: -12, y: 685 };
  dragTick();
  first = call("get-scene", left).panels[0];
  assert.ok(first.x + 320 <= -8 && first.y + 145 <= 692);

  const clampedCounts = counts();
  cursor = { x: -5, y: 689 };
  for (let tick = 0; tick < 32; tick++) dragTick();
  assert.deepEqual(counts(), clampedCounts, "movement against an already clamped edge sends no snapshots");

  listed = [{ id: 1, bounds: { x: 0, y: 0, width: 640, height: 420 } }];
  screen.emit("display-removed");
  assert.equal(call("get-scene", right).regions.length, 0);
  assert.equal(call("get-scene", right).regionsOutdated, true);
  assert.equal(call("set-regions", right, regions, revision), false, "late result cannot redraw old positions");
  assert.equal(call("set-regions", right, regions, call("get-scene", right).displayRevision), true);
  assert.equal(call("get-scene", right).regionsOutdated, false);
  assert.equal(left.isDestroyed(), true);
  assert.equal(dragTick, null);
  const recovered = call("get-scene", right).panels[0];
  assert.equal(recovered.id, panelId);
  assert.equal(recovered.displayId, 1);
  assert.equal(recovered.title, "Mavi ev");
  assert.ok(recovered.x >= 8 && recovered.x + 210 <= 632);
  assert.ok(recovered.y >= 8 && recovered.y + 145 <= 412);

  listed = [{ id: 1, bounds: { x: -420, y: 100, width: 420, height: 290 } },
    { id: 3, bounds: { x: 0, y: 0, width: 820, height: 620 } }];
  screen.emit("display-metrics-changed");
  const moved = call("get-scene", right).panels[0];
  assert.equal(moved.id, panelId);
  assert.ok(moved.x >= -412 && moved.x + 210 <= -8);
  assert.ok(moved.y >= 108 && moved.y + 145 <= 382);
  assert.equal(call("get-scene", right).regions.length, 0);
  assert.equal(call("get-scene", right).regionsOutdated, true);
  const changed = call("get-scene", right).displayRevision;
  assert.equal(call("set-regions", right, regions, changed), true);
  listed[0] = { ...listed[0], scaleFactor: 1.25 };
  screen.emit("display-metrics-changed");
  assert.equal(call("get-scene", right).regions.length, 0, "scale change also invalidates existing markers");
  assert.equal(call("set-regions", right, regions, changed), false);
  const scaleRevision = call("get-scene", right).displayRevision;
  assert.equal(call("set-regions", right, regions, scaleRevision), true);
  // A left and bottom work-area reservation uses screen DIP, not viewport-relative pixels.
  listed[0] = { ...listed[0], workArea: { x: -380, y: 120, width: 380, height: 220 } };
  screen.emit("display-metrics-changed");
  const taskbarScene = call("get-scene", right);
  assert.equal(taskbarScene.displayRevision, scaleRevision, "work area alone does not remap screen findings");
  assert.equal(taskbarScene.regions.length, 1);
  assert.equal(taskbarScene.workArea.x, -380);
  assert.equal(right.getBounds().x, -420, "overlay still covers full primary display");
  assert.ok(taskbarScene.panels[0].x >= -372);
  assert.ok(taskbarScene.panels[0].y + 145 <= 332);
  cursor = { x: taskbarScene.panels[0].x + 5, y: taskbarScene.panels[0].y + 5 };
  const workAreaTicket = newTicket();
  assert.equal(call("drag-start", right, panelId, workAreaTicket), true);
  cursor = { x: -419, y: 388 };
  assert.equal(call("drag-end", right, workAreaTicket, true), true, "final pointer-up position is committed even before the next timer tick");
  assert.equal(dragTick, null);
  assert.equal(call("get-scene", right).panels[0].x, -372);
  assert.equal(call("get-scene", right).panels[0].y, 187);
  assert.equal(call("drag-end", right, workAreaTicket, true), false);
  const clampedScene = right.last;
  assert.equal(call("nudge-panel", right, panelId, "left"), "edge");
  assert.equal(call("nudge-panel", right, panelId, "down"), "edge");
  assert.equal(right.last, clampedScene, "no broadcast for clamped no-op");
  assert.equal(call("nudge-panel", right, panelId, "up"), "moved");
  assert.equal(right.last.panels[0].y, 163, "uses current work-area in screen coordinates");
  assert.equal(call("nudge-panel", right, panelId, "down"), "moved");
  const newPanel = call("publish-panel", right, { title: "Hazır çalışma" });
  // New managed placements on this topology cannot enter the primary work-area gutter.
  const newlyPlaced = windows.flatMap(win => win.isDestroyed() ? [] : [...call("get-scene", win).panels])
    .find(panel => panel.id === newPanel);
  assert.equal(newlyPlaced.displayId, 3);
  assert.ok(newlyPlaced.x >= 8);
  const targetWindow = windows.at(-1);
  listed[1] = { ...listed[1], workArea: { x: 25, y: 30, width: 795, height: 535 } };
  screen.emit("display-metrics-changed");
  assert.equal(call("get-scene", right).displayNumber, 1);
  assert.deepEqual(call("get-scene", right).otherDisplays.map(d => [d.id, d.number, d.primary]).flat().join(":"), "3:2:false");
  assert.deepEqual(call("get-scene", targetWindow).otherDisplays.map(d => [d.id, d.number, d.primary]).flat().join(":"), "1:1:true");
  assert.equal(call("move-panel", targetWindow, panelId, 1), false, "a different window cannot move that panel");
  assert.equal(call("move-panel", right, panelId, 999), false, "detached target denied");
  assert.equal(call("move-panel", right, panelId, 1), false, "same target denied");
  assert.equal(call("move-panel", right, panelId, "3"), false, "typed target only");
  assert.equal(call("move-panel", right, panelId, 3), true);
  assert.equal(call("get-scene", right).panels.length, 0);
  const transferred = call("get-scene", targetWindow).panels.find(p => p.id === panelId);
  assert.equal(transferred.title, "Mavi ev");
  assert.equal(transferred.displayId, 3);
  assert.equal(transferred.x, 33);
  assert.equal(transferred.y, 97);
  assert.equal(call("move-panel", right, panelId, 3), false, "stale source denied");
  assert.equal(call("move-panel", targetWindow, panelId, 1), true);
  assert.equal(call("get-scene", right).panels[0].x, -372);
  assert.equal(windows.at(-1).ignores, false, "new monitor retains current interaction mode");
  assert.equal(call("dismiss-panel", right, panelId), true);
  assert.equal(call("get-scene", right).panels.length, 0);
  assert.equal(call("dismiss-panel", right, panelId), false, "an old control cannot close an absent panel");
  const liveModel = call("publish-panel", right, { title: "Mavi ev sahnesi", kind: "hologram" });
  assert.equal(call("move-panel", right, liveModel, 3), false, "a live 3D model must not be remounted by the explicit action");
  assert.equal(call("nudge-panel", right, liveModel, "left"), "moved", "same-window nudge retains the model");
  assert.equal(call("get-scene", right).panels.find(p => p.id === liveModel).kind, "hologram");
  const game = call("publish-panel", right, { title: "Asteroit oyunu", kind: "game" });
  for (const id of [liveModel, game]) {
    const current = windows.find(win => !win.isDestroyed()
      && call("get-scene", win).panels.some(panel => panel.id === id));
    const other = current === right ? targetWindow : right;
    const originScene = call("get-scene", current);
    const before = originScene.panels.find(panel => panel.id === id);
    const destination = call("get-scene", other);
    const otherTraffic = other.sceneSends;
    cursor = { x: before.x + 5, y: before.y + 5 };
    const liveTicket = newTicket();
    assert.equal(call("drag-start", current, id, liveTicket), true);
    cursor = { x: destination.bounds.x + 60, y: destination.bounds.y + 60 };
    dragTick();
    const after = call("get-scene", current).panels.find(panel => panel.id === id);
    assert.equal(after?.displayId, originScene.displayId, "a live renderer survives dragging across a screen edge");
    assert.ok(after.x >= originScene.workArea.x + 8, "position clamps to current screen");
    assert.equal(call("get-scene", other).panels.some(panel => panel.id === id), false);
    assert.equal(other.sceneSends, otherTraffic, "no remount or scene update on unrelated display");
    current.webContents.emit("render-process-gone");
    assert.equal(dragTick, null, "loss of the source renderer stops native polling");
    assert.equal(call("drag-end", current, liveTicket, false), false);
    cursor = { x: after.x + 5, y: after.y + 5 };
    const next = newTicket();
    assert.equal(call("drag-start", current, id, next), true);
    other.emit("blur");
    assert.equal(typeof dragTick, "function", "blur on a different window must not stop this drag");
    current.emit("blur");
    assert.equal(dragTick, null, "loss of source window focus stops native polling");
  }
  assert.equal(call("nudge-panel", right, panelId, "right"), "unavailable", "removed panel cannot move");
  assert.equal(targetWindow.focusable, true, "new monitor inherits active focusability");
  targetWindow.focus();
  assert.equal(targetWindow.isFocused(), true);
  assert.equal(call("set-interactive", right, false), false, "existing UI close action enters passive mode");
  assert.equal(targetWindow.blurs, 1, "the focused secondary yields keyboard focus");
  assert.ok([right, targetWindow].every(win => !win.focusable && !win.focused && win.ignores));
  shortcuts.get("Control+Alt+H")();
  assert.equal(right.isFocused(), true);
  shortcuts.get("Control+Alt+H")();
  assert.equal(right.blurs, 1, "shortcut also releases current focus");
  assert.equal(windows.at(-1).ignores, true);
});

assert.match(hud, /scene\?\.interactive \? " is-interactive" : ""/);
assert.match(css, /\.hud-float\.is-interactive\{pointer-events:auto\}/);

assert.match(css, /\.hud-float\.is-interactive:focus-within\{z-index:21\}/);

test("HUD preload forwards only the required positioning and drag IPC arguments", () => {
  const calls = [];
  let bridge;
  runInNewContext(preload, { require: name => {
    assert.equal(name, "electron");
    return { contextBridge: { exposeInMainWorld(key, api) { assert.equal(key, "auraDesktop"); bridge = api; } },
      ipcRenderer: { invoke: (...args) => { calls.push(args); return "moved"; } } };
  } });
  assert.equal(bridge.hudNudgePanel("fixture-id", "right"), "moved");
  assert.equal(bridge.hudDragStart("fixture-id", "fixture-ticket"), "moved");
  assert.equal(bridge.hudDragEnd("fixture-ticket", false), "moved");
  assert.deepEqual(calls, [
    ["aura-hud-nudge-panel", "fixture-id", "right"],
    ["aura-hud-drag-start", "fixture-id", "fixture-ticket"],
    ["aura-hud-drag-end", "fixture-ticket", false],
  ]);
});
