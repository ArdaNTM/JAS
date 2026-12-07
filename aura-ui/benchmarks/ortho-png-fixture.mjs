import { deflateSync, inflateSync } from "node:zlib";
import assert from "node:assert/strict";

const width = 24;
const height = 130;

function chunk(type, data) {
  const block = Buffer.alloc(12 + data.length);
  block.writeUInt32BE(data.length, 0);
  block.write(type, 4);
  data.copy(block, 8);
  let crc = 0xffffffff;
  for (const byte of block.subarray(4, -4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  block.writeUInt32BE((crc ^ 0xffffffff) >>> 0, block.length - 4);
  return block;
}

function picture(name, level, comment, shift) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  const rows = Buffer.alloc((1 + 4 * width) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * (1 + width * 4) + 1 + x * 4;
      rows.set(x < 2 ? [comment.length, 100, 54, 0] : [x === 20 && y === 129 ? 100 + shift : 100, 60, 30, 255], i);
    }
  }
  return new File([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header), chunk("tEXt", Buffer.from("Note\0" + comment)),
    chunk("IDAT", deflateSync(rows, { level })), chunk("IEND", Buffer.alloc(0))],
  name, { type: "image/png" });
}

export async function withOrthographicPngFixture(run, onRead = () => {}) {
  const before = Object.getOwnPropertyDescriptor(globalThis, "document");
  const canvases = [], reads = [];
  let closed = 0;
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement(tag) {
      assert.equal(tag, "canvas");
      let bitmap;
      const canvas = { width: -1, height: -1, getContext(kind, options) {
        assert.equal(kind, "2d"); assert.equal(options.colorSpace, "srgb");
        return {
          drawImage(source, x, y) {
            assert.deepEqual([x, y, canvas.width, canvas.height], [0, 0, width, height]); bitmap = source;
          },
          getImageData(x, y, w, h) {
            assert.equal(x, 0); assert.equal(w, width);
            reads.push([y, h]);
            onRead(y, h);
            return { data: bitmap.rgba.slice(y * width * 4, (y + h) * width * 4) };
          },
        };
      } };
      canvases.push(canvas);
      return canvas;
    },
  } });
  // Independent decoder for this one synthetic PNG layout only. Native browser is not tested here.
  const decode = async image => {
    const png = Buffer.from(await image.arrayBuffer());
    const pieces = [];
    for (let at = 8; at < png.length;) {
      const size = png.readUInt32BE(at);
      if (png.toString("ascii", at + 4, at + 8) === "IDAT") pieces.push(png.subarray(at + 8, at + 8 + size));
      at += 12 + size;
    }
    const original = inflateSync(Buffer.concat(pieces));
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < height; row++) {
      const at = row * (1 + width * 4);
      assert.equal(original[at], 0);
      rgba.set(original.subarray(at + 1, at + 1 + width * 4), row * width * 4);
    }
    return { width, height, rgba, close() { closed++; } };
  };
  try {
    return await run({
      first: picture("ön.png", 0, "ilk", 0),
      sameView: picture("yan.png", 9, "farklı kayıt", 0),
      differentView: picture("bağımsız.png", 6, "aynı boyut", 1),
      decode, reads, canvases, closed: () => closed,
    });
  } finally {
    if (before) Object.defineProperty(globalThis, "document", before);
    else delete globalThis.document;
  }
}
