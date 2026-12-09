import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createAstralFrameScheduler } from "../src/components/astralFrameScheduler.ts";

test("static frames are demand-only and hidden tabs cancel the animation loop", () => {
  let hidden = false, still = false, last = 0;
  const queued = new Map(), draws = [];
  const scheduler = createAstralFrameScheduler({
    request(callback) { queued.set(++last, callback); return last; },
    cancel(id) { assert.ok(queued.delete(id)); },
    hidden: () => hidden,
    staticFrame: () => still,
  }, time => draws.push(time));
  const tick = time => {
    assert.equal(queued.size, 1);
    const [id, callback] = queued.entries().next().value;
    queued.delete(id);
    callback(time);
  };
  scheduler.invalidate();
  tick(1);
  assert.equal(queued.size, 1);
  hidden = true;
  scheduler.visibilityChanged();
  scheduler.invalidate();
  assert.equal(queued.size, 0);
  hidden = false;
  still = true;
  scheduler.visibilityChanged();
  tick(200);
  assert.equal(queued.size, 0);
  scheduler.invalidate();
  scheduler.invalidate();
  tick(201);
  assert.equal(queued.size, 0);
  still = false;
  scheduler.invalidate();
  tick(202);
  assert.equal(queued.size, 1);
  scheduler.dispose();
  scheduler.invalidate();
  assert.equal(queued.size, 0);
  assert.deepEqual(draws, [1, 200, 201, 202]);
});

test("production Astral Core displays a Turkish state and accessible name without a sensor", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  const priorWindow = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: AstralCore } = await server.ssrLoadModule("/src/components/AstralCore.tsx");
    const render = (state, coreConnection = "online", waitingForWake = false) => renderToStaticMarkup(React.createElement(AstralCore, { state, amplitude: 0, docked: false, coreConnection, waitingForWake, onFocusComposer() {}, onOpenVoice() {} }));
    const cases = [
      ["idle", "Hazır", "idle"], ["error", "Hata", "error"], ["awaiting_approval", "Onay bekliyor", "awaiting_approval"],
      ["listening", "Uyandırma sözü bekleniyor", "wake", "online", true], ["listening", "Dinliyor", "listening"],
      ["processing", "İşliyor", "processing"], ["responding", "Yanıt hazırlıyor", "responding"],
      ["speaking", "Konuşuyor", "speaking"], ["idle", "Çekirdek çevrimdışı", "offline", "offline"],
      ["idle", "Çekirdek sınırlı çalışıyor", "limited", "limited"], ["idle", "Çekirdek bağlantısı kontrol ediliyor", "checking", "checking"],
    ];
    const paths = new Set();
    for (const [state, label, mode, coreConnection, waiting] of cases) {
      const html = render(state, coreConnection, waiting);
      assert.match(html, /aria-label="AURA kısayolları"[^>]* aria-expanded="false"/);
      assert.match(html, new RegExp(`role="status" aria-atomic="true">.*?<span class="crest-status-primary">${label}</span>`));
      assert.match(html, /class="astral-contrast-dial"[^>]* aria-hidden="true"/);
      const path = html.match(new RegExp(`data-contrast-signal="${mode}" d="([^"]+)"`));
      assert.ok(path, "each real mode has a decorative, color-independent cue");
      paths.add(path[1]);
      assert.doesNotMatch(html, /STANDBY|DEGRADED|<video/);
    }
    assert.equal(paths.size, cases.length);
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    await server.close();
  }
});

test("the viewport gate cancels frames independently of tab visibility and resumes at the latest state", () => {
  let tabHidden = false, inViewport = true, state = "busy", scheduled, paints = [];
  const scheduler = createAstralFrameScheduler({
    request(callback) { scheduled = callback; return 1; },
    cancel() { scheduled = undefined; },
    hidden: () => tabHidden || !inViewport,
    staticFrame: () => state !== "busy",
  }, () => paints.push(state));
  scheduler.invalidate();
  inViewport = false;
  scheduler.visibilityChanged();
  assert.equal(scheduled, undefined);
  tabHidden = true;
  inViewport = true;
  state = "idle";
  scheduler.visibilityChanged();
  assert.equal(scheduled, undefined);
  tabHidden = false;
  scheduler.visibilityChanged();
  const resumed = scheduled;
  scheduled = undefined;
  resumed(499);
  assert.deepEqual(paints, ["idle"]);
  assert.equal(scheduled, undefined);
});
