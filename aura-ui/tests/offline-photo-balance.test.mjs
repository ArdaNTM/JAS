import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as photo from "../src/image/offlinePhoto.ts";
import { decodeSilhouetteFixture, rgbaFixturePng } from "../benchmarks/silhouette-png-fixture.mjs";

const width = 5, height = 5;
const pixel = (buffer, x, y) => [...buffer.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];
function original() {
  const values = Uint8ClampedArray.from({ length: 4 * width * height }, (_, i) => [120, 100, 80, 255][i % 4]);
  values.set([96, 80, 64, 128], 0);
  values.set([42, 63, 84, 0], 4);
  return values;
}

test("a uniform neutral sample removes the cast, preserves alpha/source and fences unreliable samples", () => {
  const bytes = original(), dimensions = { width, height };
  const neutralBalance = photo.sampleNeutralBalance(bytes, dimensions, 2, 2);
  assert.deepEqual(neutralBalance, [5 / 6, 1, 1.25]);
  const settings = { mode: "original", brightness: 0, contrast: 0 };
  const corrected = photo.adjustPhoto(bytes, { ...settings, neutralBalance }, dimensions);
  assert.deepEqual(pixel(corrected, 2, 2), [100, 100, 100, 255]);
  assert.deepEqual(pixel(corrected, 0, 0), [80, 80, 80, 128]);
  assert.deepEqual(pixel(corrected, 1, 0), [42, 63, 84, 0]);
  assert.deepEqual(bytes, original());
  assert.deepEqual(photo.adjustPhoto(bytes, { ...settings, neutralBalance: [1, Infinity, 4] }), bytes);
  for (const [x, y] of [[0, 2], [4, 2], [2, 4], [2, 0], [1.5, 2], [NaN, 2]]) {
    assert.equal(photo.sampleNeutralBalance(bytes, dimensions, x, y), null);
  }
  assert.equal(photo.sampleNeutralBalance(bytes, { width: 3, height: 5 }, 2, 2), null);
  const clipped = original();
  for (const x of [1, 2, 3]) clipped.set([255, 255, 255, 255], (width + x) * 4);
  assert.equal(photo.sampleNeutralBalance(clipped, dimensions, 2, 2), null);
  clipped.set([120, 100, 80, 255], (width + 1) * 4); // Seven qualified pixels suffice.
  assert.deepEqual(photo.sampleNeutralBalance(clipped, dimensions, 2, 2), neutralBalance);
  clipped.set([40, 100, 180, 255], (width + 1) * 4); // Same mean, nonuniform channel values.
  assert.equal(photo.sampleNeutralBalance(clipped, dimensions, 2, 2), null);
  const transparent = original();
  for (const x of [1, 2, 3]) transparent[(width + x) * 4 + 3] = 90;
  assert.equal(photo.sampleNeutralBalance(transparent, dimensions, 2, 2), null);
});

function mountStudio() {
  const source = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const canvas = () => ({
    width, height, image: null,
    getContext() { const target = this; return {
      drawImage(bitmap) { target.image = { width, height, data: bitmap.rgba }; },
      getImageData() { return target.image; },
      createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
      putImageData(value) { target.image = value; },
    }; },
    toBlob(callback, mime) {
      assert.equal(mime, "image/png");
      callback(rgbaFixturePng(this.width, this.height, this.image.data));
    },
  });
  const states = [], refs = [], downloads = [], handles = [canvas(), canvas()];
  let s, r, currentBlob, bitmapCloses = 0;
  const effects = [];
  const jsx = (type, props) => ({ type, props });
  const react = { useState(value) {
    const id = s++;
    if (!(id in states)) states[id] = value;
    return [states[id], next => { states[id] = typeof next === "function" ? next(states[id]) : next; }];
  }, useRef(value) { const id = r++; return refs[id] ??= { current: handles[id] ?? value }; },
    useEffect(effect) { effects.push(effect); } };
  const mod = { exports: {} };
  new Function("require", "module", "exports", "createImageBitmap", "document", "URL", "window", "requestAnimationFrame", outputText)(
    id => id === "react" ? react : id === "react/jsx-runtime" ? { jsx, jsxs: jsx } : photo, mod, mod.exports,
    async input => {
      const decoded = await decodeSilhouetteFixture(input);
      return { ...decoded, close() { bitmapCloses++; } };
    },
    { createElement(tag) {
      if (tag === "canvas") return canvas();
      assert.equal(tag, "a");
      return { click() { downloads.push({ name: this.download, file: currentBlob }); } };
    } },
    { createObjectURL(blob) { currentBlob = blob; return "blob:local"; }, revokeObjectURL() { currentBlob = null; } },
    { setTimeout(cb) { cb(); } },
    cb => { cb(); return 1; },
  );
  return { render() {
    s = r = 0;
    const tree = mod.exports.default();
    for (const effect of effects.splice(0)) effect();
    return tree;
  }, previews: handles, downloads, bitmapCloses: () => bitmapCloses };
}
const content = n => Array.isArray(n) ? n.map(content).join("") : n?.props ? content(n.props.children) : (n ?? "");
function find(n, predicate) {
  if (Array.isArray(n)) return n.map(v => find(v, predicate)).find(Boolean);
  return n?.props ? (predicate(n) ? n : find(n.props.children, predicate)) : undefined;
}

