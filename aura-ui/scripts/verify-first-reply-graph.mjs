/** Exercise the packaged Worklet in Chromium's real offline render graph. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import { pathToFileURL } from "node:url";
import { isAbsolute, join } from "node:path";

const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const workletName = "aura-first-reply-graph.js";
const isolatedBuild = process.env.AURA_REVIEW_BUILD_DIR;
if (isolatedBuild && !isAbsolute(isolatedBuild)) {
  throw Error("Paket denetimi için mutlak yerel derleme yolu gerekli.");
}
const builtFile = isolatedBuild
  ? join(isolatedBuild, workletName)
  : new URL("../dist/" + workletName, import.meta.url);
const module = await readFile(builtFile, "utf-8");
const source = await readFile(new URL("../public/" + workletName, import.meta.url), "utf-8");
assert.equal(module, source, "Vite must package the exact reviewed worklet module");
const html = Buffer.from("<!doctype html><meta charset=utf-8><title>Local offline audio graph test</title>");
const requests = [];
const server = http.createServer((request, response) => {
  requests.push(request.url);
  if (request.url === "/") {
    response.writeHead(200, { "content-type": "text/html", "content-length": html.length });
    return response.end(html);
  }
  if (request.url === "/" + workletName) {
    response.writeHead(200, { "content-type": "text/javascript", "content-length": Buffer.byteLength(module) });
    return response.end(module);
  }
  response.writeHead(404).end();
});
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
    args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
  const page = await browser.newPage({ serviceWorkers: "block" });
  const external = [];
  await page.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto(origin);
  const proof = await page.evaluate(async () => {
    const settings = { rate: 48000, scheduledFrame: 960, firstWaveFrame: 4800, frames: 14_400 };
    const { rate, scheduledFrame, firstWaveFrame, frames } = settings;
    async function render({ trim = 0, power = .125, length = 9600, cut = false, tapped = true, late = false } = {}) {
      const context = new OfflineAudioContext(1, frames, rate);
      const buffer = context.createBuffer(1, length, rate);
      buffer.getChannelData(0).fill(power, firstWaveFrame);
      const voice = context.createBufferSource();
      voice.buffer = buffer;
      voice.connect(context.destination);
      let node;
      const events = [];
      if (tapped) await context.audioWorklet.addModule("/aura-first-reply-graph.js");
      function attach() {
        node = new AudioWorkletNode(context, "aura-first-reply-graph", {
          numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1,
          channelCountMode: "explicit",
          processorOptions: { firstFrame: scheduledFrame, endFrame: scheduledFrame + length - trim },
        });
        const gain = context.createGain();
        gain.gain.value = 0;
        voice.connect(node);
        node.connect(gain);
        gain.connect(context.destination);
        node.port.onmessage = ({ data }) => events.push(data);
      }
      voice.start(scheduledFrame / rate, trim / rate);
      if (cut) voice.stop((scheduledFrame + firstWaveFrame - trim + 960) / rate); // Only two signal windows.
      if (tapped && !late) attach();
      const scheduledPause = late ? context.suspend(.085) : null;
      const rendering = context.startRendering();
      if (scheduledPause) {
        await scheduledPause;
        attach();
        await context.resume();
      }
      const audio = (await rendering).getChannelData(0);
      // The control thread may receive the final message after rendering resolves.
      await new Promise(resolve => setTimeout(resolve, 50));
      node?.port.close();
      return { events, observed: audio.findIndex(value => Math.abs(value) >= .02), audio: Array.from(audio) };
    }
    const normal = await render(), trimmed = await render({ trim: 2400 }), control = await render({ tapped: false });
    const quiet = await render({ power: .0001 }), cut = await render({ cut: true });
    const silent = await render({ power: 0 });
    const late = await render({ late: true });
    return {
      scheduledFrame, rate, normal: normal.observed, trimmed: trimmed.observed, sameSamples: normal.audio.every((x, i) => x === control.audio[i]),
      rawMarker: normal.events, trimmedMarker: trimmed.events, quiet: quiet.events, cut: cut.events, silent: silent.events, late: late.events,
    };
  });
  assert.equal(proof.sameSamples, true, "passive probe must leave the entire waveform byte-equivalent");
  assert.deepEqual(proof.rawMarker, [{ frame: 5760 }]);
  assert.deepEqual(proof.trimmedMarker, [{ frame: 3360 }]);
  assert.equal(proof.rawMarker[0].frame, proof.normal);
  assert.equal(proof.trimmedMarker[0].frame, proof.trimmed);
  assert.deepEqual([proof.quiet, proof.cut, proof.silent, proof.late], [[], [], [], []]);
  assert.deepEqual(external, []);
  assert.ok(requests.filter(path => path === "/" + workletName).length > 0);
  assert.ok(requests.every(path => ["/", "/favicon.ico", "/" + workletName].includes(path)));
  console.log("PASS OfflineAudioContext: schedule 20 ms, rendered synthetic onset 120 ms (70 ms with 50 ms source offset); silent, soft, cut and late tap omitted, identical audible-route samples, no physical device.");
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
