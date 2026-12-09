/** Observe genuine Worklet PCM edges crossing the built UI and actual Core.
 * The program generates coded amplitude blocks; no native model or device. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const width = Number(process.env.AURA_TEST_VIEWPORT_WIDTH);
assert.ok([390, 1280].includes(width));
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });

const SAMPLE_RATE = 16_000;
const BLOCK = 1600;
const pcmUrl = "/api/speech/sessions/pcm";
const workletName = "aura-pcm-worklet.js";
const expectedWorklet = await readFile(new URL("../../public/" + workletName, import.meta.url));

try {
  const context = await browser.newContext({ viewport: { width, height: 850 }, hasTouch: width < 500,
    serviceWorkers: "block", reducedMotion: "reduce" });
  await installSyntheticAcousticCapture(context, { realEventStream: true, realWavDecode: true });
  const page = await context.newPage();
  const external = [], faults = [], modelWrites = [], spoken = [], pcmWrites = [], cuts = [];
  const offlineRequests = [];
  page.on("pageerror", error => faults.push(error.message));
  page.on("dialog", dialog => { assert.match(dialog.message(), /Kulaklıkla kullan/u); void dialog.accept(); });
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin.origin) { external.push(url.origin); return route.abort(); }
    assert.equal(request.headers().authorization, undefined, "Core Owner bearer is never exposed to the renderer");
    if (request.method() === "POST") {
      const row = request.postDataJSON();
      if (url.pathname === "/api/assistant/respond/stream") modelWrites.push(row);
      if (url.pathname === "/api/speech/sessions/speak") spoken.push(row);
      if (url.pathname === "/api/speech/sessions/interrupt") cuts.push(row);
      if (url.pathname === pcmUrl) {
        assert.equal(row.confirmed, true);
        assert.equal("endFrame" in row || "quietTailMs" in row, false, "local clock not sent over HTTP");
        if (!row.discard) assert.equal(Buffer.from(row.pcm_base64, "base64").length, 6400);
        pcmWrites.push({ end: row.end === true, discard: row.discard === true, id: row.session_id });
      }
    }
    return route.continue().catch(() => undefined);
  });

  async function observe() {
    const reply = await page.request.get(new URL("/api/browser-test/observation", origin).href);
    assert.equal(reply.status(), 200);
    return reply.json();
  }
  async function wait(predicate, label) {
    const until = performance.now() + 2600;
    while (performance.now() < until) {
      if (await predicate()) return;
      await delay(20);
    }
    assert.fail(label);
  }

  // Fetch only the shipped Worklet script from Vite, then compare exact
  // bytes with the checked source before putting it into an offline graph.
  const shipped = await page.request.get(new URL("/" + workletName, origin).href);
  assert.equal(shipped.status(), 200);
  const shippedBytes = await shipped.body();
  assert.ok(expectedWorklet.equals(shippedBytes), "built capture Worklet differs from the checked source");
  const worklet = shippedBytes.toString("utf8");

  const uiButton = name => page.getByRole("button", { name, exact: true });
  await page.goto(origin.href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__voice && window.__voice.frames.length === 0);
  const deviceBeforeLocalWorklet = await page.evaluate(() => window.__voice.captures);
  assert.equal(deviceBeforeLocalWorklet, 0);
  // Separate empty renderer: no App startup reads are conflated with
  // offline work, and no real localhost destination serves this document.
  const sandbox = await browser.newContext({ serviceWorkers: "block", permissions: [], acceptDownloads: false });
  const blank = new URL("/__aura-offline-endpoint-fixture", origin).href;
  await sandbox.route("**/*", route => {
    if (route.request().method() === "GET" && route.request().url() === blank) {
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>AURA local fixture</title>",
        headers: {
          "Permissions-Policy": "microphone=(), camera=(), speaker-selection=()",
          "Content-Security-Policy": "default-src 'none'; script-src blob:; worker-src blob:; connect-src 'none'",
        } });
    }
    offlineRequests.push(route.request().url());
    return route.abort();
  });
  let renderedPackets;
  try {
    const offlinePage = await sandbox.newPage();
    await offlinePage.goto(blank, { waitUntil: "domcontentloaded" });
    renderedPackets = await offlinePage.evaluate(async ({ worklet, rate, block }) => {
      const patterns = {
        ambient: [.29, .29, .29, 0, 0, 0, 0, 0],
        whole: [.75, .27, .27, 0, 0, 0, 0, .34, .34, .34, 0, 0, 0, 0, 0],
        split: [.75, .27, .27, 0, 0, 0, 0, 0, 0, .34, .34, .34, 0, 0, 0, 0, 0],
      };
      const output = {};
      for (const [name, pattern] of Object.entries(patterns)) {
        const length = pattern.length * block;
        const offline = new OfflineAudioContext(1, length, rate);
        const script = URL.createObjectURL(new Blob([worklet], { type: "text/javascript" }));
        try { await offline.audioWorklet.addModule(script); }
        finally { URL.revokeObjectURL(script); }
        const node = new AudioWorkletNode(offline, "aura-pcm-processor");
        const source = offline.createBufferSource();
        source.buffer = offline.createBuffer(1, length, rate);
        const data = source.buffer.getChannelData(0);
        pattern.forEach((value, i) => data.fill(value, i * block, (i + 1) * block));
        const frames = [];
        const received = Promise.withResolvers();
        const timer = setTimeout(() => received.reject(Error("Offline frames missing")), 2500);
        node.onprocessorerror = () => received.reject(Error("Offline native processor failed"));
        node.port.onmessage = ({ data: packet }) => {
          if (packet.captureFault || packet.endFrame !== (frames.length + 1) * block
            || !(packet.frames instanceof ArrayBuffer) || packet.frames.byteLength !== block * 4
            || typeof packet.end !== "boolean") {
            received.reject(Error("Offline native frame contract mismatch"));
            return;
          }
          const { frames: buffer, ...marker } = packet;
          const bytes = new Uint8Array(buffer);
          frames.push({ ...marker, base64: btoa(String.fromCharCode(...bytes)) });
          if (frames.length === pattern.length) received.resolve();
        };
        source.connect(node);
        node.connect(offline.destination);
        source.start();
        try {
          const [silence] = await Promise.all([offline.startRendering(), received.promise]);
          if (silence.getChannelData(0).some(sample => sample !== 0)) throw Error("Unexpected sound output");
          output[name] = frames;
        } finally { clearTimeout(timer); node.port.close(); node.disconnect(); source.disconnect(); }
      }
      return output;
    }, { worklet, rate: SAMPLE_RATE, block: BLOCK });
  } finally { await sandbox.close(); }
  await page.evaluate(packets => {
    window.__endpointFixture = Object.fromEntries(Object.entries(packets).map(([name, frames]) =>
      [name, frames.map(({ base64, ...marker }) => ({
        ...marker, frames: Uint8Array.from(atob(base64), char => char.charCodeAt(0)).buffer,
      }))]));
  }, renderedPackets);
  renderedPackets = null;
  assert.equal(await page.evaluate(() => window.__voice.captures), 0);
  assert.deepEqual(offlineRequests, [], "offline processing must not send any HTTP request");
  assert.deepEqual(external, []);
  assert.deepEqual(await page.evaluate(() => Object.fromEntries(
    Object.entries(window.__endpointFixture).map(([name, frames]) => [name,
      frames.flatMap(({ end, endFrame, quietTailMs }) => end ? [[endFrame, quietTailMs]] : [])]),
  )), { ambient: [[12800, 500]], whole: [[24000, 500]], split: [[12800, 500], [27200, 500]] });

  if (!await uiButton("Ayarlar ve araçlar").isVisible()) await uiButton("AURA kısayolları").click();
  await uiButton("Ayarlar ve araçlar").click();
  await uiButton("Sesli sohbet").click();
  await uiButton("Yerel ses hazırlığını kontrol et").click();
  await uiButton("Hey AURA ile Türkçe sohbet başlat").click();
  await page.waitForFunction(() => window.__voice.frames.length === 1);
  await page.keyboard.press("Escape");
  const active = await observe();
  assert.equal(active.state, "listening");
  assert.deepEqual(active.native_endpoint, { wake: 0, ambient: 0, whole: 0, split: 0, reset: 0 });

  async function pump(name, after = async () => {}) {
    const count = await page.evaluate(name => window.__endpointFixture[name].length, name);
    for (let index = 0; index < count; index++) {
      const reply = page.waitForResponse(response => new URL(response.url()).pathname === pcmUrl
        && response.request().postDataJSON()?.discard !== true);
      await page.evaluate(({ name, index }) => {
        const packet = window.__endpointFixture[name][index];
        window.__voice.frames.at(-1)(packet);
      }, { name, index });
      assert.equal((await reply).status(), 200);
      await after(index);
      if (index + 1 !== count) await delay(100);
    }
  }

  await pump("ambient");
  assert.equal((await observe()).native_endpoint.ambient, 1);
  assert.equal((await observe()).requests, 0);
  assert.equal(modelWrites.length + spoken.length, 0, "an energy endpoint alone gives no wake authority");

  await pump("whole", async index => {
    if (index >= 3 && index < 14) {
      assert.equal(modelWrites.length, 0, "whole command must remain unsubmitted through its quiet interior");
      assert.equal(spoken.length, 0);
    }
  });
  await wait(async () => await page.evaluate(() => window.__voice.sources === 1), "whole phrase never scheduled first local WAV");
  assert.deepEqual(modelWrites.map(row => row.message), ["Sentetik işaretin iki kısmı."]);
  assert.deepEqual(spoken.map(row => row.text), ["İki kısım ulaştı."]);
  assert.equal((await observe()).native_endpoint.whole, 1);

  // The actual WAV has started and hasn't naturally completed. Even
  // a positive recognizer marker on its overlap must not authorize text.
  await pump("whole");
  await wait(async () => (await observe()).native_endpoint.reset >= 1, "overlap didn't retire its recognized input");
  assert.equal((await observe()).native_endpoint.whole, 2);
  assert.equal(modelWrites.length, 1);
  assert.equal(cuts.length, 1);
  assert.equal(cuts[0].target_speech_request_id, spoken[0].speech_request_id);
  assert.ok(pcmWrites.some(write => write.discard), "actual Core discarded the possibly echoed turn");

  // Stock silence cannot distinguish this labelled longer interior pause.
  // Show the actual limit, not a pass by extending or weakening permission.
  await pump("split");
  await wait(async () => await page.evaluate(() => window.__voice.sources === 2), "stock split did not reach local PCM output");
  assert.deepEqual(modelWrites.map(row => row.message), ["Sentetik işaretin iki kısmı.", "Sentetik işaretin ilk kısmı."]);
  assert.deepEqual(spoken.map(row => row.text), ["İki kısım ulaştı.", "Yalnız bir kısım ulaştı."]);
  assert.deepEqual(modelWrites[1].history, [], "the cut reply and echo must not become the next model context");
  assert.ok(!await page.locator("#aura-text-panel").isVisible(), "acoustic evidence must not open the transcript");
  assert.equal(await page.evaluate(() => window.__voice.outputDecodes), 2, "both exact WAVs reached a real browser decoder");
  assert.equal((await observe()).native_endpoint.split, 1);
  assert.equal((await observe()).native_endpoint.ambient, 2, "remainder without a new wake isn't inferred");
  assert.ok(pcmWrites.every(mark => mark.id === pcmWrites[0].id), "ordered PCM belongs to one consented session");
  await page.evaluate(() => {
    window.__voice.outputs.at(-1).onended();
    delete window.__endpointFixture; // Release the program-owned generated data.
  });
  await uiButton("Mikrofonu kapat").last().click();
  await wait(async () => (await observe()).state === "idle", "explicit local stop didn't retire capture");
  assert.equal(await page.evaluate(() => window.__voice.tracks[0].stops), 1);
  assert.deepEqual(faults, []);
  assert.deepEqual(external, []);
  console.log(`PASS ${width}: exact native Worklet ${createHash("sha256").update(shippedBytes).digest("hex").slice(0, 12)} → browser → authenticated Core: 400 ms pause whole, predicted 600 ms false split, ambient/echo withheld; generated software only`);
} finally { await browser.close(); }
