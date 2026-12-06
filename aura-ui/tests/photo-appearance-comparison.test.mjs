import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drawAppearanceComparison } from "../src/image/photoAppearanceComparison.ts";
import { encodePhotoAppearance, readPhotoAppearance } from "../src/image/photoAppearancePreset.ts";
import { DEFAULT_SOFT_LIGHT } from "../src/image/offlinePhoto.ts";

function canvas() {
  return { draws: [], getContext() { return {
    createImageData: (width,height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: data => this.draws.push(data),
  }; } };
}
const neutral = { mode: "original", brightness: 0, contrast: 0, saturation: 0, softLight: DEFAULT_SOFT_LIGHT };
const source = { width: 3, height: 1, data: Uint8ClampedArray.of(
  255,255,255,255, 24,54,94,187, 111,52,30,255,
) };
const imported = {
  ...neutral, brightness: 20, colorMask: { color: "#ffffff", tolerance: 0, feather: 0 },
};
const selection = {
  source, current: neutral, candidate: imported,
  crop: { left: 0, top: 0, width: 2, height: 1 }, orientation: 1,
  reflection: { horizontal: false, vertical: true }, frame: { width: 3, height: 3 },
};
const readFile = (name) => readFileSync(new URL(name, import.meta.url), "utf8");

test("selected appearance file is compared on distinct canvases under identical geometry without modifying source", async () => {
  const local = new File([encodePhotoAppearance(imported)], "görünüm.json");
  const candidate = await readPhotoAppearance(local);
  const old = canvas(), next = canvas();
  assert.equal(drawAppearanceComparison(old, next, { ...selection, candidate }), true);
  assert.deepEqual([old.width, old.height, next.width, next.height], [3,3,3,3]);
  const sparse = data => Array.from({ length: data.length / 4 }, (_, i) => [...data.slice(i*4, i*4+4)])
    .map((pixel, index) => [index, pixel]).filter(([, pixel]) => pixel.some(Boolean));
  assert.deepEqual(sparse(old.draws[0].data), [[1,[24,54,94,187]], [4,[255,255,255,255]]]);
  assert.deepEqual(sparse(next.draws[0].data), [[1,[50,80,120,187]], [4,[255,255,255,0]]]);
  assert.deepEqual([...source.data], [255,255,255,255, 24,54,94,187, 111,52,30,255]);
  assert.equal(selection.current.brightness, 0);
});

test("comparison allocation is bounded; invalid frames and aliased surfaces are rejected", () => {
  const left = canvas(), right = canvas();
  assert.equal(drawAppearanceComparison(left, right, { ...selection, source: { ...source, width: 1281 } }), false);
  assert.equal(drawAppearanceComparison(left, right, { ...selection, frame: { width: 1281, height: 3 } }), false);
  assert.equal(drawAppearanceComparison(left, left, selection), false);
  assert.equal(left.draws.length + right.draws.length, 0);
});

test("production Turkish disclosure is lazy and identifies candidate before separate apply", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Comparison, AppearanceComparisonCanvases } = await server.ssrLoadModule("/src/components/AppearancePresetComparison.tsx");
    const { AppearancePresetReview } = await server.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const shell = renderToStaticMarkup(createElement(AppearancePresetReview, {
      appearance: imported, comparison: createElement(Comparison, { input: selection }),
      disabled: false, onApply: () => assert.fail(), onDiscard: () => assert.fail(),
    }));
    assert.match(shell, /henüz görsele uygulanmadı/);
    assert.match(shell, /Uygulanan görünümle görsel olarak karşılaştır/);
    assert.match(shell, /Görünüm ayarlarını uygula/);
    assert.doesNotMatch(shell, /<canvas/);
    const open = renderToStaticMarkup(createElement(AppearanceComparisonCanvases, { input: selection }));
    assert.match(open, /Şu anda uygulanan görünümün önizlemesi/);
    assert.match(open, /Henüz uygulanmamış görünümün önizlemesi/);
    assert.match(open, /Görsel karşılaştırma hazırlanıyor/);
    assert.match(open, /<div hidden=""/);
    const studio = readFile("../src/components/OfflinePhotoStudio.tsx");
    const comparison = readFile("../src/components/AppearancePresetComparison.tsx");
    assert.match(studio, /preset\?\.source === source[\s\S]+current: settings, candidate: preset.settings, crop, orientation, reflection, frame: effectiveFrame/);
    assert.match(comparison, /result\?\.input === input/);
    assert.match(comparison, /cancelAnimationFrame\(scheduled\)/);
  } finally { await server.close(); }
});
