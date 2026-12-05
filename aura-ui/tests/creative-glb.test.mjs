import assert from "node:assert/strict";
import { test } from "node:test";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { readLocalGlbModel } from "../src/spatial/localGlbPreview.ts";

class BrowserFileReader {
  result = null;
  onloadend = null;
  readAsArrayBuffer(blob) {
    void blob.arrayBuffer().then(value => {
      this.result = value;
      this.onloadend?.();
    });
  }
}
function parseGlb(buffer) {
  const header = new DataView(buffer);
  assert.equal(header.getUint32(0, true), 0x46546c67);
  assert.equal(header.getUint32(4, true), 2);
  assert.equal(header.getUint32(8, true), buffer.byteLength);
  const length = header.getUint32(12, true);
  assert.equal(header.getUint32(16, true), 0x4e4f534a);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
}

test("exports all editable concept families without carrying prompt metadata", async () => {
  const previous = globalThis.FileReader;
  globalThis.FileReader = BrowserFileReader;
  try {
    for (const [family, group] of [["house-v1", "Çatı"], ["character-v1", "Baş"], ["room-v1", "Mobilya ve yerleşim"]]) {
      const model = makeCreativeScene(family, "modern blue confidential-notes");
      model.userData = { prompt: "confidential-notes" };
      let disposed = false;
      model.children[0].children[0].geometry.addEventListener("dispose", () => { disposed = true; });
      const asset = parseGlb(await exportCreativeGlb(model));
      assert.ok(asset.meshes.length > 10);
      assert.ok(asset.nodes.some(node => node.name === group));
      assert.ok(asset.buffers.every(buffer => !("uri" in buffer)));
      assert.ok(asset.nodes.every(node => !("extras" in node)));
      assert.ok(!JSON.stringify(asset).includes("confidential-notes"));
      assert.ok(disposed);
    }
  } finally {
    if (previous === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = previous;
  }
});

test("previews triangle parts from an offline AURA house export", async () => {
  const previous = globalThis.FileReader;
  globalThis.FileReader = BrowserFileReader;
  try {
    const asset = await exportCreativeGlb(makeCreativeScene("house-v1", "modern blue"));
    const { parts, assembly } = readLocalGlbModel(asset);
    assert.ok(assembly?.points.length > 27);
    assert.ok(assembly.points.length <= 2700);
    assert.ok(parts.length > 10);
    assert.ok(parts.every(part => part.totalTriangles > 0 && part.points.length <= 2700));
  } finally {
    if (previous === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = previous;
  }
});

test("reopens the exported revised lamp as a local mesh", async () => {
  const previous = globalThis.FileReader;
  globalThis.FileReader = BrowserFileReader;
  try {
    const asset = await exportCreativeGlb(makeCreativeScene("lamp-v1", "Masa lambası · mavi · ölçek %120 · gövde 1,50 model birimi"));
    const json = parseGlb(asset);
    assert.ok(json.nodes.some(node => node.name === "Abajur"));
    assert.ok(json.nodes.some(node => node.name === "Masa lambası konsepti" && Math.abs((node.scale?.[0] ?? node.matrix?.[0]) - 1.2) < 1e-7));
    const stem = json.nodes.find(node => node.name === "Gövde");
    const rod = json.nodes[stem.children[0]];
    const { min, max } = json.accessors[json.meshes[rod.mesh].primitives[0].attributes.POSITION];
    assert.ok(Math.abs(max[1] - min[1] - 1.50) < 1e-7);
    const { parts, assembly } = readLocalGlbModel(asset);
    assert.ok(parts.length >= 3);
    assert.ok(assembly.points.length > 27);
  } finally {
    if (previous === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = previous;
  }
});
