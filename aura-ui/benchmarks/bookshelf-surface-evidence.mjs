import assert from "node:assert/strict";
import { makeBoxedBookshelf, applyShelfRemoval, previewShelfRemoval, startBoxedBookshelf } from "../src/spatial/boxedBookshelf.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { rgbaFixturePng, decodeSilhouetteFixture } from "./silhouette-png-fixture.mjs";

// Exercise the production exporter in Node, emulating only browser PNG encoding.
export async function makeBookshelfGlbPair(parts) {
  const old = Object.fromEntries(["ImageData", "OffscreenCanvas", "FileReader"].map(key => [key, globalThis[key]]));
  globalThis.ImageData = class {
    constructor(data, width, height) { Object.assign(this, { data, width, height }); }
  };
  globalThis.OffscreenCanvas = class {
    getContext() { return { putImageData: frame => { this.frame = frame; } }; }
    async convertToBlob({ type }) {
      assert.equal(type, "image/png");
      assert.equal(this.frame.width, this.width);
      assert.equal(this.frame.height, this.height);
      return rgbaFixturePng(this.width, this.height, this.frame.data);
    }
  };
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    let disposed = 0;
    const flat = makeBoxedBookshelf(parts), grain = makeBoxedBookshelf(parts, "grain");
    const shared = grain.children[0].material.map;
    assert.ok(grain.children.every(mesh => mesh.material.map === shared));
    shared.addEventListener("dispose", () => disposed++);
    const result = await Promise.all([exportCreativeGlb(flat), exportCreativeGlb(grain)]);
    assert.equal(disposed, 1);
    return result;
  } finally { for (const [key, value] of Object.entries(old)) if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
}

function inspect(buffer) {
  const data = Buffer.from(buffer);
  assert.equal(data.toString("ascii", 0, 4), "glTF");
  assert.equal(data.readUInt32LE(4), 2);
  assert.equal(data.readUInt32LE(8), data.length);
  const jsonEnd = 20 + data.readUInt32LE(12);
  const json = JSON.parse(data.toString("utf8", 20, jsonEnd));
  assert.equal(data.toString("ascii", jsonEnd + 4, jsonEnd + 7), "BIN");
  const bin = data.subarray(jsonEnd + 8);
  const view = index => {
    const { byteLength, byteOffset = 0 } = json.bufferViews[index];
    return bin.subarray(byteOffset, byteOffset + byteLength);
  };
  const accessor = index => {
    const { bufferView, count, componentType, type, min, max } = json.accessors[index];
    return [count, componentType, type, min, max, view(bufferView)];
  };
  return { json, view, nodes: json.nodes.filter(node => "mesh" in node).map(({ name, translation, mesh, extras }) => ({
    name, translation, extras,
    primitives: json.meshes[mesh].primitives.map(({ attributes, indices }) => [Object.fromEntries(
      Object.entries(attributes).map(([name, index]) => [name, accessor(index)])), accessor(indices)]),
  })) };
}

export async function checkBookshelfSurfacePair(parts = startBoxedBookshelf().current) {
  const [flat, grain] = await makeBookshelfGlbPair(parts);
  const a = inspect(flat), b = inspect(grain);
  assert.equal(a.nodes.length, parts.length);
  assert.deepEqual(a.nodes, b.nodes);
  assert.ok(b.nodes.every(node => node.primitives.every(([attrs]) => attrs.TEXCOORD_0[0] === attrs.POSITION[0]
    && attrs.TEXCOORD_0[2] === "VEC2" && JSON.stringify(attrs.TEXCOORD_0[3]) === "[0,0]"
    && JSON.stringify(attrs.TEXCOORD_0[4]) === "[1,1]")));
  assert.equal(a.json.images, undefined);
  assert.equal(a.json.textures, undefined);
  assert.equal(b.json.textures.length, 1);
  assert.equal(b.json.images.length, 1);
  assert.equal(b.json.images[0].mimeType, "image/png");
  const texture = b.json.textures[0];
  assert.equal(texture.source, 0);
  assert.ok(b.json.materials.every(m => m.pbrMetallicRoughness.baseColorTexture.index === 0));
  assert.deepEqual(a.json.materials.map(m => m.pbrMetallicRoughness.baseColorFactor),
    b.json.materials.map(m => m.pbrMetallicRoughness.baseColorFactor));
  assert.deepEqual(a.json.materials.map(m => [m.pbrMetallicRoughness.roughnessFactor, m.pbrMetallicRoughness.metallicFactor]),
    b.json.materials.map(m => [m.pbrMetallicRoughness.roughnessFactor, m.pbrMetallicRoughness.metallicFactor]));
  const image = await decodeSilhouetteFixture(new Blob([b.view(b.json.images[0].bufferView)]));
  const shades = [248, 239, 218, 234, 246, 228, 199, 222, 243, 250, 232, 209, 224, 245, 236, 221];
  assert.deepEqual([image.width, image.height], [16, 2]);
  assert.deepEqual([...image.rgba], [...shades, ...shades].flatMap(n => [n,n,n,255]));
  return { flat, grain, count: a.nodes.length, ids: a.nodes.map(n => n.extras.bookshelfPartId) };
}

export function shelfWithoutMiddle() {
  const base = startBoxedBookshelf();
  return applyShelfRemoval(base, previewShelfRemoval(base, "orta-raf")).current;
}
