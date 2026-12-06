import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createPhotoComparisonRenderer, drawPhotoComparison, encodeEditedPhoto, measurePhotoDifference, measureNewPhotoClipping } from "../src/image/photoPixelComparison.ts";

function canvasFixture() {
  let pixels, mime;
  const canvas = {
    getContext(type) {
      assert.equal(type, "2d");
      return {
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: (image, x, y) => { assert.deepEqual([x, y], [0, 0]); pixels = [...image.data]; },
      };
    },
    toBlob(emit, type) { mime = type; emit(new Blob([Uint8Array.from(pixels)], { type })); },
  };
  return { canvas, pixels: () => pixels, mime: () => mime };
}

test("actual local compositor paints alpha-weighted difference and encodes edited RGBA on a separate canvas", async () => {
  const data = new Uint8ClampedArray([10, 20, 30, 255, 10, 20, 30, 128, 10, 20, 30, 0]);
  const source = { width: 3, height: 1, data };
  const settings = { mode: "original", brightness: 20, contrast: 0 };
  const preview = canvasFixture(), exported = canvasFixture();
  const result = drawPhotoComparison(preview.canvas, source, settings, "difference");
  assert.deepEqual(result.stats, { visible: 2, changed: 2, peak: 26 });
  const expectedOverlay = [34, 211, 238, 26, 34, 211, 238, 13, 0, 0, 0, 0];
  assert.deepEqual(preview.pixels(), expectedOverlay);
  let emitted;
  assert.equal(encodeEditedPhoto(source, settings, blob => { emitted = blob; }, () => exported.canvas), true);
  assert.equal(exported.mime(), "image/png");
  const expectedEdited = [36, 46, 56, 255, 36, 46, 56, 128, 36, 46, 56, 0];
  assert.deepEqual([...new Uint8Array(await emitted.arrayBuffer())], expectedEdited);
  assert.deepEqual(preview.pixels(), expectedOverlay);
  assert.deepEqual([...source.data], [10, 20, 30, 255, 10, 20, 30, 128, 10, 20, 30, 0]);
  assert.equal(measurePhotoDifference(data, Uint8ClampedArray.from([1, 2, 3, 4])), null);
  const transparentChange = new Uint8ClampedArray(data); transparentChange[8] = 250;
  assert.deepEqual(measurePhotoDifference(data, transparentChange).stats, { visible: 2, changed: 0, peak: 0 });
  assert.equal(drawPhotoComparison(preview.canvas, { width: 1281, height: 1, data }, settings, "difference"), null);
});

test("production Turkish photo control is opt-in and does not turn the difference into an output mode", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Studio, PhotoDifferenceControl } = await vite.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const calls = [];
    const props = { show: false, busy: false, stats: null, onToggle: value => calls.push(value) };
    assert.doesNotMatch(renderToStaticMarkup(createElement(Studio)), /Sonra görünümünde piksel farkını göster/);
    const off = renderToStaticMarkup(createElement(PhotoDifferenceControl, props));
    assert.match(off, /Sonra görünümünde piksel farkını göster/);
    assert.doesNotMatch(off, /role="status"/);
    PhotoDifferenceControl(props).props.children[0].props.children[0].props.onChange({ currentTarget: { checked: true } });
    PhotoDifferenceControl({ ...props, busy: true }).props.children[0].props.children[0].props.onChange({ currentTarget: { checked: false } });
    assert.deepEqual(calls, [true]);
    const on = renderToStaticMarkup(createElement(PhotoDifferenceControl, { ...props, show: true, stats: { visible: 2, changed: 1, peak: 20 } }));
    assert.match(on, /PNG kopyasında maske yoktur/);
    assert.match(on, /2 görünür pikselden 1 tanesi değişti/);
    const studio = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
    assert.match(studio, /comparisonRenderer\.draw\(canvas, source, settings, previewMode, splitPosition, activeReference\)/);
    assert.match(studio, /encodeEditedPhoto\(source, settings, blob =>/);
  } finally { await vite.close(); }
});

