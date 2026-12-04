import test from "node:test";
import assert from "node:assert/strict";
import { findLocalCells, localCellValue, parseLocalSheet } from "../src/documents/localXlsx.ts";

const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const el = (localName, attrs = {}, children = [], textContent = "") => ({
  localName, namespaceURI: ns, children, textContent,
  getAttribute: name => attrs[name] ?? null,
  getElementsByTagNameNS: (_, name) => children.flatMap(child => [
    ...(child.localName === name ? [child] : []), ...child.getElementsByTagNameNS(ns, name),
  ]),
});
const cell = (r, type, content) => el("c", {r, t:type}, content);
const v = content => el("v", {}, [], content);
const sheet = cells => el("worksheet", {}, [el("sheetData", {}, [el("row", {r:"9"}, cells)])]);

test("preserves original XLSX addresses, shared text, inline text and inert formulas", () => {
  const result = parseLocalSheet(sheet([
    cell("B9", "s", [v("0")]),
    cell("C9", "inlineStr", [el("is", {}, [el("t", {}, [], "Berlin")])]),
    cell("AZ9", "n", [v("123.5")]),
    cell("XFD9", "s", [el("f", {}, [], "SUM(B9:C9)"), v("99")]),
  ]), "Deneme", ["İzmir"]);
  assert.deepEqual(result.cells, [
    {ref:"B9",value:"İzmir",formula:false},
    {ref:"C9",value:"Berlin",formula:false},
    {ref:"AZ9",value:"123.5",formula:false},
    {ref:"XFD9",value:"",formula:true},
  ]);
  assert.deepEqual(findLocalCells(result,"izmir").map(c=>c.ref), ["B9"]);
  assert.deepEqual(findLocalCells(result,"XFD9").map(c=>c.ref), ["XFD9"]);
});

test("rejects cross-row, invalid coordinates, duplicates and invalid shared strings", () => {
  for (const refs of [["A8"], ["XFE9"], ["A9","A9"], ["A009"]]) {
    assert.throws(() => parseLocalSheet(sheet(refs.map(ref => cell(ref,"n",[v("1")]))), "Deneme", []), /XLSX/);
  }
  assert.throws(() => localCellValue("s","999",["first"],false), /XLSX/);
  assert.throws(() => localCellValue("s","-1",["first"],false), /XLSX/);
  assert.equal(localCellValue("str","=1+1",[],false), "=1+1");
});
