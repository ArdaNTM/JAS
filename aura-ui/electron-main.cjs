const {
  app,
  BrowserWindow,
  ipcMain,
  nativeImage,
  Tray,
  Menu,
  globalShortcut,
  screen,
} = require("electron");

const { spawn } = require("child_process");
const path = require("path");
const { randomUUID } = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const CORE = path.join(ROOT, "core");

let mainWindow = null;
let tray = null;
let backend = null;
let hudWindow = null; // Primary overlay; retained for compatibility
const hudWindows = new Map();
let hudInteractive = false;
let hudPanels = [];
const hudPanelPlacement = new WeakMap();
let hudRegions = [];
let hudRegionScreenKey = null;
let hudScreenRevision = 0;
let hudTopologyRevision = 0;
let hudTopologyKey = null;
let hudDrag = null;
let hudDragTimer = null;
let hudSequence = 0;
let hudDisplayBounds = new Map();
const RECOVERY_MODE = process.env.AURA_UI_RECOVERY === "1";
const HUD_MODE = !RECOVERY_MODE && process.env.AURA_HUD_MODE === "1";

function startBackend() {
  if (backend && !backend.killed) {
    return;
  }

  backend = spawn(
    process.platform === "win32" ? "uv.exe" : "uv",
    ["run", "python", "-m", "aura_core"],
    {
      cwd: CORE,
      env: {
        ...process.env,
        AURA_RESEARCH_MCP_TRANSPORT:
          process.env.AURA_RESEARCH_MCP_TRANSPORT || "stdio",
        AURA_RESEARCH_MCP_COMMAND:
          process.env.AURA_RESEARCH_MCP_COMMAND || "python",
        AURA_RESEARCH_MCP_ARGS:
          process.env.AURA_RESEARCH_MCP_ARGS ||
          path.join(
            CORE,
            "scripts",
            "local_research_mcp.py",
          ),
      },
      windowsHide: true,
      stdio: "ignore",
    },
  );

  backend.on("exit", () => {
    backend = null;
  });
}

function stopBackend() {
  if (!backend || backend.killed) {
    return;
  }

  try {
    backend.kill();
  } catch {
    // Process may already have exited.
  }

  backend = null;
}

