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
let hudRegions = [];
let hudRegionsOutdated = false;
let hudDisplayRevision = 0;
let hudPrimaryGeometry = null;
let hudDrag = null;
let hudDragTimer = null;
let hudSequence = 0;
let hudDisplayBounds = new Map();
const RECOVERY_MODE = process.env.AURA_UI_RECOVERY === "1";
const HUD_MODE = !RECOVERY_MODE && process.env.AURA_HUD_MODE === "1";
// Electron can change native focusability on Windows and macOS. Leave Linux
// window-manager integration unchanged (focusable:false has a different effect).
const HUD_NATIVE_FOCUS = process.platform === "win32" || process.platform === "darwin";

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
const displays = () => screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
const owner = (event) => [...hudWindows.entries()].find(([, w]) =>
  !w.isDestroyed() && w.webContents === event.sender)?.[0] ?? null;

// Keep presentation inside the usable work area without shrinking the full
// display window (screen-coordinate markers still use full display bounds).
function hudWorkArea(display) {
  const b = display.bounds, work = display.workArea;
  if (!work || ![work.x, work.y, work.width, work.height].every(Number.isFinite)
      || work.width <= 0 || work.height <= 0) return b;
  const x = Math.max(b.x, work.x), y = Math.max(b.y, work.y);
  const width = Math.min(b.x + b.width, work.x + work.width) - x;
  const height = Math.min(b.y + b.height, work.y + work.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : b;
}

// Coordinates are Electron DIP, matching the overlay's CSS viewport, not physical pixels.
function fitHudPanel(x, y, display) {
  const bounds = hudWorkArea(display);
  const horizontalInset = Math.min(8, Math.floor(bounds.width / 2));
  const verticalInset = Math.min(8, Math.floor(bounds.height / 2));
  const width = Math.min(bounds.width - 2 * horizontalInset, clamp(display.bounds.width * .20, 210, 328));
  const visibleHeight = Math.min(145, bounds.height - 2 * verticalInset);
  return {
    x: Math.round(clamp(x, bounds.x + horizontalInset, bounds.x + bounds.width - width - horizontalInset)),
    y: Math.round(clamp(y, bounds.y + verticalInset, bounds.y + bounds.height - visibleHeight - verticalInset)),
  };
}

function updateHudPrimaryGeometry(display) {
  const b = display?.bounds;
  const geometry = b ? [display.id, b.x, b.y, b.width, b.height, display.scaleFactor, display.rotation].join(":") : null;
  if (geometry === hudPrimaryGeometry) return;
  hudPrimaryGeometry = geometry;
  hudDisplayRevision++;
  if (hudRegions.length) hudRegionsOutdated = true;
  hudRegions = [];
}

function sceneFor(id) {
  const current = displays();
  const display = current.find(d => d.id === id);
  const primaryId = screen.getPrimaryDisplay().id;
  return {
    displayId: id,
    primary: id === primaryId,
    displayNumber: current.findIndex(d => d.id === id) + 1,
    bounds: display?.bounds ?? null,
    workArea: display ? hudWorkArea(display) : null,
    otherDisplays: current.map((d, index) => ({ id: d.id, number: index + 1, primary: d.id === primaryId }))
      .filter(d => d.id !== id),
    interactive: hudInteractive,
    panels: hudPanels.filter(panel => panel.displayId === id),
    regions: id === primaryId ? hudRegions : [],
    displayRevision: hudDisplayRevision,
    regionsOutdated: id === primaryId && hudRegionsOutdated,
  };
}
function broadcastScene(displayIds) {
  for (const [id, win] of hudWindows) {
    if ((!displayIds || displayIds.has(id)) && !win.isDestroyed() && !win.webContents.isDestroyed()) {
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
    ...(HUD_NATIVE_FOCUS ? { focusable: hudInteractive } : {}),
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
  const dragSender = win.webContents;
  const retireDrag = () => { if (hudDrag?.sender === dragSender) stopHudDrag(); };
  win.on("blur", retireDrag);
  win.webContents.on("render-process-gone", retireDrag);
  win.webContents.on("did-finish-load", () => win.webContents.send("aura-hud-scene", sceneFor(display.id)));
  win.loadURL(url);
  win.once("ready-to-show", () => win.showInactive());
  win.on("closed", () => {
    retireDrag();
    hudWindows.delete(display.id);
    if (hudWindow === win) hudWindow = null;
  });
  return win;
}
function syncHudWindows() {
  stopHudDrag();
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
  if (!current.length) { updateHudPrimaryGeometry(null); hudWindow = null; return; }
  const available = new Map(current.map(d => [d.id, d]));
  const primary = available.get(screen.getPrimaryDisplay().id) ?? current[0];
  updateHudPrimaryGeometry(primary);
  hudWindow = hudWindows.get(primary.id) ?? null;
  for (const panel of hudPanels) {
    const before = hudDisplayBounds.get(panel.displayId);
    const target = available.get(panel.displayId) ?? primary;
    const bounds = target.bounds;
    const localX = before ? panel.x - before.x : 8;
    const localY = before ? panel.y - before.y : 8;
    Object.assign(panel, fitHudPanel(bounds.x + localX, bounds.y + localY, target), { displayId: target.id });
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
  const windows = [...hudWindows.values()].filter(win => !win.isDestroyed());
  for (const win of windows) {
    win.setIgnoreMouseEvents(!hudInteractive, { forward: true });
    if (HUD_NATIVE_FOCUS) win.setFocusable(hudInteractive);
  }
  // Apply the keyboard fence to all HUD windows before yielding focus, so
  // another overlay cannot become the fallback focus target.
  if (!hudInteractive && HUD_NATIVE_FOCUS) {
    for (const win of windows) if (!win.isDestroyed() && win.isFocused()) win.blur();
  }
  for (const win of windows) {
    if (!win.isDestroyed()) win.webContents.send("aura-hud-interactive", hudInteractive);
  }
  if (hudInteractive) hudWindow?.focus();
  broadcastScene();
  return hudInteractive;
}
function toggleHudInteractive() {
  return setHudInteractive(!hudInteractive);
}
function addHudPanel(body) {
  if (!body || typeof body !== "object" || typeof body.title !== "string" ||
      body.title.trim().length < 1 || body.title.length > 100) return null;
  const current = displays();
  if (!current.length) return null;
  const placement = current[hudSequence % current.length];
  const slot = Math.floor(hudSequence / current.length) % 4;
  hudSequence++;
  const b = placement.bounds;
  const xSlots = [0.04, 0.60, 0.10, 0.56];
  const ySlots = [0.18, 0.15, 0.57, 0.59];
  const panel = {
    id: randomUUID(),
    displayId: placement.id,
    ...fitHudPanel(b.x + b.width * xSlots[slot], b.y + b.height * ySlots[slot], placement),
    title: body.title.slice(0, 100),
    kind: typeof body.kind === "string" ? body.kind.slice(0, 40) : "object",
    copy: typeof body.copy === "string" ? body.copy.slice(0, 4000) : "",
    media: null,
  };
  hudPanels.push(panel);
  hudPanels = hudPanels.slice(-9);
  broadcastScene();
  return panel.id;
}
// Live views keep their running scene or game in the current renderer.
const panelStaysOnDisplay = panel => panel.kind === "game" || panel.kind === "hologram";
function stopHudDrag() {
  hudDrag = null;
  if (hudDragTimer !== null) clearInterval(hudDragTimer);
  hudDragTimer = null;
}
function moveDraggedPanel() {
  if (!hudDrag) return;
  const panel = hudPanels.find(p => p.id === hudDrag.id);
  if (!panel) return stopHudDrag();
  const cursor = screen.getCursorScreenPoint();
  const previousDisplay = panel.displayId;
  const target = panelStaysOnDisplay(panel)
    ? displays().find(display => display.id === previousDisplay)
    : screen.getDisplayNearestPoint(cursor);
  if (!target) return stopHudDrag();
  const next = fitHudPanel(cursor.x - hudDrag.offsetX, cursor.y - hudDrag.offsetY, target);
  if (previousDisplay === target.id && next.x === panel.x && next.y === panel.y) return;
  Object.assign(panel, next, { displayId: target.id });
  // Only these renderers have a different panel list or position. The previous
  // screen still needs a snapshot on a cross-screen move to remove its panel.
  broadcastScene(new Set([previousDisplay, target.id]));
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
  const source = owner(event);
  if (!HUD_MODE || !hudInteractive || source === null ||
      !hudPanels.some(panel => panel.id === id && panel.displayId === source)) return false;
  if (hudDrag?.id === id) stopHudDrag();
  hudPanels = hudPanels.filter(p => p.id !== id);
  broadcastScene();
  return true;
});
ipcMain.handle("aura-hud-move-panel", (event, id, targetId) => {
  const source = owner(event);
  if (!HUD_MODE || !hudInteractive || source === null || source === targetId ||
      !Number.isSafeInteger(targetId) || typeof id !== "string" ||
      (hudDrag && hudDrag.id !== id)) return false;
  const panel = hudPanels.find(p => p.id === id && p.displayId === source);
  const current = displays();
  const origin = current.find(d => d.id === source), target = current.find(d => d.id === targetId);
  const targetWindow = hudWindows.get(targetId);
  if (!panel || panelStaysOnDisplay(panel) || !origin || !target || !targetWindow || targetWindow.isDestroyed()) return false;
  const before = hudWorkArea(origin), after = hudWorkArea(target);
  if (hudDrag?.id === id) stopHudDrag();
  Object.assign(panel,
    fitHudPanel(after.x + panel.x - before.x, after.y + panel.y - before.y, target),
    { displayId: targetId });
  broadcastScene();
  return true;
});
// Fixed same-display steps make positioning available without pointer capture.
ipcMain.handle("aura-hud-nudge-panel", (event, id, direction) => {
  const source = owner(event);
  if (!HUD_MODE || !hudInteractive || source === null || hudDrag ||
      typeof id !== "string") return "unavailable";
  const delta = direction === "left" ? [-24, 0] : direction === "right" ? [24, 0]
    : direction === "up" ? [0, -24] : direction === "down" ? [0, 24] : null;
  if (!delta) return "unavailable";
  const panel = hudPanels.find(p => p.id === id && p.displayId === source);
  const display = displays().find(d => d.id === source);
  if (!panel || !display) return "unavailable";
  const next = fitHudPanel(panel.x + delta[0], panel.y + delta[1], display);
  if (next.x === panel.x && next.y === panel.y) return "edge";
  Object.assign(panel, next);
  broadcastScene();
  return "moved";
});
ipcMain.handle("aura-hud-set-regions", (event, regions, displayRevision) => {
  const source = owner(event);
  if (!HUD_MODE || source === null || !Array.isArray(regions)) return false;
  const primary = screen.getPrimaryDisplay();
  if (source !== primary.id) return false;
  updateHudPrimaryGeometry(primary);
  if (displayRevision !== hudDisplayRevision) {
    broadcastScene();
    return false;
  }
  hudRegionsOutdated = false;
  hudRegions = regions.slice(0, 8).filter(r =>
    r && r.verified === false && r.source === "model_estimate" &&
    ["x","y","width","height"].every(k => typeof r[k] === "number" &&
      Number.isFinite(r[k]) && r[k] >= 0 && r[k] <= 1) &&
    r.x + r.width <= 1.001 && r.y + r.height <= 1.001
  ).map(r => ({...r, label: String(r.label || "").slice(0, 80)}));
  broadcastScene();
  return true;
});
ipcMain.handle("aura-hud-drag-start", (event, id, ticket) => {
  const source = owner(event);
  if (!HUD_MODE || !hudInteractive || source === null || typeof ticket !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(ticket)) return false;
  const panel = hudPanels.find(p => p.id === id && p.displayId === source);
  if (!panel) return false;
  stopHudDrag();
  const cursor = screen.getCursorScreenPoint();
  const drag = { id, ticket, sender: event.sender, offsetX: cursor.x - panel.x, offsetY: cursor.y - panel.y };
  hudDrag = drag;
  hudDragTimer = setInterval(() => { if (hudDrag === drag) moveDraggedPanel(); }, 32);
  return true;
});
ipcMain.handle("aura-hud-drag-end", (event, ticket, commit) => {
  // The initiating renderer owns the grab, even if a panel crossed displays.
  if (!HUD_MODE || !hudInteractive || owner(event) === null ||
      !hudDrag || hudDrag.sender !== event.sender || hudDrag.ticket !== ticket) return false;
  if (commit === true) moveDraggedPanel();
  stopHudDrag();
  return true;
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