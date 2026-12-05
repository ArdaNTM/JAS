import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { encodeLocalOcrRegion, inspectLocalOcrImage, localOcrRegion, wholeImage } from "../src/vision/localImageRegion.ts";

function pngHeader(width, height) {
  const bytes = Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82, ...Array(17).fill(0)]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width); view.setUint32(20, height);
  return new File([bytes], "selected.png", { type: "image/png" });
}

test("preflights only the selected PNG header and rejects costly or forged geometry", async () => {
  const file = pngHeader(4096, 1024);
  const slices = [];
  assert.deepEqual(await inspectLocalOcrImage({
    type: file.type, size: file.size, slice(...args) { slices.push(args); return file.slice(...args); },
  }), { width: 4096, height: 1024 });
  assert.deepEqual(slices, [[0, 33]]);
  await assert.rejects(inspectLocalOcrImage(pngHeader(4096, 1025)), /Mi piksel/);
  await assert.rejects(inspectLocalOcrImage(new File([new Uint8Array(33)], "forged.png", { type: "image/png" })), /PNG başlığı/);
});

test("copies only pixels inside reviewed rectangle and clears temporary output", () => {
  const image = { width: 101, height: 53 };
  const edges = { left: 10, top: 20, right: 90, bottom: 80 };
  assert.deepEqual(localOcrRegion(image, edges), { x: 11, y: 11, width: 79, height: 31 });
  assert.equal(localOcrRegion(image, { ...wholeImage, left: 100 }), null);
  assert.equal(localOcrRegion(image, { ...wholeImage, right: 100.1 }), null);
  const draws = [];
  const canvas = { width: 0, height: 0,
    getContext() { return { fillRect: (...args) => draws.push(args), drawImage: (...args) => draws.push(args) }; },
    toDataURL() { return "data:image/png;base64,selected-only"; },
  };
  assert.equal(encodeLocalOcrRegion(image, edges, () => canvas), "selected-only");
  assert.deepEqual(draws, [[0,0,79,31], [image,11,11,79,31,0,0,79,31]]);
  assert.equal(canvas.width, 0);
  assert.equal(canvas.height, 0);
});

test("downscaling has no access to the original pixels outside the crop", () => {
  const image = { width: 3000, height: 1000 };
  const draws = [];
  const fakeCanvas = () => ({ width: 0, height: 0,
    getContext() { const target = this; return { fillRect() {}, drawImage: (...args) => draws.push({target, args}) }; },
    toDataURL() { return "data:image/png;base64,selected-only"; },
  });
  const result = encodeLocalOcrRegion(image, { left: 10, top: 10, right: 90, bottom: 90 }, fakeCanvas);
  assert.equal(result, "selected-only");
  assert.deepEqual(draws[0].args, [image,300,100,2400,800,0,0,2400,800]);
  assert.deepEqual(draws[1].args, [draws[0].target,0,0,1280,427]);
  assert.notEqual(draws[0].target, draws[1].target);
  assert.equal(draws[0].target.width, 0);
  assert.equal(draws[1].target.width, 0);
});

test("mounted image drawer only calls existing OCR after explicit region action", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../src/components/LocalImageRegionOcr.tsx", import.meta.url), "utf8");
  assert.match(app, /imageReview=\{<>[^\n]*<LocalImageRegionOcr \/>/);
  assert.match(panel, /image_base64: encodeLocalOcrRegion\(image, edges\), language, confirmed: true/);
  assert.match(panel, /onClick=\{\(\) => void readRegion\(\)\}/);
  assert.match(panel, /useState\(false\)/);
  assert.match(panel, /!image \|\| !confirmed/);
  assert.match(panel, /disabled=\{!region \|\| !confirmed \|\| working !== null\}/);
  assert.match(panel, /setEdges\(previous => \(\{ \.\.\.previous, \[edge\]: value \}\)\);\s+setConfirmed\(false\)/);
  assert.match(panel, /bitmap\.current\?\.close\(\)/);
  assert.match(panel, /attributeFilter: \["hidden"\]/);
  assert.doesNotMatch(panel, /getDisplayMedia|getUserMedia|fetch\(|localStorage|createObjectURL/);
});

test("keyboard-ready presets expose only bounded crop choices and identify the current frame", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const { fileURLToPath } = await import("node:url");
  const { OCR_REGION_PRESETS, INITIAL_OCR_REGION } = await import("../src/vision/localImageRegion.ts");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  try {
    const { default: Panel, OcrRegionPresetPicker } = await server.ssrLoadModule("/src/components/LocalImageRegionOcr.tsx");
    const idle = renderToStaticMarkup(React.createElement(Panel));
    assert.match(idle, /Görselin seçili bölgesinden metin/);
    assert.doesNotMatch(idle, /Hızlı bölge seçimi/);
    const props = { size: { width: 100, height: 100 }, edges: INITIAL_OCR_REGION, disabled: false, onSelect() {} };
    const html = renderToStaticMarkup(React.createElement(OcrRegionPresetPicker, props));
    assert.match(html, /type="button"[^>]+aria-pressed="false">Üst bölüm/);
    assert.match(html, /type="button"[^>]+aria-pressed="true">Orta kutu/);
    assert.match(html, /type="button"[^>]+aria-pressed="false">Alt bölüm/);
    const tiny = renderToStaticMarkup(React.createElement(OcrRegionPresetPicker, { ...props, size: { width: 1, height: 1 }, disabled: true }));
    assert.match(tiny, /<fieldset disabled=""/);
    assert.equal((tiny.match(/<button[^>]+disabled=""/g) ?? []).length, 3);
    assert.deepEqual(OCR_REGION_PRESETS.map(preset => localOcrRegion(props.size, preset.edges)), [
      { x: 0, y: 0, width: 100, height: 60 },
      { x: 25, y: 25, width: 50, height: 50 },
      { x: 0, y: 40, width: 100, height: 60 },
    ]);
  } finally { await server.close(); }
});

test("applying a crop preset invalidates previous consent and never invokes OCR directly", () => {
  const panel = readFileSync(new URL("../src/components/LocalImageRegionOcr.tsx", import.meta.url), "utf8");
  const callback = panel.match(/<OcrRegionPresetPicker[^\n]*onSelect=\{next => \{([\s\S]*?)\}\} \/>/)?.[1];
  assert.ok(callback);
  assert.match(callback, /if \(active.current \|\| !localOcrRegion\(size, next\)\) return;/);
  assert.match(callback, /setEdges\(next\);\s+setConfirmed\(false\);[\s\S]*setResult\(""\);/);
  assert.doesNotMatch(callback, /readRegion|readSelectedLocalPng|encodeLocalOcrRegion/);
});
