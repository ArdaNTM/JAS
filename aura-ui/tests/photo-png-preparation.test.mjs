import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync, inflateSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { encodeEditedPhoto, drawPhotoComparison } from "../src/image/photoPixelComparison.ts";
import { createPhotoPngPreparation, verifyPhotoPng } from "../src/image/photoPngPreparation.ts";

function crc32(bytes) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type, "ascii");
  const frame = Buffer.alloc(data.length + 12);
  frame.writeUInt32BE(data.length);
  name.copy(frame, 4);
  data.copy(frame, 8);
  frame.writeUInt32BE(crc32(frame.subarray(4, -4)), frame.length - 4);
  return frame;
}
function makePng(w, h, rgba) {
  const info = Buffer.alloc(13);
  info.writeUInt32BE(w); info.writeUInt32BE(h, 4); info[8] = 8; info[9] = 6;
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.subarray(y * w * 4, (y + 1) * w * 4)).copy(rows, 1 + y * (w * 4 + 1));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", info),
    chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
function canvasFixture(emitPng) {
  let pixels;
  return {
    getContext: () => ({
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: image => { pixels = image.data; },
    }),
    toBlob(emit, type) { emitPng(() => emit(new Blob([makePng(this.width, this.height, pixels)], { type }))); },
    pixels: () => pixels,
  };
}

test("prepare local PNG only from current rendered pixels; independent IDAT reopen preserves alpha and original", async () => {
  const original = [10, 20, 30, 255, 40, 50, 60, 128, 70, 80, 90, 0, 100, 110, 120, 255];
  const source = { width: 2, height: 2, data: Uint8ClampedArray.from(original) };
  const settings = { mode: "original", brightness: 20, contrast: 0, channels: { red: 48, green: 0, blue: 0 } };
  const preview = canvasFixture();
  assert.ok(drawPhotoComparison(preview, source, settings, "split", 50));
  assert.deepEqual([...preview.pixels().slice(0, 4)], original.slice(0, 4));
  let encoded;
  assert.equal(encodeEditedPhoto(source, settings, blob => { encoded = blob; }, () => canvasFixture(run => run())), true);
  assert.equal(await verifyPhotoPng(encoded, 2, 1), null);
  const bytes = Buffer.from(await encoded.arrayBuffer());
  assert.equal(await verifyPhotoPng(new Blob([bytes.subarray(0, -1)], { type: "image/png" }), 2, 2), null);
  assert.equal(await verifyPhotoPng(new Blob([bytes], { type: "image/jpeg" }), 2, 2), null);
  assert.strictEqual(await verifyPhotoPng(encoded, 2, 2), encoded);
  assert.equal(bytes.toString("ascii", 37, 41), "IDAT");
  const rows = [...inflateSync(bytes.subarray(41, 41 + bytes.readUInt32BE(33)))];
  assert.deepEqual(rows.slice(0, 9), [0, 84, 46, 56, 255, 114, 76, 86, 128]);
  assert.deepEqual(rows.slice(9), [0, 96, 106, 116, 0, 174, 136, 146, 255]);
  assert.deepEqual([...source.data], original);
});

test("an invalidated asynchronous encode cannot recover a ready button and save is a separate one-use step", async () => {
  const gate = createPhotoPngPreparation();
  const first = gate.begin(4, 1);
  assert.equal(gate.begin(4, 1), null);
  assert.equal(gate.take(first, 4, 1), false);
  gate.invalidate();
  const replacement = gate.begin(4, 2);
  assert.equal(gate.prepared(first, 4, 2), false);
  assert.equal(gate.prepared(replacement, 5, 2), false);
  assert.equal(gate.prepared(replacement, 4, 2), true);
  assert.equal(gate.prepared(replacement, 4, 2), false);
  assert.equal(gate.take(replacement, 4, 1), false);
  assert.equal(gate.take(replacement, 4, 2), true);
  assert.equal(gate.take(replacement, 4, 2), false);
  assert.ok(gate.begin(4, 2));

  const source = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
  assert.match(source, /preparePng[\s\S]+verifyPhotoPng[\s\S]+function savePng\(\)/);
  assert.doesNotMatch(source.slice(source.indexOf("  function preparePng()"), source.indexOf("  function savePng()")), /createObjectURL|\.click\(/);
  for (const label of ["PNG kopyasını hazırla", "Hazırlanan PNG kopyasını indir", "Hazırlanan kopyadan vazgeç"]) assert.ok(source.includes(label));
  for (const firstLine of ["function clear() {", "async function load(file: File) {"]) assert.ok(source.includes(firstLine + "\n    discardPng();"));
  assert.match(source, /generation.current\+\+; pngGate.invalidate\(\)/);
});
