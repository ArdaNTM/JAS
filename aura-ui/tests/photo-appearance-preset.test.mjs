import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encodePhotoAppearance, readPhotoAppearance } from "../src/image/photoAppearancePreset.ts";
import { drawPhotoCopy } from "../src/image/renderPhotoCopy.ts";

const appearance = {
  mode: "original", brightness: 20, contrast: 0, saturation: 0,
  softLight: { strength: 0, horizontal: 30, vertical: 55, spread: 48 },
  colorMask: { color: "#FFFFFF", tolerance: 0, feather: 0 },
};
function file(raw, name = "görünüm.json") { return new File([raw], name, { type: "application/json" }); }

test("actual local File reuses appearance on a second picture through the production preview and PNG compositor", async () => {
  const serialized = encodePhotoAppearance({ ...appearance, sourcePath: "/private", crop: { left: 1 } });
  assert.doesNotMatch(serialized, /sourcePath|crop|private/);
  const reopened = await readPhotoAppearance(file(serialized));
  assert.deepEqual(reopened, { ...appearance, colorMask: { ...appearance.colorMask, color: "#ffffff" } });

  const pixels = Uint8ClampedArray.of(255,255,255,255, 24,54,94,187, 111,52,30,255);
  const source = { width: 3, height: 1, data: pixels };
  let output;
  const canvas = { getContext: () => ({
    createImageData: (width,height) => ({ width, height, data: new Uint8ClampedArray(4 * width * height) }),
    putImageData: data => { output = data; },
  }) };
  assert.equal(drawPhotoCopy(canvas, source, reopened, { left: 0, top: 0, width: 2, height: 1 }, 0,
    { width: 3, height: 1 }, { horizontal: true, vertical: false }), true);
  assert.deepEqual([...output.data], [50,80,120,187, 255,255,255,0, 0,0,0,0]);
  assert.deepEqual([...pixels], [255,255,255,255, 24,54,94,187, 111,52,30,255]);
});

test("unknown fields, malformed UTF-8, range errors and out-of-budget files do not become candidate presets", async () => {
  const data = JSON.parse(encodePhotoAppearance(appearance));
  for (const broken of [
    { ...data, version: 2 }, { ...data, url: "https://example.test/" },
    { ...data, settings: { ...data.settings, saturation: 101 } },
    { ...data, settings: { ...data.settings, light: { ...data.settings.light, horizontal: 12.5 } } },
    { ...data, settings: { ...data.settings, mask: { color: "red", tolerance: 3, feather: 0 } } },
  ]) await assert.rejects(readPhotoAppearance(file(JSON.stringify(broken))), /geçerli bir AURA görünüm ayarı değil/);
  await assert.rejects(readPhotoAppearance(file(Uint8Array.of(255,254,1))), /geçerli/);
  await assert.rejects(readPhotoAppearance(file(" ".repeat(1025))), /1 KiB/);
  await assert.rejects(readPhotoAppearance(file(JSON.stringify(data), "not-ayar.txt")), /JSON/);
  assert.throws(() => encodePhotoAppearance({ ...appearance, contrast: Number.NaN }), /geçerli/);
});

test("real Vite review labels say unapplied, exposes values and requires separate Turkish controls", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Studio, AppearancePresetReview } = await server.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    assert.doesNotMatch(renderToStaticMarkup(createElement(Studio)), /Görünüm ayarlarını indir/);
    const html = renderToStaticMarkup(createElement(AppearancePresetReview, {
      appearance, disabled: true, onApply: () => assert.fail(), onDiscard: () => assert.fail(),
    }));
    assert.match(html, /henüz görsele uygulanmadı/);
    assert.match(html, /Parlaklık: 20/);
    assert.match(html, /Saydamlaştırma: #FFFFFF/);
    assert.match(html, /disabled="">Görünüm ayarlarını uygula/);
    assert.match(html, /Ayar önizlemesini kapat/);
    const source = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
    assert.match(source, /token === presetGeneration.current\) setPreset\(\{ source, settings: loaded \}\)/);
    assert.match(source, /preset.source === source\)[\s\S]+?setSettings\(preset.settings\)/);
    assert.match(source, /undoPreset\?\.after === settings/);
  } finally { await server.close(); }
});