function createRecoveryWindow() {
  mainWindow = new BrowserWindow({
    width: 820,
    height: 720,
    title: "AURA | Arayuz kurtarma",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", event => event.preventDefault());
  const built = process.env.AURA_DESKTOP_MODE === "production";
  mainWindow.loadFile(path.join(__dirname, built ? "dist" : "public", "recovery.html"));
  mainWindow.on("closed", () => {
    mainWindow = null;
    app.quit();
  });
}

function createWindow() {
  if (RECOVERY_MODE) return createRecoveryWindow();
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 680,
    title: "AURA",
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: true,
    autoHideMenuBar: true,

    webPreferences: {
      preload: path.join(
        __dirname,
        "electron-preload.cjs",
      ),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (
    process.env.AURA_DESKTOP_MODE ===
    "production"
  ) {
    mainWindow.loadFile(
      path.join(
        __dirname,
        "dist",
        "index.html",
      ),
    );
  } else {
    mainWindow.loadURL(
      "http://127.0.0.1:5173",
    );
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// One transparent window per physical display. A single giant virtual desktop
// window is unreliable with negative coordinates and mixed DPI scale factors.
// Presentation state, not permissions or model outputs, is shared in main.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const displays = () => screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y || a.id - b.id);
const owner = (event) => [...hudWindows.entries()].find(([, w]) =>
  !w.isDestroyed() && w.webContents === event.sender)?.[0] ?? null;

// Coordinates are Electron DIP, matching the overlay's CSS viewport, not physical pixels.
function fitHudPanel(x, y, bounds) {
  const horizontalInset = Math.min(8, Math.floor(bounds.width / 2));
  const verticalInset = Math.min(8, Math.floor(bounds.height / 2));
  const width = Math.min(bounds.width - 2 * horizontalInset, clamp(bounds.width * .20, 210, 328));
  const visibleHeight = Math.min(145, bounds.height - 2 * verticalInset);
  return {
    x: Math.round(clamp(x, bounds.x + horizontalInset, bounds.x + bounds.width - width - horizontalInset)),
    y: Math.round(clamp(y, bounds.y + verticalInset, bounds.y + bounds.height - visibleHeight - verticalInset)),
  };
}

function observeHudRegionScreen(primary) {
  const b = primary?.bounds;
  const key = b ? [primary.id, b.x, b.y, b.width, b.height, primary.scaleFactor, primary.rotation].join(":") : null;
  if (key !== hudRegionScreenKey) {
    hudRegionScreenKey = key;
    hudScreenRevision++;
    hudRegions = [];
  }
}

function observeHudTopology(ordered, primary) {
  const key = JSON.stringify([primary?.id ?? null, ordered.map(d => [
    d.id, d.bounds.x, d.bounds.y, d.bounds.width, d.bounds.height, d.scaleFactor, d.rotation,
  ])]);
  if (key !== hudTopologyKey) {
    hudTopologyKey = key;
    hudTopologyRevision++;
  }
}

function sceneFor(id) {
  const ordered = displays();
  const index = ordered.findIndex(display => display.id === id);
  const display = ordered[index];
  const systemPrimary = screen.getPrimaryDisplay();
  observeHudRegionScreen(systemPrimary);
  observeHudTopology(ordered, systemPrimary);
  const primary = Boolean(display) && id === systemPrimary?.id;
  return {
    displayId: id,
    displayPosition: display ? { index: index + 1, total: ordered.length } : null,
    primary,
    placementTopology: display ? { revision: hudTopologyRevision, targets: ordered.flatMap((d, index) =>
      d.id !== id && hudWindows.has(d.id) ? [{ id: d.id, index: index + 1, total: ordered.length, primary: d.id === systemPrimary?.id }] : []
    ) } : null,
    bounds: display?.bounds ?? null,
    interactive: hudInteractive,
    panels: hudPanels.filter(panel => panel.displayId === id).map(panel => ({
      ...panel, canUndoPlacement: Boolean(hudPanelPlacement.get(panel)?.previous),
    })),
    screenRevision: primary ? hudScreenRevision : null,
    regions: primary ? hudRegions : [],
  };
}
function broadcastScene() {
  for (const [id, win] of hudWindows) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send("aura-hud-scene", sceneFor(id));
    }
  }
}
function createHudForDisplay(display) {
  const bounds = display.bounds;
  const win = new BrowserWindow({
    x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
    frame: false, transparent: true, backgroundColor: "#00000000",
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
    resizable: false, show: false,
    webPreferences: {
      preload: path.join(__dirname, "electron-preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.setContentProtection(true);
  if (hudInteractive) win.setIgnoreMouseEvents(false);
  else win.setIgnoreMouseEvents(true, { forward: true });
  win.setAlwaysOnTop(true, "floating");
  const url = "http://127.0.0.1:5173/?auraHud=1";
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, target) => {
    if (target !== url) event.preventDefault();
  });
  win.webContents.on("did-finish-load", () => win.webContents.send("aura-hud-scene", sceneFor(display.id)));
  win.loadURL(url);
  win.once("ready-to-show", () => win.showInactive());
  win.on("closed", () => {
    hudWindows.delete(display.id);
    if (hudWindow === win) hudWindow = null;
  });
  return win;
}
function syncHudWindows() {
  stopHudDrag();
  // Invalidate a selection even when an unplug/replug recreates the same geometry.
  hudTopologyRevision++;
  const current = displays();
  const ids = new Set(current.map(d => d.id));
  for (const [id, win] of hudWindows) {
    if (!ids.has(id)) {
      hudWindows.delete(id);
      if (!win.isDestroyed()) win.close();
    }
  }
  for (const d of current) {
    const win = hudWindows.get(d.id);
    if (!win || win.isDestroyed()) {
      hudWindows.set(d.id, createHudForDisplay(d));
    } else {
      const b = d.bounds, now = win.getBounds();
      if (now.x !== b.x || now.y !== b.y || now.width !== b.width || now.height !== b.height) {
        win.setBounds(b);
      }
    }
  }
  if (!current.length) { hudWindow = null; observeHudRegionScreen(null); return; }
  const available = new Map(current.map(d => [d.id, d]));
  const primary = available.get(screen.getPrimaryDisplay().id) ?? current[0];
  hudWindow = hudWindows.get(primary.id) ?? null;
  for (const panel of hudPanels) {
    const before = hudDisplayBounds.get(panel.displayId);
    const target = available.get(panel.displayId) ?? primary;
    const bounds = target.bounds;
    const fitOnDisplay = point => fitHudPanel(bounds.x + (before ? point.x - before.x : 8),
      bounds.y + (before ? point.y - before.y : 8), bounds);
    const next = fitOnDisplay(panel);
    const placement = hudPanelPlacement.get(panel);
    // Keep an undo only on the same display and map it to the new DIP origin
    // and bounds just like the current position. Never undo onto another display.
    const previous = before && panel.displayId === target.id && placement.previous
      ? fitOnDisplay(placement.previous) : null;
    placement.previous = previous && (previous.x !== next.x || previous.y !== next.y) ? previous : null;
    Object.assign(panel, next, { displayId: target.id });
  }
  hudDisplayBounds = new Map(current.map(d => [d.id, { ...d.bounds }]));
  broadcastScene();
}
function createHudWindow() {
  syncHudWindows();
}

function setHudInteractive(enabled) {
  if (!hudWindows.size) return false;
  hudInteractive = Boolean(enabled);
  if (!hudInteractive) stopHudDrag();
  for (const win of hudWindows.values()) {
    if (!win.isDestroyed()) {
      win.setIgnoreMouseEvents(!hudInteractive, { forward: true });
      win.webContents.send("aura-hud-interactive", hudInteractive);
    }
  }
  if (hudInteractive) hudWindow?.focus();
  broadcastScene();
  return hudInteractive;
}
function toggleHudInteractive() {
  return setHudInteractive(!hudInteractive);
}
function slotHudPanel(slot, bounds) {
  const xSlots = [0.04, 0.60, 0.10, 0.56];
  const ySlots = [0.18, 0.15, 0.57, 0.59];
  return fitHudPanel(bounds.x + bounds.width * xSlots[slot], bounds.y + bounds.height * ySlots[slot], bounds);
}

function addHudPanel(body) {
  if (!body || typeof body !== "object" || typeof body.title !== "string" ||
      body.title.trim().length < 1 || body.title.length > 100) return null;
  const current = displays();
  if (!current.length) return null;
  const placement = current[hudSequence % current.length];
  const slot = Math.floor(hudSequence / current.length) % 4;
  hudSequence++;
  const panel = {
    id: randomUUID(),
    displayId: placement.id,
    ...slotHudPanel(slot, placement.bounds),
    title: body.title.slice(0, 100),
    kind: typeof body.kind === "string" ? body.kind.slice(0, 40) : "object",
    copy: typeof body.copy === "string" ? body.copy.slice(0, 4000) : "",
    media: null,
  };
  hudPanelPlacement.set(panel, { slot, previous: null });
  hudPanels.push(panel);
  hudPanels = hudPanels.slice(-9);
  broadcastScene();
  return panel.id;
}
function stopHudDrag() {
  hudDrag = null;
  if (hudDragTimer !== null) clearInterval(hudDragTimer);
  hudDragTimer = null;
}
function moveDraggedPanel() {
  if (!hudDrag) return;
  const drag = hudDrag;
  const panel = hudPanels.find(p => p.id === drag.id);
  if (!panel) return stopHudDrag();
  const cursor = screen.getCursorScreenPoint();
  const target = screen.getDisplayNearestPoint(cursor);
  if (!target) return;
  const next = fitHudPanel(cursor.x - drag.offsetX, cursor.y - drag.offsetY, target.bounds);
  if (next.x === panel.x && next.y === panel.y && target.id === panel.displayId) return;
  // A complete drag is one move. Crossing a display is never undoable here,
  // even when a later sample returns to the originating display.
  if (target.id !== drag.displayId) drag.crossedDisplay = true;
  hudPanelPlacement.get(panel).previous = drag.crossedDisplay ? null
    : next.x === drag.start.x && next.y === drag.start.y ? drag.previous : drag.start;
  Object.assign(panel, next, { displayId: target.id });
  broadcastScene();
}
function createTray() {
  tray = new Tray(
    nativeImage.createEmpty(),
  );

  tray.setToolTip(
    "AURA Autonomous Intelligence",
  );

  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(HUD_MODE ? [
        { label: "Katmanı göster", click: () => { createHudWindow(); for (const w of hudWindows.values()) w.showInactive(); } },
        { label: "Katmanı gizle", click: () => { for (const w of hudWindows.values()) w.hide(); } },
        { label: "Katman etkileşimini değiştir (Ctrl+Alt+H)", click: toggleHudInteractive },
        { type: "separator" },
      ] : []),
      {
        label: "Open AURA",
        click: () => {
          if (HUD_MODE) {
            createHudWindow();
            for (const w of hudWindows.values()) w.showInactive();
          } else {
            if (!mainWindow) createWindow();
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        type: "separator",
      },
      {
        label: "Quit AURA",
        click: () => {
          app.quit();
        },
      },
    ]),
  );
}

ipcMain.handle(
  "aura-window-minimize",
  () => {
    mainWindow?.minimize();
  },
);

ipcMain.handle(
  "aura-window-maximize",
  () => {
    if (!mainWindow) {
      return;
    }

    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  },
);

ipcMain.handle(
  "aura-window-close",
  () => {
    mainWindow?.hide();
  },
);

ipcMain.handle("aura-hud-set-interactive", (event, enabled) => {
  if (!HUD_MODE || owner(event) === null) return false;
  return setHudInteractive(enabled);
});
ipcMain.handle("aura-hud-get-scene", event =>
  HUD_MODE && owner(event) !== null ? sceneFor(owner(event)) : null);
ipcMain.handle("aura-hud-publish-panel", (event, body) => {
  if (!HUD_MODE || owner(event) !== screen.getPrimaryDisplay().id) return null;
  return addHudPanel(body);
});
ipcMain.handle("aura-hud-update-panel", (event, id, media) => {
  if (!HUD_MODE || owner(event) === null || typeof id !== "string") return false;
  const panel = hudPanels.find(p => p.id === id);
  if (!panel || !media || typeof media !== "object") return false;
  try {
    const url = new URL(media.url);
    const page = new URL(media.page);
    if (url.protocol !== "https:" || url.hostname !== "upload.wikimedia.org" ||
        page.protocol !== "https:" || page.hostname !== "commons.wikimedia.org") return false;
    panel.media = { url: url.href, page: page.href,
      artist: String(media.artist || "").slice(0, 120),
      license: String(media.license || "").slice(0, 80) };
    broadcastScene();
    return true;
  } catch { return false; }
});
ipcMain.handle("aura-hud-dismiss-panel", (event, id) => {
  if (!HUD_MODE || owner(event) === null) return false;
  hudPanels = hudPanels.filter(p => p.id !== id);
  broadcastScene();
  return true;
});
ipcMain.handle("aura-hud-set-regions", (event, regions, screenRevision) => {
  const source = owner(event);
  if (!HUD_MODE || source === null || !Array.isArray(regions)) return false;
  const primary = screen.getPrimaryDisplay();
  observeHudRegionScreen(primary);
  if (source !== primary?.id || screenRevision !== hudScreenRevision) return false;
  hudRegions = regions.slice(0, 8).filter(r =>
    r && r.verified === false && r.source === "model_estimate" &&
    ["x","y","width","height"].every(k => typeof r[k] === "number" &&
      Number.isFinite(r[k]) && r[k] >= 0 && r[k] <= 1) &&
    r.x + r.width <= 1.001 && r.y + r.height <= 1.001
  ).map(r => ({...r, label: String(r.label || "").slice(0, 80)}));
  broadcastScene();
  return true;
});
const hudKeyboardDirections = new Map([
  ["left", [-1, 0]], ["right", [1, 0]], ["up", [0, -1]], ["down", [0, 1]],
]);
ipcMain.handle("aura-hud-nudge-panel", (event, id, direction, fine) => {
  const source = owner(event);
  if (!HUD_MODE || !hudInteractive || source === null || hudDrag ||
      typeof id !== "string" || typeof fine !== "boolean") return "unavailable";
  const delta = hudKeyboardDirections.get(direction);
  const panel = hudPanels.find(p => p.id === id && p.displayId === source);
  const display = displays().find(d => d.id === source);
  if (!delta || !panel || !display) return "unavailable";
  // A bounded presentation change on the existing display, never a mouse event.
  const step = fine ? 8 : 32;
  const next = fitHudPanel(panel.x + step * delta[0], panel.y + step * delta[1], display.bounds);
  if (next.x === panel.x && next.y === panel.y) return "edge";
  hudPanelPlacement.get(panel).previous = { x: panel.x, y: panel.y };
  Object.assign(panel, next);
  broadcastScene();
  return "moved";
});

// Only the interactive HUD window that currently owns the panel may change
// its position. Undo is one step, in memory, and never moves to another display.
ipcMain.handle("aura-hud-panel-placement", (event, id, action) => {
  const source = owner(event);
  if (!HUD_MODE || !hudInteractive || source === null || hudDrag ||
      typeof id !== "string" || (action !== "reset" && action !== "undo")) return "unavailable";
  const panel = hudPanels.find(p => p.id === id && p.displayId === source);
  const display = displays().find(d => d.id === source);
  if (!panel || !display) return "unavailable";
  const placement = hudPanelPlacement.get(panel);
  if (action === "undo" && !placement.previous) return "unavailable";
  const next = action === "reset" ? slotHudPanel(placement.slot, display.bounds)
    : fitHudPanel(placement.previous.x, placement.previous.y, display.bounds);
  if (next.x === panel.x && next.y === panel.y) return "unchanged";
  placement.previous = action === "reset" ? { x: panel.x, y: panel.y } : null;
  Object.assign(panel, next);
  broadcastScene();
  return "changed";
});

// A transfer changes only already-visible presentation state, never OS focus or input.
ipcMain.handle("aura-hud-transfer-panel", (event, id, targetId, revision) => {
  const source = owner(event);
  if (!HUD_MODE || !hudInteractive || source === null || hudDrag ||
      typeof id !== "string" || !Number.isSafeInteger(targetId) || !Number.isSafeInteger(revision) ||
      source === targetId) return "unavailable";
  const ordered = displays();
  observeHudTopology(ordered, screen.getPrimaryDisplay());
  if (revision !== hudTopologyRevision) { broadcastScene(); return "stale"; }
  const panel = hudPanels.find(p => p.id === id && p.displayId === source);
  const target = ordered.find(d => d.id === targetId);
  const window = hudWindows.get(targetId);
  if (!panel || !ordered.some(d => d.id === source) || !target || !window ||
      window.isDestroyed() || window.webContents.isDestroyed()) return "unavailable";
  const placement = hudPanelPlacement.get(panel);
  const next = slotHudPanel(placement.slot, target.bounds);
  placement.previous = null; // Undo never crosses displays.
  Object.assign(panel, next, { displayId: targetId });
  broadcastScene();
  return "moved";
});

ipcMain.handle("aura-hud-drag-start", (event, id) => {
  const source = owner(event);
  if (!HUD_MODE || !hudInteractive || source === null || hudDrag) return false;
  const panel = hudPanels.find(p => p.id === id && p.displayId === source);
  if (!panel) return false;
  const cursor = screen.getCursorScreenPoint();
  // Keep the initiating renderer as the drag owner even when the panel moves.
  hudDrag = { id, sender: event.sender, displayId: source, crossedDisplay: false,
    start: { x: panel.x, y: panel.y }, previous: hudPanelPlacement.get(panel).previous,
    offsetX: cursor.x - panel.x, offsetY: cursor.y - panel.y };
  hudDragTimer = setInterval(moveDraggedPanel, 32);
  return true;
});
ipcMain.handle("aura-hud-drag-end", event => {
  if (owner(event) === null || !hudDrag || hudDrag.sender !== event.sender) return false;
  stopHudDrag(); return true;
});

app.whenReady().then(() => {
  if (HUD_MODE) {
    createHudWindow();
    screen.on("display-added", syncHudWindows);
    screen.on("display-removed", syncHudWindows);
    screen.on("display-metrics-changed", syncHudWindows);
    globalShortcut.register("Control+Alt+H", toggleHudInteractive);
  } else {
    if (!RECOVERY_MODE) startBackend();
    createWindow();
  }
  if (!RECOVERY_MODE) createTray();
});

app.on("before-quit", () => {
  globalShortcut.unregisterAll();
  stopHudDrag();
  if (!HUD_MODE) stopBackend();
});

app.on("window-all-closed", (event) => {
  event.preventDefault();
});

app.on("activate", () => {
  if (HUD_MODE) {
    createHudWindow();
    hudWindow?.showInactive();
    return;
  }
  if (!mainWindow) createWindow();
  mainWindow.show();
});