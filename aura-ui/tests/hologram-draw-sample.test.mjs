import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createAstralFrameScheduler } from "../src/components/astralFrameScheduler.ts";
import { createHologramDrawSample } from "../src/components/hologramDrawSample.ts";

test("actual demand callbacks, not elapsed animation ticks, are counted during a fixed window", () => {
  let now = 100, pending, seq = 0, hidden = false;
  const sample = createHologramDrawSample(now, () => now);
  const frames = createAstralFrameScheduler({
    request: callback => { pending = callback; return ++seq; },
    cancel: () => { pending = null; },
    hidden: () => hidden, staticFrame: () => true,
  }, () => sample.draw(() => { now += 3; }));
  assert.equal(sample.finish(10099), null);
  frames.invalidate(); frames.invalidate();
  const run = () => { const callback = pending; pending = null; callback(now); };
  run();
  assert.equal(pending, null); // No continuous queue during static scene idle.
  now = 5000; frames.invalidate(); run();
  hidden = true; frames.visibilityChanged(); frames.invalidate();
  assert.equal(pending, null);
  assert.deepEqual(sample.finish(10100), { durationMs: 10000, frames: 2, durationSamples: 2, p95Ms: 3 });
  assert.equal(sample.finish(20000), null);
});

test("zero draws are a valid count but never zero-duration measurements; ring is bounded", () => {
  let clock = 0;
  let sample = createHologramDrawSample(clock, () => clock);
  assert.deepEqual(sample.finish(10000), { durationMs: 10000, frames: 0, durationSamples: 0, p95Ms: null });
  sample = createHologramDrawSample(0, () => clock);
  for (let i = 0; i < 700; i++) sample.draw(() => { clock += i < 100 ? 40 : 2; });
  clock = 9999; sample.draw(() => { clock += 2; }); // Draw started in-window; duration crossed end.
  clock = 10010; sample.draw(() => { clock += 10; }); // Not counted.
  assert.deepEqual(sample.finish(10020), { durationMs: 10000, frames: 701, durationSamples: 600, p95Ms: 2 });
});

test("production sampling is opt-in and canceled on state/lifecycle change", () => {
  const panel = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(panel, /onClick=\{startDrawSample\}>10 saniye ölç/);
  assert.match(panel, /drawSample\.current\?\.observer;\s*if \(measurement\) measurement\.draw\(\(\) => animate\(now\)\);\s*else animate\(now\)/);
  assert.match(panel, /width === lastWidth && height === lastHeight && density === appliedDensity\) return;\s*if \(discardDrawSample\(\)\)/);
  assert.match(panel, /document\.hidden && discardDrawSample\(\)/);
  assert.match(panel, /frames\.dispose\(\);\s*discardDrawSample\(\)/);
});

test("actual Turkish summary distinguishes no durations and drawing work", async () => {
  const { createServer } = await import("vite");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: View } = await server.ssrLoadModule("/src/components/HologramDrawSampleView.tsx");
    const render = (frames, durationSamples, p95Ms) => renderToStaticMarkup(createElement(View, {
      report: { frames, durationSamples, p95Ms, durationMs: 10000 },
    }));
    assert.match(render(0, 0, null), /10 saniyede çizilen kare<\/dt><dd>0<\/dd>/);
    assert.match(render(0, 0, null), /Ölçülemedi/);
    assert.match(render(12, 12, 4.5), /4,5 ms/);
    assert.doesNotMatch(render(12, 12, 4.5), /FPS|GPU|latency/i);
  } finally { await server.close(); }
});
