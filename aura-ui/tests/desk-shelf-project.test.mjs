import test from "node:test";
import assert from "node:assert/strict";
import { reviewDeskShelfDimensions, SAMPLE_SHELF } from "../src/spatial/deskShelf.ts";
import { startGeometryHistory, stepGeometryRevision } from "../src/spatial/geometryRevisionHistory.ts";
import { saveDeskShelfProject, previewDeskShelfProject, applyDeskShelfProject } from "../src/spatial/deskShelfProject.ts";

const initial = () => reviewDeskShelfDimensions(startGeometryHistory(), SAMPLE_SHELF);
const saved = async () => {
  const shape = { ...SAMPLE_SHELF, width: 455.125, depth: 250.5 };
  const reviewed = reviewDeskShelfDimensions(initial(), shape);
  const blob = saveDeskShelfProject(reviewed);
  return { blob, shape, json: JSON.parse(await blob.text()) };
};

test("a local project carries only the current dimensions; preview is inert and apply creates an undoable revision", async () => {
  const { blob, shape, json } = await saved();
  assert.deepEqual(json, { format: "aura-temsili-masa-rafi", version: 1, unit: "mm", dimensions: shape });
  const base = initial();
  const file = new File([blob], "raf.json");
  const staged = await previewDeskShelfProject(file, base);
  assert.deepEqual(staged.geometry.dimensions, shape);
  assert.deepEqual(base.current.dimensions, SAMPLE_SHELF);
  assert.equal(base.past.length, 0);
  const applied = applyDeskShelfProject(base, staged);
  assert.deepEqual(applied.current.dimensions, shape);
  assert.deepEqual(stepGeometryRevision(applied, "undo").current.dimensions, SAMPLE_SHELF);
  assert.equal(applyDeskShelfProject(applied, staged), null);
  const empty = startGeometryHistory();
  assert.equal(saveDeskShelfProject(empty), null);
  assert.deepEqual(applyDeskShelfProject(empty, await previewDeskShelfProject(file, empty)).current.dimensions, shape);
});

test("rejects foreign versions, malformed or oversized files, wrong units, extra keys, and invalid geometry", async () => {
  const { json } = await saved();
  const base = initial();
  const trim = Object.fromEntries(Object.entries(json.dimensions).filter(([field]) => field !== "inset"));
  const rejected = [
    null, { ...json, version: 2 }, { ...json, unit: "cm" }, { ...json, format: "external" },
    { ...json, history: [] }, { ...json, dimensions: trim },
    { ...json, dimensions: { ...json.dimensions, depth: "250" } },
    { ...json, dimensions: { ...json.dimensions, depth: 250.0001 } },
    { ...json, dimensions: { ...json.dimensions, width: 100, inset: 80 } },
  ];
  for (const value of rejected) {
    assert.equal(await previewDeskShelfProject(new File([JSON.stringify(value)], "raf.json"), base), null);
  }
  assert.equal(await previewDeskShelfProject(new Blob([new Uint8Array(1025)]), base), null);
  assert.equal(await previewDeskShelfProject(new Blob([new Uint8Array([0x7b, 0xff, 0x7d])]), base), null);
});
