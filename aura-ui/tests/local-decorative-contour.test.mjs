import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decorativeDepth, isDecorativeDepth, makeLocalDecorativeContour, parseDecorativeContour } from "../src/components/decorativeContourModel.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { projectLocalPart, readLocalGlbModel } from "../src/spatial/localGlbPreview.ts";

const toBytes = points => new TextEncoder().encode(JSON.stringify({ points }));
const usable = [[0,0],[100,0],[80,40],[100,100],[0,100]];
test("valid simple concave contour is normalized without units", () => {
  assert.deepEqual(parseDecorativeContour(toBytes(usable)), [[-1,-1],[1,-1],[.6,-.2],[1,1],[-1,1]]);
  for (const bad of [
    [[0,0],[100,100],[0,100],[100,0]],
    [[0,0],[100,0],[100,100],[30,0],[0,100]],
    [[0,0],[100,0],[100,100],[0,0]],
    [[0,0],[100,0],[100,1],[0,1]],
    [[0,0],[2000,0],[10,10]], [[0,0],[10.5,0],[10,10]], [[0,0],[10,0],[20,0]],
    Array.from({length: 33}, (_,i)=>[i,i*i]),
  ]) assert.throws(() => parseDecorativeContour(toBytes(bad)), /JSON konturu/);
  const encode = value => new TextEncoder().encode(value);
  assert.throws(() => parseDecorativeContour(encode('<svg src="https://example.invalid"/>')), /JSON konturu/);
  assert.throws(() => parseDecorativeContour(encode(JSON.stringify({ points: usable, url: "https://example.invalid" }))), /JSON konturu/);
  assert.throws(() => parseDecorativeContour(new Uint8Array(4097)), /JSON konturu/);
});

test("exported GLB preview reopens the actual extruded mesh, including both depth planes", async () => {
  assert.equal(isDecorativeDepth("original"), true);
  assert.equal(isDecorativeDepth("__proto__"), false);
  assert.throws(() => makeLocalDecorativeContour(toBytes(usable), "custom"), /derinlik/);
  const saved = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      void blob.arrayBuffer().then(value => {
        this.result = value;
        this.onloadend?.();
      });
    }
  };
  try {
    const bytes = await exportCreativeGlb(makeLocalDecorativeContour(toBytes(usable)));
    const model = readLocalGlbModel(bytes);
    assert.equal(model.parts.length, 1);
    assert.ok(model.assembly.totalTriangles > 8);
    assert.equal(Math.max(...model.assembly.points.map(p=>p[0])), 1);
    assert.equal(Math.min(...model.assembly.points.map(p=>p[2])), 0);
    assert.ok(Math.abs(Math.max(...model.assembly.points.map(p=>p[2])) - .14) < 1e-6);
    assert.notEqual(projectLocalPart(model.assembly, 30, 20), projectLocalPart(model.assembly, 60, 20));
    const shapeBounds = part => [0,1].map(axis => {
      const coordinates = part.points.map(p=>p[axis]);
      return [Math.min(...coordinates), Math.max(...coordinates)];
    });
    let lastPath = "";
    for (const style of ["shallow","raised","original"]) {
      const reopened = readLocalGlbModel(await exportCreativeGlb(makeLocalDecorativeContour(toBytes(usable), style))).assembly;
      assert.deepEqual(shapeBounds(reopened), shapeBounds(model.assembly));
      assert.ok(Math.abs(Math.max(...reopened.points.map(p=>p[2])) - decorativeDepth[style]) < 1e-6);
      const path = projectLocalPart(reopened, 30, 20);
      assert.notEqual(path, lastPath);
      lastPath = path;
    }
    assert.equal(lastPath, projectLocalPart(model.assembly, 30, 20));
  } finally {
    if (saved === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = saved;
  }
});

test("relief inspector opt-in opens, rechecks and only then downloads unchanged preview bytes", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../src/components/DynamicHologram3D.tsx"), /relief && <LocalDecorativeContour key=\{sceneKey\}/);
  const panel = read("../src/components/LocalDecorativeContour.tsx");
  assert.match(panel, /onClick=\{\(\) => void load\(\)\}/);
  assert.match(panel, /exportCreativeGlb\(makeLocalDecorativeContour\(source, requestedDepth\)\)[\s\S]*?readLocalGlbModel\(bytes\)/);
  assert.match(panel, /onClick=\{\(\) => void load\(depth\)\}/);
  assert.match(panel, /if \(!preview \|\| working \|\| preview.depth !== depth\) return/);
  assert.match(panel, /new Blob\(\[preview.bytes\]/);
  assert.doesNotMatch(panel, /fetch\(|dangerouslySetInnerHTML/);
});
