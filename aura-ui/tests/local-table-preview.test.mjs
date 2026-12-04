import test from "node:test";
import assert from "node:assert/strict";
import { findLocalTableRows, previewLocalTable } from "../src/documents/localTablePreview.ts";

const bytes = value => new TextEncoder().encode(value);

test("quoted delimiters, escaping, blank cells and original multiline source coordinates", () => {
  const preview = previewLocalTable("notes.CSV", bytes('\uFEFFa,"b,c","two ""quotes"""\r\n"İstanbul\r\nAnkara",,=1+1\r\n'));
  assert.equal(preview.columns, 3);
  assert.deepEqual(preview.rows, [
    { startLine: 1, endLine: 1, values: ["a", "b,c", 'two "quotes"'] },
    { startLine: 2, endLine: 3, values: ["İstanbul\nAnkara", "", "=1+1"] },
  ]);
  assert.equal(findLocalTableRows(preview, "istanbul")[0].cells[0].matched, true);
  assert.equal(findLocalTableRows(preview, "=1+1")[0].cells[2].text, "=1+1");
});

test("supports tabs, bare comma, repeated empty fields and terminal separators", () => {
  const preview = previewLocalTable("notes.tsv", bytes('a,b\t"c\td"\t\n\nlast\t'));
  assert.deepEqual(preview.rows.map(x => x.values), [["a,b", "c\td", ""], [""], ["last", ""]]);
});

test("rejects malformed or oversized table syntax and non-UTF-8", () => {
  assert.throws(() => previewLocalTable("bad.csv", bytes('"bad')), /kapanmamış/);
  assert.throws(() => previewLocalTable("bad.csv", bytes('"x"data')), /geçersiz/);
  assert.throws(() => previewLocalTable("bad.csv", bytes("x,".repeat(32))), /32 sütun/);
  assert.throws(() => previewLocalTable("bad.csv", Uint8Array.of(255)), /UTF-8/);
  assert.throws(() => previewLocalTable("bad.csv", bytes("x".repeat(262145))), /256 KB/);
  assert.throws(() => previewLocalTable("bad.xlsx", bytes("x")), /CSV veya TSV/);
});

test("bounds retained rows and output while retrieving late cell matches", () => {
  const preview = previewLocalTable("notes.csv", bytes("x".repeat(500) + " İZMİR\n" + "not\n".repeat(1300)));
  const [hit] = findLocalTableRows(preview, "izmir");
  assert.equal(hit.startLine, 1);
  assert.match(hit.cells[0].text, /İZMİR/);
  assert.equal(hit.cells[0].leading, true);
  assert.equal(preview.rowLimitReached, true);
  assert.equal(preview.rows.length, 1200);
  assert.equal(findLocalTableRows(preview, "not").length, 40);
});
