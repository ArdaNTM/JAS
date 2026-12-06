// Windows CI source-level invariants; Electron native rendering is a local smoke test.
import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { settleHudDismissal } from "../src/components/hudPanelFocus.ts";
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
assert.ok(hud.includes("WIKIMEDIA COMMONS") && hud.includes("hud-media"), "Real licensed media surface missing");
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
      this.webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler() {}, send: (_, data) => { this.last = data; }, isDestroyed: () => this.dead === true,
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
    focus() {}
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
    process: { env: { AURA_HUD_MODE: "1" } }, __dirname: ".",
    setInterval: fn => { dragTick = fn; return 1; }, clearInterval: () => { dragTick = null; },
  });
  ready();
  const [left, right] = windows;
  const call = (name, w, ...args) => handles.get("aura-hud-" + name)({ sender: w.webContents }, ...args);
  const leftScene = call("get-scene", left), rightScene = call("get-scene", right);
  assert.equal(leftScene.displayPosition.index, 1);
  assert.equal(leftScene.displayPosition.total, 2);
  assert.equal(leftScene.primary, false);
  assert.equal(rightScene.displayPosition.index, 2);
  assert.equal(rightScene.displayPosition.total, 2);
  assert.equal(rightScene.primary, true);
  const synthetic = [{ verified: false, source: "model_estimate", label: "Deneme nesnesi",
    x: .1, y: .2, width: .3, height: .4 }];
  const captureRevision = call("get-scene", right).screenRevision;
  assert.equal(Number.isSafeInteger(captureRevision), true);
  assert.equal(call("set-regions", left, synthetic, captureRevision), false);
  assert.equal(call("set-regions", right, synthetic), false);
  assert.equal(call("set-regions", right, synthetic, captureRevision), true);
  assert.equal(right.last.regions.length, 1);
  assert.equal(left.last.regions.length, 0);
  assert.equal(left.last.screenRevision, null);
  const screensForCapture = listed;
  // Moving the secondary monitor updates ranks but does not invalidate the untouched primary's frame.
  listed = [{ ...listed[0], bounds: { ...listed[0].bounds, x: 1920 } }, listed[1]];
  screen.emit("display-metrics-changed");
  assert.equal(right.last.displayPosition.index, 1);
  assert.equal(left.last.displayPosition.index, 2);
  assert.equal(right.last.screenRevision, captureRevision);
  assert.equal(right.last.regions.length, 1);
  assert.equal(call("set-regions", left, synthetic, captureRevision), false);
  listed = screensForCapture;
  listed = [{ ...listed[0], scaleFactor: 1.5 }, listed[1]];
  screen.emit("display-metrics-changed");
  assert.equal(right.last.screenRevision, captureRevision);
  assert.equal(right.last.regions.length, 1);
  listed = [{ ...listed[0], scaleFactor: 1.5 }, { ...listed[1], scaleFactor: 1.25 }];
  screen.emit("display-metrics-changed");
  assert.notEqual(right.last.screenRevision, captureRevision);
  assert.equal(right.last.regions.length, 0);
  assert.equal(call("set-regions", right, synthetic, captureRevision), false);
  const resumedRevision = right.last.screenRevision;
  assert.equal(call("set-regions", right, synthetic, resumedRevision), true);
  primary = 2;
  screen.emit("display-metrics-changed");
  assert.equal(left.last.displayPosition.index, 1);
  assert.equal(left.last.primary, true);
  assert.equal(right.last.displayPosition.index, 2);
  assert.equal(right.last.primary, false);
  assert.equal(right.last.screenRevision, null);
  assert.equal(left.last.regions.length, 0);
  assert.equal(right.last.regions.length, 0);
  assert.equal(call("set-regions", right, synthetic, resumedRevision), false);
  primary = 1;
  listed = screensForCapture;
  screen.emit("display-metrics-changed");
  assert.notEqual(right.last.screenRevision, captureRevision);
  assert.equal(call("set-regions", right, synthetic, captureRevision), false);
  const panelId = call("publish-panel", right, { title: "Mavi ev" });
  let first = call("get-scene", left).panels[0];
  assert.equal(first.id, panelId);
  assert.ok(first.x < 0 && first.y >= -192);
  assert.equal(call("get-scene", right).panels.length, 0);
  assert.equal(call("nudge-panel", left, panelId, "right", false), "unavailable");
  assert.equal(call("panel-placement", left, panelId, "reset"), "unavailable");
  const transferTopology = win => call("get-scene", win).placementTopology;
  const transfer = (win, target, revision) => call("transfer-panel", win, panelId, target, revision);
  const oldLayout = transferTopology(left);
  assert.deepEqual(JSON.parse(JSON.stringify(oldLayout.targets)), [{ id: 1, index: 2, total: 2, primary: true }]);
  assert.equal(transfer(left, 1, oldLayout.revision), "unavailable"); // click-through
  shortcuts.get("Control+Alt+H")();
  const preTransferScreens = listed;
  listed = [listed[0], { ...listed[1], scaleFactor: 1.5 }];
  assert.equal(transfer(left, 1, oldLayout.revision), "stale"); // native event has not arrived
  listed = preTransferScreens;
  screen.emit("display-metrics-changed");
  assert.equal(transfer(right, 2, transferTopology(right).revision), "unavailable"); // non-owner
  assert.equal(transfer(left, 99, transferTopology(left).revision), "unavailable");
  assert.equal(transfer(left, 2, transferTopology(left).revision), "unavailable");
  assert.equal(call("drag-start", left, panelId), true);
  assert.equal(transfer(left, 1, transferTopology(left).revision), "unavailable");
  assert.equal(call("drag-end", left), true);
  assert.equal(call("nudge-panel", left, panelId, "right", false), "moved");
  assert.equal(transfer(left, 1, transferTopology(left).revision), "moved");
  assert.equal(call("get-scene", left).panels.length, 0);
  assert.equal(call("get-scene", right).panels[0].id, panelId);
  assert.equal(call("get-scene", right).panels[0].canUndoPlacement, false);
  assert.equal(transfer(right, 2, transferTopology(right).revision), "moved");
  assert.equal(call("get-scene", left).panels[0].x, first.x);
  assert.equal(call("get-scene", left).panels[0].y, first.y);
  assert.equal(call("drag-start", right, panelId), false);
  assert.equal(call("nudge-panel", right, panelId, "right", false), "unavailable");
  assert.equal(call("nudge-panel", left, panelId, "prototype", false), "unavailable");
  assert.equal(call("nudge-panel", left, panelId, "right", 999), "unavailable");
  const original = { x: first.x, y: first.y };
  assert.equal(call("nudge-panel", left, panelId, "right", false), "moved");
  assert.equal(call("nudge-panel", left, panelId, "up", true), "moved");
  first = call("get-scene", left).panels[0];
  assert.equal(first.x, original.x + 32);
  assert.equal(first.y, original.y - 8);
  assert.equal(first.displayId, 2);
  assert.equal(left.last.panels[0].x, first.x);
  assert.equal(call("panel-placement", right, panelId, "reset"), "unavailable");
  assert.equal(handles.get("aura-hud-panel-placement")({ sender: {} }, panelId, "reset"), "unavailable");
  assert.equal(call("panel-placement", left, panelId, "open"), "unavailable");
  assert.equal(call("panel-placement", right, panelId, "undo"), "unavailable");
  assert.equal(first.canUndoPlacement, true);
  assert.equal(call("panel-placement", left, panelId, "undo"), "changed");
  assert.deepEqual({ x: left.last.panels[0].x, y: left.last.panels[0].y }, { x: original.x + 32, y: original.y });
  assert.equal(call("panel-placement", left, panelId, "undo"), "unavailable");
  assert.equal(call("nudge-panel", left, panelId, "up", true), "moved");
  const displaced = { x: first.x, y: first.y };
  assert.equal(call("panel-placement", left, panelId, "reset"), "changed");
  assert.deepEqual({ x: left.last.panels[0].x, y: left.last.panels[0].y }, original);
  assert.equal(left.last.panels[0].canUndoPlacement, true);
  assert.equal(left.last.panels[0].displayId, 2);
  const screensBefore = listed;
  // A change elsewhere must not discard this monitor's undo.
  listed = [screensBefore[0], { ...screensBefore[1], bounds: { ...screensBefore[1].bounds, width: 1800 } }];
  screen.emit("display-metrics-changed");
  assert.equal(call("get-scene", left).panels[0].canUndoPlacement, true);
  // A monitor's DIP origin may shift even when its usable local space is unchanged.
  listed = [{ ...screensBefore[0], bounds: { ...screensBefore[0].bounds, x: -1800, y: -230 } }, screensBefore[1]];
  screen.emit("display-metrics-changed");
  assert.deepEqual({ x: left.last.panels[0].x, y: left.last.panels[0].y }, { x: original.x - 200, y: original.y - 30 });
  assert.equal(left.last.panels[0].canUndoPlacement, true);
  assert.equal(call("panel-placement", left, panelId, "reset"), "unchanged");
  assert.equal(call("panel-placement", left, panelId, "undo"), "changed");
  assert.deepEqual({ x: left.last.panels[0].x, y: left.last.panels[0].y }, { x: displaced.x - 200, y: displaced.y - 30 });
  listed = screensBefore;
  screen.emit("display-metrics-changed");
  assert.deepEqual({ x: left.last.panels[0].x, y: left.last.panels[0].y }, displaced);
  assert.equal(left.last.panels[0].canUndoPlacement, false);
  assert.equal(call("panel-placement", left, panelId, "reset"), "changed");
  assert.equal(call("nudge-panel", left, panelId, "right", false), "moved");
  assert.equal(call("panel-placement", left, panelId, "undo"), "changed");
  assert.deepEqual({ x: left.last.panels[0].x, y: left.last.panels[0].y }, original);

  // A same-display drag restores its starting point, not the last sampled frame.
  cursor = { x: original.x + 5, y: original.y + 5 };
  assert.equal(call("drag-start", left, panelId), true);
  cursor = { x: cursor.x + 120, y: cursor.y + 30 };
  dragTick();
  cursor = { x: cursor.x + 120, y: cursor.y + 30 };
  dragTick();
  assert.equal(call("panel-placement", left, panelId, "undo"), "unavailable");
  assert.equal(call("drag-end", left), true);
  assert.equal(left.last.panels[0].canUndoPlacement, true);
  assert.equal(call("panel-placement", left, panelId, "undo"), "changed");
  assert.deepEqual({ x: left.last.panels[0].x, y: left.last.panels[0].y }, original);
  assert.equal(call("panel-placement", left, panelId, "undo"), "unavailable");

  // A drag that returns without a net move preserves the preceding nudge.
  assert.equal(call("nudge-panel", left, panelId, "right", false), "moved");
  const noMoveStart = { x: original.x + 37, y: original.y + 5 };
  cursor = noMoveStart;
  assert.equal(call("drag-start", left, panelId), true);
  cursor = { x: cursor.x + 120, y: cursor.y + 30 };
  dragTick();
  cursor = noMoveStart;
  dragTick();
  assert.equal(call("drag-end", left), true);
  assert.equal(call("panel-placement", left, panelId, "undo"), "changed");
  assert.deepEqual({ x: left.last.panels[0].x, y: left.last.panels[0].y }, original);

  // Visiting the other monitor and coming back must not restore cross-display undo.
  cursor = { x: original.x + 5, y: original.y + 5 };
  const dragOrigin = cursor;
  assert.equal(call("drag-start", left, panelId), true);
  cursor = { x: 120, y: 180 };
  dragTick();
  cursor = dragOrigin;
  dragTick();
  assert.equal(call("drag-end", left), true);
  assert.equal(call("panel-placement", left, panelId, "undo"), "unavailable");
  for (let tries = 0; tries < 55; tries++) call("nudge-panel", left, panelId, "left", false);
  assert.equal(call("nudge-panel", left, panelId, "left", false), "edge");
  assert.equal(call("get-scene", left).panels[0].x, -1592);
  cursor = { x: first.x + 5, y: first.y + 5 };
  assert.equal(call("drag-start", left, panelId), true);
  assert.equal(call("panel-placement", left, panelId, "reset"), "unavailable");
  assert.equal(call("nudge-panel", left, panelId, "right", false), "unavailable");
  cursor = { x: -12, y: 685 };
  dragTick();
  first = call("get-scene", left).panels[0];
  assert.ok(first.x + 320 <= -8 && first.y + 145 <= 692);
  assert.equal(call("drag-end", right), false);
  assert.ok(dragTick);

  cursor = { x: 120, y: 180 };
  dragTick();
  assert.equal(call("get-scene", left).panels.length, 0);
  assert.equal(call("get-scene", right).panels[0].id, panelId);
  assert.equal(call("drag-start", right, panelId), false);
  assert.equal(call("drag-end", right), false);
  assert.ok(dragTick);
  assert.equal(call("drag-end", left), true);
  assert.equal(dragTick, null);
  assert.equal(call("drag-end", left), false);
  assert.equal(call("panel-placement", right, panelId, "undo"), "unavailable");

  // The receiving window can then initiate its own drag, and losing a
  // display still stops the timer and recovers the same panel.
  assert.equal(call("drag-start", right, panelId), true);
  cursor = { x: -220, y: 325 };
  dragTick();
  assert.equal(call("get-scene", left).panels[0].id, panelId);
  assert.equal(call("drag-end", right), true);
  assert.equal(call("drag-start", left, panelId), true);
  cursor = { x: 120, y: 180 };
  dragTick();
  assert.equal(call("get-scene", right).panels[0].id, panelId);

  // The initiating monitor can be removed after the panel is already elsewhere.
  const [leftDisplay, rightDisplay] = listed;
  listed = [rightDisplay];
  screen.emit("display-removed");
  assert.equal(right.last.displayPosition.index, 1);
  assert.equal(right.last.displayPosition.total, 1);
  assert.equal(right.last.primary, true);
  assert.equal(left.isDestroyed(), true);
  assert.equal(dragTick, null);
  assert.equal(call("drag-end", left), false);
  assert.equal(call("get-scene", right).panels[0].id, panelId);

  listed = [leftDisplay, rightDisplay];
  screen.emit("display-added");
  const restoredLeft = windows.at(-1);
  assert.equal(call("drag-start", right, panelId), true);
  cursor = { x: -220, y: 325 };
  dragTick();
  assert.equal(call("get-scene", restoredLeft).panels[0].id, panelId);
  listed = [{ id: 1, bounds: { x: 0, y: 0, width: 640, height: 420 } }];
  screen.emit("display-removed");
  assert.equal(restoredLeft.isDestroyed(), true);
  assert.equal(dragTick, null);
  const recovered = call("get-scene", right).panels[0];
  assert.equal(recovered.id, panelId);
  assert.equal(recovered.displayId, 1);
  assert.equal(recovered.canUndoPlacement, false);
  assert.equal(recovered.title, "Mavi ev");
  assert.ok(recovered.x >= 8 && recovered.x + 210 <= 632);
  assert.ok(recovered.y >= 8 && recovered.y + 145 <= 412);

  assert.equal(call("panel-placement", right, panelId, "reset"), "changed");
  assert.equal(right.last.panels[0].displayId, 1);
  assert.equal(right.last.panels[0].x, 26);
  assert.equal(right.last.panels[0].y, 76);

  listed = [{ id: 1, bounds: { x: -420, y: 100, width: 420, height: 290 } },
    { id: 3, bounds: { x: 0, y: 0, width: 820, height: 620 } }];
  screen.emit("display-metrics-changed");
  const moved = call("get-scene", right).panels[0];
  assert.equal(moved.id, panelId);
  assert.equal(moved.canUndoPlacement, true);
  assert.ok(moved.x >= -412 && moved.x + 210 <= -8);
  assert.ok(moved.y >= 108 && moved.y + 145 <= 382);
  assert.equal(call("panel-placement", right, panelId, "undo"), "changed");
  const restored = call("get-scene", right).panels[0];
  assert.ok(restored.x >= -412 && restored.x + 210 <= -8);
  assert.ok(restored.y >= 108 && restored.y + 145 <= 382);
  assert.equal(restored.canUndoPlacement, false);
  assert.equal(windows.at(-1).ignores, false, "new monitor retains current interaction mode");
  assert.equal(call("panel-placement", right, panelId, "reset"), "changed");
  assert.equal(right.last.panels[0].canUndoPlacement, true);
  // A tiny display can collapse both placements to the same legal coordinate.
  const large = listed;
  listed = [{ ...large[0], bounds: { ...large[0].bounds, width: 226, height: 161 } }, large[1]];
  screen.emit("display-metrics-changed");
  assert.equal(right.last.panels[0].canUndoPlacement, false);
  assert.equal(call("panel-placement", right, panelId, "undo"), "unavailable");
  listed = large;
  screen.emit("display-metrics-changed");

  // Exercise the real Electron handler with controlled displays, then feed its
  // actual pushed scene and acknowledgement through the renderer's focus gate.
  const calls = [];
  const attempt = { panelId, displayId: moved.displayId, phase: "pending", recoverFocus: true };
  const focus = { stillInWindow: true, viewportHasFocus: true,
    navigator: null, empty: { isConnected: true, focus: options => calls.push(options) } };
  assert.equal(call("dismiss-panel", right, panelId), true);
  assert.equal(right.last.panels.length, 0);
  assert.equal(settleHudDismissal(attempt, right.last, focus), "waiting");
  assert.deepEqual(calls, []);
  assert.equal(settleHudDismissal({ ...attempt, phase: "confirmed" }, right.last, focus), "finished");
  assert.deepEqual(calls, [{ preventScroll: true }]);

  shortcuts.get("Control+Alt+H")();
  assert.equal(windows.at(-1).ignores, true);
});