test("new clipping isolates only newly saturated channels and retains per-pixel source alpha", async () => {
  const data = new Uint8ClampedArray([
    30, 128, 128, 128, 128, 220, 128, 255, 30, 220, 128, 255,
    0, 255, 128, 255, 30, 220, 128, 0,
  ]);
  const source = { width: 5, height: 1, data };
  const settings = { mode: "original", brightness: 0, contrast: 100 };
  const preview = canvasFixture(), actual = canvasFixture();
  const result = drawPhotoComparison(preview.canvas, source, settings, "clipping");
  assert.deepEqual(result, { stats: null, clipping: { shadow: 1, highlight: 1, mixed: 1 } });
  assert.deepEqual(preview.pixels(), [88,158,255,128,255,195,72,255,231,103,226,255,0,0,0,0,0,0,0,0]);
  let emitted;
  assert.equal(encodeEditedPhoto(source, settings, blob => { emitted = blob; }, () => actual.canvas), true);
  assert.deepEqual([...new Uint8Array(await emitted.arrayBuffer())],
    [0,128,128,128,128,255,128,255,0,255,128,255,0,255,128,255,0,255,128,0]);
  assert.equal(measureNewPhotoClipping(data, new Uint8ClampedArray(4)), null);
  assert.deepEqual(measureNewPhotoClipping(data, data).clipping, { shadow: 0, highlight: 0, mixed: 0 });
  assert.deepEqual(measureNewPhotoClipping(Uint8ClampedArray.from([0, 255, 0, 255]),
    Uint8ClampedArray.from([255, 0, 0, 255])).clipping, { shadow: 0, highlight: 0, mixed: 1 });
});

test("production clipping control exposes disjoint Turkish counts and remains display-only", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { PhotoClippingControl } = await vite.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const calls = [];
    const props = { show: false, busy: false, stats: null, onToggle: value => calls.push(value) };
    const off = renderToStaticMarkup(createElement(PhotoClippingControl, props));
    assert.match(off, /Yeni renk kanalı kırpılmasını göster/);
    assert.doesNotMatch(off, /role="status"/);
    PhotoClippingControl(props).props.children[0].props.children[0].props.onChange({ currentTarget: { checked: true } });
    PhotoClippingControl({ ...props, busy: true }).props.children[0].props.children[0].props.onChange({ currentTarget: { checked: false } });
    assert.deepEqual(calls, [true]);
    const on = renderToStaticMarkup(createElement(PhotoClippingControl, { ...props, show: true, stats: { shadow: 1, highlight: 2, mixed: 3 } }));
    assert.match(on, /PNG kopyasında maske yoktur/);
    assert.match(on, /Aynı sınırda kalan kanallar ve tam saydam pikseller sayılmaz/);
    assert.match(on, /Yalnız gölge \(mavi\): 1 · Yalnız parlak alan \(sarı\): 2 · İkisi birden \(mor\): 3 piksel/);
  } finally { await vite.close(); }
});


test("split comparison selects the original left columns and edited right columns on every row", async () => {
  const sourceBytes = [
    10,20,30,255, 40,50,60,128, 70,80,90,0,
    90,80,70,0, 60,50,40,47, 30,20,10,255,
  ];
  const source = { width: 3, height: 2, data: Uint8ClampedArray.from(sourceBytes) };
  const settings = { mode: "original", brightness: 20, contrast: 0 };
  const preview = canvasFixture(), exported = canvasFixture();
  assert.deepEqual(drawPhotoComparison(preview.canvas, source, settings, "split", 33), { stats: null, clipping: null });
  assert.equal(preview.canvas.width, 3);
  assert.equal(preview.canvas.height, 2);
  assert.deepEqual(preview.pixels(), [
    10,20,30,255, 66,76,86,128, 96,106,116,0,
    90,80,70,0, 86,76,66,47, 56,46,36,255,
  ]);
  assert.equal(drawPhotoComparison(preview.canvas, source, settings, "split", -1), null);
  assert.equal(drawPhotoComparison(preview.canvas, source, settings, "split", 50.5), null);
  assert.equal(drawPhotoComparison(preview.canvas, source, settings, "split", 101), null);
  drawPhotoComparison(preview.canvas, source, settings, "split", 100);
  assert.deepEqual(preview.pixels(), sourceBytes);
  const fullyEdited = [
    36,46,56,255, 66,76,86,128, 96,106,116,0,
    116,106,96,0, 86,76,66,47, 56,46,36,255,
  ];
  let emitted;
  assert.equal(encodeEditedPhoto(source, settings, blob => { emitted = blob; }, () => exported.canvas), true);
  assert.equal(exported.mime(), "image/png");
  assert.deepEqual([...new Uint8Array(await emitted.arrayBuffer())], fullyEdited);
  assert.deepEqual(preview.pixels(), sourceBytes);
  assert.deepEqual([...source.data], sourceBytes);
  drawPhotoComparison(preview.canvas, source, settings, "split", 0);
  assert.deepEqual(preview.pixels(), fullyEdited);
});

