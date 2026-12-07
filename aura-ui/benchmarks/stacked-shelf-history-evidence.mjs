import assert from "node:assert/strict";
import { Box3, Vector3 } from "three";
import { compileStackedShelfWidths } from "../src/spatial/stackedShelfBrief.ts";
import { readStackedShelfFile, readStackedShelfProjectFile, saveStackedShelfFile, saveStackedShelfHistoryFile } from "../src/spatial/stackedShelfFile.ts";
import { applyStackedShelf, makeStackedShelf, previewStackedShelf, previewStackedShelfHistory } from "../src/spatial/stackedShelfPlan.ts";
import { startGeometryHistory, stepGeometryRevision } from "../src/spatial/geometryRevisionHistory.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";

export async function checkStackedShelfHistory() {
  const versions = [[300, 450], [325, 475], [350, 500]];
  let previous = startGeometryHistory();
  for (const widths of versions) {
    previous = applyStackedShelf(previous, previewStackedShelf(previous, compileStackedShelfWidths(widths)));
  }
  previous = stepGeometryRevision(previous, "undo");
  const file = saveStackedShelfHistoryFile(previous);
  assert.ok(file && file.size <= 1024);
  const data = JSON.parse(await file.text());
  assert.deepEqual(Object.keys(data), ["format", "version", "unit", "revisions", "cursor"]);
  assert.deepEqual(data.revisions, versions);
  assert.equal(data.cursor, 1);
  assert.equal((await readStackedShelfProjectFile(saveStackedShelfFile(previous.current))).version, 1);
  assert.deepEqual(await readStackedShelfFile(saveStackedShelfFile(previous.current)), previous.current);
  for (const fields of [{ path:"yerel.txt" }, { revisions: [[300,450], { code:"not geometry" }] },
    { revisions: Array.from({ length: 14 }, (_, i) => [300+i,450+i]) },
    { cursor: -1 }, { revisions: [[300,450],[300,450]] }, { unit: "cm" }, { revisions: [["300",450]] }]) {
    assert.equal(await readStackedShelfProjectFile(new Blob([JSON.stringify({ ...data, ...fields })])), null);
  }
  const reloaded = await readStackedShelfProjectFile(file);
  assert.equal(reloaded.version, 2);
  const empty = startGeometryHistory();
  const proposal = previewStackedShelfHistory(empty, reloaded.history);
  assert.ok(proposal);
  assert.equal(empty.current, null);
  assert.strictEqual(applyStackedShelf(previous, proposal), previous);
  let live = applyStackedShelf(empty, proposal);
  assert.notStrictEqual(live, previous);
  assert.deepEqual(live, previous);
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
    const measured = [];
    for (const direction of [null, "undo", "redo", "redo"]) {
      if (direction) live = stepGeometryRevision(live, direction);
      const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(makeStackedShelf(live.current)), "");
      const groups = [];
      scene.traverse(node => { if (node.isMesh) groups.push(node); });
      const ids = groups.map(group => group.userData.stackedShelfPartId);
      assert.deepEqual(ids, ["raf-kat-1", "raf-kat-2"]);
      measured.push(groups.map(group => Math.round(new Box3().setFromObject(group, true).getSize(new Vector3()).x * 1000)));
    }
    assert.deepEqual(measured, [versions[1], versions[0], versions[1], versions[2]]);
    return { selectedRevision: data.cursor + 1, total: data.revisions.length, widthsMm: measured,
      ids: ["raf-kat-1","raf-kat-2"], v1Readable: true };
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
}
