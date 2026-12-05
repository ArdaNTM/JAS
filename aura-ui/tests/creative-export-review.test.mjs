import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { prepareCreativeExport } from "../src/components/prepareCreativeExport.ts";
import { readLocalGlbModel } from "../src/spatial/localGlbPreview.ts";

const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-6, `${a} vs ${b}`);

test("reviewed lamp dimensions agree with the exact staged STL envelope", async () => {
  const snapshot = await prepareCreativeExport("lamp-v1",
    "Masa lambası · mavi · ölçek %120 · abajur 1,20 model birimi · gövde 1,50 model birimi · taban 1,40 model birimi", "stl");
  assert.equal(snapshot.name, "aura-masa-lambasi-model-birimi.stl");
  assert.equal(snapshot.mime, "model/stl");
  const reopened = new STLLoader().parse(snapshot.bytes);
  reopened.computeBoundingBox();
  const { min, max } = reopened.boundingBox;
  near(snapshot.extents.width, 1.40 * 1.20);
  near(snapshot.extents.width, max.x-min.x);
  near(snapshot.extents.height, max.y-min.y);
  near(snapshot.extents.depth, max.z-min.z);
  reopened.dispose();
  await assert.rejects(prepareCreativeExport("house-v1", "", "stl"), /Unsupported/);
});

test("reviewed decorative GLB is reopenable with stated dimensions and filename", async () => {
  const previous = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      void blob.arrayBuffer().then(value => {
        this.result = value;
        this.onloadend?.();
      });
    }
  };
  try {
    const snapshot = await prepareCreativeExport("relief-v1", "Dekoratif duvar rozeti · mavi · daire", "glb");
    assert.equal(snapshot.name, "aura-dekoratif-rolyef.glb");
    assert.equal(snapshot.mime, "model/gltf-binary");
    const { assembly } = readLocalGlbModel(snapshot.bytes);
    assert.ok(assembly);
    [snapshot.extents.width, snapshot.extents.height, snapshot.extents.depth].forEach((value,i) => {
      const row = assembly.points.map(p=>p[i]);
      near(value, Math.max(...row)-Math.min(...row));
    });
  } finally {
    if (previous === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = previous;
  }
});

test("active scene mounts revision-keyed review; click to stage does not download", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../src/components/DynamicHologram3D.tsx"), /creative && active && <CreativeExportReview key=\{sceneKey\}/);
  const component = read("../src/components/CreativeExportReview.tsx");
  const preparation = component.slice(component.indexOf("async function prepare("), component.indexOf("function download("));
  assert.doesNotMatch(preparation, /createObjectURL|\.click\(/);
  assert.match(preparation, /token === request.current\) setSnapshot\(staged\)/);
  assert.match(component, /new Blob\(\[snapshot.bytes\]/);
  assert.match(component, /onClick=\{download\}>İncelenen dosyayı indir/);
});