test("production split control exposes a Turkish native range only when selected", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Studio, PhotoSplitControl } = await vite.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const calls = [];
    const props = { show: false, percent: 35, busy: false, onToggle: value => calls.push(value), onMove: value => calls.push(value) };
    assert.doesNotMatch(renderToStaticMarkup(createElement(Studio)), /Önceyi ve sonrayı tek görüntüde karşılaştır/);
    const off = renderToStaticMarkup(createElement(PhotoSplitControl, props));
    assert.match(off, /Önceyi ve sonrayı tek görüntüde karşılaştır/);
    assert.doesNotMatch(off, /type="range"/);
    PhotoSplitControl(props).props.children[0].props.children[0].props.onChange({ currentTarget: { checked: true } });
    const onProps = { ...props, show: true };
    const on = renderToStaticMarkup(createElement(PhotoSplitControl, onProps));
    assert.match(on, /type="range"/);
    assert.match(on, /Sol tarafta yüzde 35 önce, sağ tarafta yüzde 65 sonra/);
    assert.match(on, /PNG kopyasının tamamı güncel düzenlemeyi içerir/);
    const range = p => PhotoSplitControl(p).props.children[1].props.children[0].props.children.at(-1).props;
    range(onProps).onChange({ currentTarget: { valueAsNumber: 64 } });
    range(onProps).onChange({ currentTarget: { valueAsNumber: NaN } });
    const blocked = range({ ...onProps, busy: true });
    assert.equal(blocked.disabled, true);
    blocked.onChange({ currentTarget: { valueAsNumber: 22 } });
    assert.deepEqual(calls, [true, 64]);
  } finally { await vite.close(); }
});

test("moving the divider reuses one adjusted raster; changing image, settings, or view invalidates it", () => {
  const renderer = createPhotoComparisonRenderer(), preview = canvasFixture();
  const first = { width: 2, height: 1, data: Uint8ClampedArray.from([10,20,30,255,40,50,60,128]) };
  const second = { width: 2, height: 1, data: Uint8ClampedArray.from([70,80,90,255,90,80,70,128]) };
  let computations = 0;
  const settings = { mode: "original", get brightness() { computations++; return 20; }, contrast: 0 };
  renderer.draw(preview.canvas, first, settings, "split", 0);
  assert.deepEqual(preview.pixels(), [36,46,56,255,66,76,86,128]);
  renderer.draw(preview.canvas, first, settings, "split", 50);
  assert.deepEqual(preview.pixels(), [10,20,30,255,66,76,86,128]);
  assert.equal(computations, 1);
  renderer.draw(preview.canvas, second, settings, "split", 50);
  assert.deepEqual(preview.pixels(), [70,80,90,255,116,106,96,128]);
  assert.equal(computations, 2);
  const dark = { mode: "original", brightness: -20, contrast: 0 };
  renderer.draw(preview.canvas, second, dark, "split", 50);
  assert.deepEqual(preview.pixels(), [70,80,90,255,64,54,44,128]);
  renderer.draw(preview.canvas, second, settings, "split", 50);
  assert.equal(computations, 3);
  renderer.draw(preview.canvas, second, dark, "edited", 50);
  renderer.draw(preview.canvas, second, settings, "split", 50);
  assert.equal(computations, 4);
  renderer.clear();
  renderer.draw(preview.canvas, second, settings, "split", 0);
  assert.equal(computations, 5);
});

test("pinned revision uses its own exact left pixels; source, masks and PNG remain isolated", async () => {
  const renderer = createPhotoComparisonRenderer(), preview = canvasFixture(), exported = canvasFixture();
  const original = [50,60,70,128,100,110,120,255];
  const source = { width: 2, height: 1, data: Uint8ClampedArray.from(original) };
  const replaced = { width: 2, height: 1, data: Uint8ClampedArray.from(original) };
  const current = { mode: "original", brightness: 20, contrast: 0 };
  let computations = 0;
  const settings = { mode: "original", get brightness() { computations++; return -20; }, contrast: 0 };
  const reference = { source, settings };
  renderer.draw(preview.canvas, source, current, "split", 50, reference);
  assert.deepEqual(preview.pixels(), [24,34,44,128,126,136,146,255]);
  renderer.draw(preview.canvas, source, current, "split", 100, reference);
  assert.deepEqual(preview.pixels(), [24,34,44,128,74,84,94,255]);
  assert.equal(computations, 1);
  renderer.draw(preview.canvas, replaced, current, "split", 50, reference);
  assert.deepEqual(preview.pixels(), [50,60,70,128,126,136,146,255]);
  const difference = renderer.draw(preview.canvas, source, current, "difference", 50, reference);
  assert.deepEqual(difference.stats, { visible: 2, changed: 2, peak: 26 });
  let emitted;
  assert.equal(encodeEditedPhoto(source, current, blob => { emitted = blob; }, () => exported.canvas), true);
  assert.deepEqual([...new Uint8Array(await emitted.arrayBuffer())], [76,86,96,128,126,136,146,255]);
  assert.deepEqual([...source.data], original);
});

