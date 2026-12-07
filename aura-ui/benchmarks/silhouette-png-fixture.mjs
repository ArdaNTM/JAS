import { deflateSync, inflateSync } from "node:zlib";
import assert from "node:assert/strict";

const signature = Buffer.from([137,80,78,71,13,10,26,10]);
function chunk(type, data) {
  const block = Buffer.alloc(12 + data.length);
  block.writeUInt32BE(data.length, 0); block.write(type, 4); data.copy(block, 8);
  let crc = 0xffffffff;
  for (const byte of block.subarray(4, -4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  block.writeUInt32BE((crc ^ 0xffffffff) >>> 0, block.length - 4);
  return block;
}

export function rgbaFixturePng(width, height, rgba) {
  assert.equal(rgba.length, width * height * 4);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header.set([8, 6], 8);
  const rows = Buffer.alloc((1 + 4 * width) * height);
  for (let y = 0; y < height; y++) rows.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (1 + width * 4) + 1);
  return new File([signature, chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))],
    "örnek.png", { type: "image/png" });
}

export function silhouetteFixturePng(width, height, body, alpha = 255) {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    rgba.set([24, 30, 60, body(x, y) ? alpha : 0], (y * width + x) * 4);
  }
  return rgbaFixturePng(width, height, rgba);
}

export function silhouetteFixtureSet() {
  // Decorative L glyph. Its bottom bar projects in Z one cell forward of the taller spine.
  return {
    front: silhouetteFixturePng(5, 5, (x, row) => row === 4 ? x < 4 : row > 0 && x === 0),
    side: silhouetteFixturePng(4, 5, (z, row) => row === 4 ? z <= 2 : row > 0 && (z === 1 || z === 2)),
    top: silhouetteFixturePng(5, 4, (x, z) => x === 0 ? z <= 2 : x < 4 && z === 0),
  };
}

// Fixture-only decoder, independent of production Canvas, restricted to unfiltered RGBA rows.
export async function decodeSilhouetteFixture(image) {
  const data = Buffer.from(await image.arrayBuffer());
  assert.deepEqual(data.subarray(0, 8), signature);
  const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
  assert.deepEqual([...data.subarray(24, 29)], [8,6,0,0,0]);
  const compressed = [];
  for (let at = 8; at + 12 <= data.length;) {
    const n = data.readUInt32BE(at);
    if (data.toString("ascii", at + 4, at + 8) === "IDAT") compressed.push(data.subarray(at + 8, at + 8 + n));
    at += n + 12;
  }
  const bytes = inflateSync(Buffer.concat(compressed));
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const at = y * (1 + width * 4);
    assert.equal(bytes[at], 0);
    rgba.set(bytes.subarray(at + 1, at + 1 + width * 4), y * width * 4);
  }
  return { width, height, rgba, close() {} };
}
