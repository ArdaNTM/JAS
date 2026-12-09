/** Real packaged entry point, loopback Core and static worklet, synthetic media/permission only. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const width = Number(process.env.AURA_TEST_VIEWPORT_WIDTH);
assert.ok([390, 1280].includes(width));
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const browser = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
const endpoint = "/api/speech/sessions";
const permittedPost = new Set([endpoint, endpoint + "/pcm"]);
try {
  const context = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: "block",
    hasTouch: width === 390, reducedMotion: "reduce" });
  await installSyntheticAcousticCapture(context, { realEventStream: true, holdCapturePreparation: true });
  const page = await context.newPage();
  const outside = [], errors = [], starts = [], retirements = [], writes = [], pcm = [];
  let modules = 0, confirms = 0;
  page.setDefaultTimeout(3_750);
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", async dialog => {
    confirms++;
    assert.match(dialog.message(), /Kulaklıkla kullan.*mikrofon.*Hey AURA/iu);
    await dialog.accept();
  });
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    if (url.origin !== origin.origin) { outside.push(url.origin); return route.abort(); }
    assert.equal(await req.headerValue("authorization"), null);
    if (method === "POST" && url.pathname === endpoint) {
      const start = req.postDataJSON();
      assert.equal(start.confirmed, true);
      assert.equal(start.acoustic_chat, true);
      starts.push(start.session_id);
    } else if (method === "DELETE" && url.pathname.startsWith(endpoint + "/")) {
      retirements.push(decodeURIComponent(url.pathname.slice(endpoint.length + 1)));
    } else if (method !== "GET" && !permittedPost.has(url.pathname)) {
      writes.push(req.method() + " " + url.pathname);
      return route.abort();
    }
    if (method === "GET" && url.pathname === "/aura-pcm-worklet.js") modules++;
    if (method === "POST" && url.pathname === endpoint + "/pcm") pcm.push(req.postDataJSON());
    return route.continue();
  });
  const btn = name => page.getByRole("button", { name, exact: true });
  const action = btn("Hey AURA ile Türkçe sohbet başlat");
  const stop = btn("Mikrofonu kapat");
  const cancel = btn("Başlatmayı iptal et");
  const status = async () => {
    const reply = await page.request.get(new URL("/api/browser-test/observation", origin).href);
    assert.ok(reply.ok());
    return reply.json();
  };
  const measure = () => page.evaluate(() => ({
    permissions: window.__voice.permissionGates.length, modules: window.__voice.moduleGates.length,
    opened: window.__voice.inputContexts, closed: window.__voice.inputCloses,
    wires: window.__voice.inputConnections, tracks: window.__voice.tracks.map(track => track.stops),
    frames: window.__voice.frames.length, closedPorts: window.__voice.closed,
  }));
  const gate = (kind, index, reject = false) => page.evaluate(({ kind, index, reject }) => {
    const lease = window.__voice[kind][index];
    if (reject) lease.reject(new DOMException("Test arızası", kind === "permissionGates" ? "NotAllowedError" : "AbortError"));
    else lease.resolve();
  }, { kind, index, reject });
  const requested = async index => {
    await page.waitForFunction(count => window.__voice.moduleGates.length === count
      && window.__voice.permissionGates.length === count && window.__voice.loadedInputModules === count, index + 1);
    assert.equal(modules, index + 1, "static worklet must load while native permission is pending");
    assert.equal(await stop.count(), 0, "registered module and granted track are both required");
    assert.equal(pcm.length, index < 2 ? 0 : 1);
  };
  const deleted = id => page.waitForResponse(item => item.request().method() === "DELETE"
    && new URL(item.url()).pathname === endpoint + "/" + id);

  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  await btn("Ayarlar ve araçlar").click();
  await btn("Sesli sohbet").click();
  assert.equal(await action.count(), 0);
  assert.deepEqual(await measure(), { permissions: 0, modules: 0, opened: 0, closed: 0,
    wires: 0, tracks: [], frames: 0, closedPorts: 0 });
  assert.equal(modules, 0);
  await btn("Yerel ses hazırlığını kontrol et").click();

  // Module rejects while browser permission is still outstanding. It must
  // release the provisional local session now and stop a later granted track.
  await action.click();
  await requested(0);
  const firstRetired = deleted(starts[0]);
  await gate("moduleGates", 0, true);
  await action.waitFor();
  assert.equal((await firstRetired).status(), 200);
  assert.equal((await status()).state, "idle");

  // A fresh start succeeds while the old permission dialog is still held.
  // Its capture is separate; an old granted permission must not touch it.
  await action.click();
  await requested(1);
  await gate("permissionGates", 1);
  await page.waitForFunction(() => window.__voice.tracks.length === 1);
  assert.equal((await measure()).wires, 0, "no graph may consume the granted track until the module resolves");
  assert.equal(await stop.count(), 0);
  await gate("moduleGates", 1);
  await stop.waitFor();
  assert.equal((await measure()).wires, 1);
  await gate("permissionGates", 0);
  await page.waitForFunction(() => window.__voice.tracks.length === 2 && window.__voice.tracks[1].stops === 1);
  assert.deepEqual((await measure()).tracks, [0, 1], "the stale grant must stop only its own track");
  assert.equal((await status()).state, "listening");
  const deliveredFrame = page.waitForResponse(item => item.request().method() === "POST"
    && new URL(item.url()).pathname === endpoint + "/pcm");
  await page.evaluate(() => window.__voice.frames.at(-1)({
    frames: new Float32Array(1600).buffer, end: false,
  }));
  const acceptedFrame = await deliveredFrame;
  assert.equal(acceptedFrame.status(), 200);
  assert.equal((await acceptedFrame.json()).session_id, starts[1]);
  assert.equal(pcm[0].session_id, starts[1]);
  assert.equal(pcm[0].confirmed, true);
  const activeRetired = deleted(starts[1]);
  await stop.click();
  assert.equal((await activeRetired).status(), 200);
  assert.deepEqual((await measure()).tracks, [1, 1]);

  // Manual cancel can win while both are held, even when both then resolve.
  await action.click();
  await requested(2);
  const thirdRetired = deleted(starts[2]);
  await cancel.click();
  assert.equal((await thirdRetired).status(), 200);
  await gate("moduleGates", 2);
  await gate("permissionGates", 2);
  await page.waitForFunction(() => window.__voice.tracks.length === 3 && window.__voice.tracks[2].stops === 1);
  assert.equal((await status()).state, "idle");
  assert.deepEqual(await measure(), { permissions: 3, modules: 3, opened: 3, closed: 3,
    wires: 1, tracks: [1, 1, 1], frames: 1, closedPorts: 1 });
  // Permission denial also wins over a late successful module. It cannot
  // connect a graph in the meantime or prompt a second device request.
  await action.click();
  await requested(3);
  const deniedRetired = deleted(starts[3]);
  await gate("permissionGates", 3, true);
  await action.waitFor();
  assert.equal((await deniedRetired).status(), 200);
  await gate("moduleGates", 3);
  await page.getByText("Ses oturumu başlatılamadı. Mikrofon izni verilmedi.", { exact: true }).first().waitFor();
  assert.equal((await status()).state, "idle");
  assert.deepEqual(await measure(), { permissions: 4, modules: 4, opened: 4, closed: 4,
    wires: 1, tracks: [1, 1, 1], frames: 1, closedPorts: 1 });
  assert.deepEqual(retirements, starts);
  assert.equal(new Set(starts).size, 4);
  assert.equal(confirms, 4);
  assert.deepEqual([errors, outside, writes], [[], [], []]);
  assert.equal(pcm.length, 1);
  console.log("AURA_INPUT_STARTUP_SOFTWARE_OK", { width, verifiedStarts: 4, concurrentPreparations: 4, physicalInput: false });
} finally {
  await browser.close();
}
