import test from "node:test";
import assert from "node:assert/strict";
import { confirmShelfDimensionCommand, formatShelfDimensionCommand, parseShelfDimensionCommand, previewShelfDimensionCommand } from "../src/spatial/deskShelfCommand.ts";
import { startGeometryHistory, stepGeometryRevision } from "../src/spatial/geometryRevisionHistory.ts";
import { reviewDeskShelfDimensions, SAMPLE_SHELF } from "../src/spatial/deskShelf.ts";

test("Turkish shelf commands identify one exact dimension and explicit unit", () => {
  for (const [phrase, field] of [
    ["genişliğini", "width"], ["derinliğini", "depth"], ["alt yüksekliğini", "clearHeight"],
    ["parça kalınlığını", "thickness"], ["destek payını", "inset"],
  ]) {
    const expected = { field, millimetres: 52.125 };
    assert.deepEqual(parseShelfDimensionCommand(`Aura, masa rafın ${phrase} 52,125 milimetre olarak ayarla.`), expected);
    assert.deepEqual(parseShelfDimensionCommand(formatShelfDimensionCommand(expected)), expected);
  }
  for (const [words, millimetres] of [["iki yüz elli", 250], ["bin iki yüz beş", 1205], ["yüz", 100], ["sıfır", 0]]) {
    assert.deepEqual(parseShelfDimensionCommand(`Rafın derinliğini ${words} milimetre yap`), { field: "depth", millimetres });
  }
  for (const rejected of ["Rafın derinliğini 250 yap", "Derinliğini 250 mm yap", "Rafın derinliğini -250 mm yap",
    "Rafın derinliğini 0.1234 mm yap", "Rafın derinliğini 250 mm yap ve genişliğini 410 mm yap",
    "Rafın derinliğini iki elli milimetre yap", "Rafın\nderinliğini 250 mm yap", "Rafın derinliğini 250 mm yap\u202e"]) {
    assert.equal(parseShelfDimensionCommand(rejected), null, rejected);
  }
});

test("preview does not mutate or create exportable history; explicit confirmation is exact-revision only", () => {
  const clean = startGeometryHistory();
  const proposal = previewShelfDimensionCommand(clean, parseShelfDimensionCommand("Rafın derinliğini 250 mm yap"));
  assert.equal(clean.current, null);
  assert.equal(proposal.before, 210);
  assert.deepEqual(proposal.geometry.parts[0].size, [400, 15, 250]);
  const modified = confirmShelfDimensionCommand(clean, proposal);
  assert.equal(modified.current.dimensions.depth, 250);
  assert.equal(stepGeometryRevision(modified, "undo").current.dimensions.depth, 210);
  const updated = reviewDeskShelfDimensions(clean, { ...SAMPLE_SHELF, width: 650 });
  assert.equal(confirmShelfDimensionCommand(updated, proposal), null);
  assert.equal(previewShelfDimensionCommand(clean, parseShelfDimensionCommand("Rafın destek payını 176 mm yap")), null);
  assert.equal(previewShelfDimensionCommand(clean, parseShelfDimensionCommand("Rafın derinliğini 210 mm yap")), null);
});