assert.match(hud, /scene\?\.interactive \? " is-interactive" : ""/);
assert.match(css, /\.hud-float\.is-interactive\{pointer-events:auto\}/);

test("production preload exposes only the narrow keyboard panel movement arguments", async () => {
  const calls = [];
  let desktop;
  runInNewContext(preload, { require: () => ({
    contextBridge: { exposeInMainWorld: (name, value) => { assert.equal(name, "auraDesktop"); desktop = value; } },
    ipcRenderer: { invoke: (...args) => { calls.push(args); return Promise.resolve("moved"); } },
  }) });
  assert.equal(await desktop.hudNudgePanel("panel-id", "right", true), "moved");
  await desktop.hudTransferPanel("panel-id", 2, 9);
  await desktop.hudPanelPlacement("panel-id", "reset");
  await desktop.hudDismissPanel("panel-id");
  await desktop.hudSetRegions([], 7);
  assert.deepEqual(calls, [["aura-hud-nudge-panel", "panel-id", "right", true],
    ["aura-hud-transfer-panel", "panel-id", 2, 9], ["aura-hud-panel-placement", "panel-id", "reset"], ["aura-hud-dismiss-panel", "panel-id"],
    ["aura-hud-set-regions", [], 7]]);
});

test("renderer asks to show reticles on the initiating screen revision only and explains discarded results in Turkish", () => {
  const section = hud.slice(hud.indexOf("const readScreen = "), hud.indexOf("const showBriefing"));
  assert.match(section, /if \(!source\?\.primary \|\| source\.screenRevision == null \|\| !desktop\?\.hudSetRegions\) return;/);
  assert.match(section, /confirmed: true/);
  assert.match(section, /Ekran düzeni değişti; eski sonuç gösterilmedi/);
  assert.match(section, /if \(!sameScreen\(\) \|\| !await desktop\.hudSetRegions\(regions, source\.screenRevision\) \|\| !sameScreen\(\)\) \{\s*skipped\(\);\s*return;[\s\S]*?hudPublishPanel/);
});