test("production reference controls only pin or clear on an explicit available action", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { PhotoReferenceControls } = await vite.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const calls = [];
    const props = { busy: false, pinned: true, same: true, onPin: () => calls.push("pin"), onClear: () => calls.push("clear") };
    const locked = renderToStaticMarkup(createElement(PhotoReferenceControls, props));
    assert.match(locked, /disabled="">Güncel düzenlemeyi referans yap/);
    assert.match(locked, /İki taraf aynı düzenlemede/);
    PhotoReferenceControls(props).props.children[0].props.onClick();
    PhotoReferenceControls({ ...props, same: false }).props.children[0].props.onClick();
    PhotoReferenceControls({ ...props, busy: true }).props.children[1].props.onClick();
    PhotoReferenceControls(props).props.children[1].props.onClick();
    assert.deepEqual(calls, ["pin", "clear"]);
    const code = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
    assert.match(code, /activeReference = reference\?\.source === source/);
    assert.match(code, /setReference\(null\);\s*setSource\(ctx\.getImageData/);
    assert.match(code, /encodeEditedPhoto\(source, settings, blob =>/);
  } finally { await vite.close(); }
});

test("Turkish reference actions take only the selected group as one undoable export revision", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Studio, PhotoReferenceApplyControls } = await vite.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const { addPhotoAdjustment, applyPhotoReference, beginPhotoHistory, photoReferenceChanges, stepPhotoAdjustment } =
      await import("../src/image/photoAdjustmentHistory.ts");
    const sourceBytes = [80, 90, 100, 255, 80, 90, 100, 128, 80, 90, 100, 0];
    const source = { width: 3, height: 1, data: Uint8ClampedArray.from(sourceBytes) };
    const initial = beginPhotoHistory();
    const reference = { ...initial.current, contrast: 0, brightness: 20 };
    const live = { ...initial.current, brightness: 4, softLight: { strength: -35, horizontal: 0, vertical: 50, spread: 38 } };
    let history = addPhotoAdjustment(initial, live, "brightness");
    const calls = [];
    const props = { changes: photoReferenceChanges(history.current, reference), busy: false, buttonClass: "",
      onApply: scope => { calls.push(scope); history = applyPhotoReference(history, reference, scope); } };
    const click = (p, index) => PhotoReferenceApplyControls(p).props.children.at(-1).props.children[index].props.onClick();
    assert.doesNotMatch(renderToStaticMarkup(createElement(Studio)), /Sabitlenen düzenlemeden ayar al/);
    const markup = renderToStaticMarkup(createElement(PhotoReferenceApplyControls, props));
    for (const label of ["Yalnız renk ayarlarını al", "Yalnız bölgesel ışığı al", "Tüm ayarları al"]) assert.match(markup, new RegExp(label));
    click({ ...props, busy: true }, 0);
    click(props, 0);
    assert.deepEqual(calls, ["color"]);
    assert.equal(history.past.length, 2);
    assert.equal(history.group, null);
    assert.deepEqual(history.current, { ...live, brightness: 20 });
    const output = async settings => {
      let blob;
      const out = canvasFixture();
      assert.equal(encodeEditedPhoto(source, settings, result => { blob = result; }, () => out.canvas), true);
      assert.equal(out.mime(), "image/png");
      return [...new Uint8Array(await blob.arrayBuffer())];
    };
    const merged = await output(history.current);
    const previous = await output(live);
    const pinned = await output(reference);
    assert.notDeepEqual(merged, previous);
    assert.notDeepEqual(merged, pinned);
    assert.deepEqual(merged.filter((_, n) => n % 4 === 3), [255, 128, 0]);
    assert.deepEqual([...source.data], sourceBytes);
    assert.deepEqual(await output(stepPhotoAdjustment(history, "undo").current), previous);
    const afterColor = { ...props, changes: photoReferenceChanges(history.current, reference) };
    click(afterColor, 0);
    click(afterColor, 1);
    assert.deepEqual(calls, ["color", "light"]);
    assert.deepEqual(await output(history.current), pinned);
    assert.strictEqual(applyPhotoReference(history, { ...reference, softLight: { ...reference.softLight } }, "all"), history);
    const restored = applyPhotoReference(addPhotoAdjustment(initial, live), reference, "all");
    assert.deepEqual(restored.current, reference);
    assert.deepEqual(stepPhotoAdjustment(restored, "undo").current, live);
    assert.deepEqual(stepPhotoAdjustment(stepPhotoAdjustment(restored, "undo"), "redo").current, reference);
    const code = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
    assert.match(code, /showSplit && referenceChanges && <PhotoReferenceApplyControls/);
    assert.match(code, /renderedGeneration !== generation.current \|\| renderedRevision !== revision.current/);
    assert.match(code, /setHistory\(current => applyPhotoReference\(current, activeReference.settings, scope\)\)/);
  } finally { await vite.close(); }
});
