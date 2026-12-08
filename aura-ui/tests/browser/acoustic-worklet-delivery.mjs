/** Real loopback AudioWorklet regression. A synthetic tone never uses a mic,
 * network provider or physical audible output: gain to destination is zero. */
import assert from "node:assert/strict";

const { AURA_TEST_BROWSER_URL, AURA_TEST_PLAYWRIGHT, AURA_TEST_CHROMIUM } = process.env;
assert.ok(AURA_TEST_BROWSER_URL && AURA_TEST_PLAYWRIGHT && AURA_TEST_CHROMIUM);
const url = new URL(AURA_TEST_BROWSER_URL);
assert.equal(url.hostname, "127.0.0.1");
const { chromium } = await import(AURA_TEST_PLAYWRIGHT);
const browser = await chromium.launch({
  executablePath: AURA_TEST_CHROMIUM,
  args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
});

try {
  const page = await browser.newPage();
  const offOrigin = [];
  await page.route("**/*", route => {
    if (new URL(route.request().url()).origin === url.origin) return route.continue();
    offOrigin.push(route.request().url());
    return route.abort();
  });
  // An empty same-origin host isolates the exact packaged worklet from app init.
  await page.route(new URL("/worklet-delivery-harness", url).href, route =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>AURA PCM</title>" }));
  await page.goto(new URL("/worklet-delivery-harness", url).href);
  const receipts = await page.evaluate(async () => {
    const run = async stall => {
      const context = new AudioContext({ sampleRate: 16_000 });
      try {
        await context.suspend();
        await context.audioWorklet.addModule("/aura-pcm-worklet.js");
        if (context.sampleRate !== 16000) throw Error("capture clock unavailable");
        const source = context.createOscillator();
        const amplitude = context.createGain();
        const now = context.currentTime;
        const start = Math.ceil((now + 0.1) * 10) / 10;
        amplitude.gain.setValueAtTime(0, now);
        amplitude.gain.setValueAtTime(0.10, start);
        amplitude.gain.setValueAtTime(0, start + 0.25);
        const pcm = new AudioWorkletNode(context, "aura-pcm-processor");
        const mute = context.createGain();
        mute.gain.value = 0;
        source.connect(amplitude).connect(pcm).connect(mute).connect(context.destination);
        const final = new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error("no PCM boundary")), 4000);
          pcm.onprocessorerror = () => { clearTimeout(timer); reject(Error("broken AudioWorklet")); };
          pcm.port.onmessage = ({ data }) => {
            if (!data.end && !data.captureFault) return;
            clearTimeout(timer);
            if (data.captureFault) return reject(Error("broken synthetic sample sequence"));
            resolve({
              endFrame: data.endFrame, quietTailMs: data.quietTailMs,
              bytes: data.frames.byteLength, start,
              deliveryMs: (context.currentTime - data.endFrame / context.sampleRate) * 1000,
            });
          };
        });
        source.start();
        await context.resume();
        if (context.state !== "running") throw Error("capture clock unavailable");
        // Gain goes quiet at start+250 ms; five quiet 100 ms blocks
        // normally complete between start+750 and start+850 ms.
        if (stall) {
          const stallAt = start + 0.64;
          while (context.currentTime < stallAt) await new Promise(resolve => setTimeout(resolve, 5));
          const releaseAt = performance.now() + 480;
          while (performance.now() < releaseAt) { /* exercise only the DOM clock */ }
        }
        return await final;
      } finally { await context.close(); }
    };
    return [await run(false), await run(true)];
  });
  for (const result of receipts) {
    assert.ok(Number.isSafeInteger(result.endFrame));
    assert.equal(result.quietTailMs, 500);
    assert.equal(result.bytes, 6400);
    const fromStart = result.endFrame / 16000 - result.start;
    assert.ok(fromStart >= 0.70 && fromStart <= 0.9, JSON.stringify(result));
  }
  assert.ok(receipts[0].deliveryMs >= -16 && receipts[0].deliveryMs < 120, JSON.stringify(receipts));
  assert.ok(receipts[1].deliveryMs > 155 && receipts[1].deliveryMs < 1_300, JSON.stringify(receipts));
  assert.ok(receipts[1].deliveryMs - receipts[0].deliveryMs > 130, JSON.stringify(receipts));
  assert.deepEqual(offOrigin, []);
  process.stdout.write(JSON.stringify({ kind: "real-worklet/synthetic-input", receipts }) + "\n");
} finally { await browser.close(); }