test("production local photo handlers preview, correct and download separate reopened PNG copies", async () => {
  const studio = mountStudio();
  const file = rgbaFixturePng(width, height, original());
  const fileBytes = new Uint8Array(await file.arrayBuffer());
  const button = name => find(studio.render(), n => n.type === "button" && content(n) === name);
  const apply = "Renk dengesini uygula", download = "PNG kopyasını indir";
  assert.equal(button(apply), undefined);
  const input = find(studio.render(), n => n.props.type === "file");
  input.props.onChange({ currentTarget: { files: [file], value: "seçildi" } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(studio.bitmapCloses(), 1);
  button(apply).props.onClick();
  assert.match(content(studio.render()), /Geçerli örnek bulunamadı/u);
  const pointer = find(studio.render(), n => n.props["aria-label"] === "Değiştirilmemiş önizleme");
  pointer.props.onClick({ clientX: 35, clientY: 45, currentTarget: {
    getBoundingClientRect() { return { left: 10, top: 20, width: 50, height: 50 }; },
  } });
  const inputs = n => find(studio.render(), item => item.type === "label" && content(item).startsWith(n));
  const xy = label => find(inputs(label), n => n.props.type === "number");
  assert.equal(xy("Yatay örnek konumu").props.value, "2");
  assert.equal(xy("Dikey örnek konumu").props.value, "2");
  button(apply).props.onClick();
  assert.match(content(studio.render()), /Renk dengesi uygulandı: X 2, Y 2/u);
  assert.deepEqual(pixel(studio.previews[0].image.data, 2, 2), [120, 100, 80, 255]);
  assert.deepEqual(pixel(studio.previews[1].image.data, 2, 2), [100, 100, 100, 255]);
  button(download).props.onClick();
  xy("Yatay örnek konumu").props.onChange({ currentTarget: { value: "3" } });
  button(apply).props.onClick();
  assert.match(content(studio.render()), /Renk dengesi uygulandı: X 3, Y 2/u);
  button("Renk dengesini kaldır").props.onClick();
  button(download).props.onClick();
  assert.deepEqual(studio.downloads.map(v => v.name), ["aura-duzenlenmis-kopya.png", "aura-duzenlenmis-kopya.png"]);
  const [adjusted, restored] = await Promise.all(studio.downloads.map(v => decodeSilhouetteFixture(v.file)));
  assert.deepEqual(pixel(adjusted.rgba, 2, 2), [100, 100, 100, 255]);
  assert.deepEqual(pixel(adjusted.rgba, 0, 0), [80, 80, 80, 128]);
  assert.deepEqual(restored.rgba, original());
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), fileBytes);
});


test("retained sampling, apply and download handlers cannot affect or export a replaced source", async () => {
  const ui = mountStudio();
  const button = name => find(ui.render(), n => n.type === "button" && content(n) === name);
  const control = key => find(ui.render(), n => n.props["aria-label"] === key);
  const resolveRead = () => new Promise(resolve => setImmediate(resolve));
  function select(bytes) {
    find(ui.render(), n => n.props.type === "file").props.onChange({
      currentTarget: { files: [rgbaFixturePng(width, height, bytes)], value: "seçildi" },
    });
  }
  function setPoint(click) {
    click({ clientX: 35, clientY: 45, currentTarget: {
      getBoundingClientRect() { return { left: 10, top: 20, width: 50, height: 50 }; },
    } });
  }
  select(original());
  await resolveRead();
  const oldPointer = control("Değiştirilmemiş önizleme").props.onClick;
  setPoint(oldPointer);
  const oldApply = button("Renk dengesini uygula").props.onClick;
  const oldDownload = button("PNG kopyasını indir").props.onClick;
  const replacement = Uint8ClampedArray.from({ length: 4 * width * height }, (_, i) => [70, 90, 110, 255][i % 4]);
  select(replacement);
  oldApply(); oldDownload(); setPoint(oldPointer);
  await resolveRead();
  oldApply(); oldDownload(); setPoint(oldPointer);
  ui.render();
  assert.equal(ui.downloads.length, 0);
  assert.deepEqual(ui.previews[0].image.data, replacement);
  assert.deepEqual(ui.previews[1].image.data, replacement);
  assert.equal(find(ui.render(), n => n.props.type === "number").props.value, "");
  setPoint(control("Değiştirilmemiş önizleme").props.onClick);
  button("Renk dengesini uygula").props.onClick();
  button("PNG kopyasını indir").props.onClick();
  assert.equal(ui.downloads.length, 1);
  assert.deepEqual(pixel((await decodeSilhouetteFixture(ui.downloads[0].file)).rgba, 2, 2), [90, 90, 90, 255]);
});
