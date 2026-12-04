import { cleanLocalDisplay, foldLocalText } from "./localTextPreview.ts";
import { internalOfficeRelationships, invalidOffice, readLocalOfficeParts, xmlRoot } from "./localOfficeArchive.ts";

const PACKAGE = "http://schemas.openxmlformats.org/package/2006/content-types";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const SHEET = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml";
const SHEET_TARGET = /^(?:\/xl\/)?worksheets\/sheet[1-9]\d{0,3}\.xml$/;
const SHEET_FILE = /^xl\/worksheets\/sheet[1-9]\d{0,3}\.xml$/;
const MAX_CELLS = 2400;

export type LocalCell = { ref: string; value: string; formula: boolean };
export type LocalSheet = { label: string; cells: LocalCell[]; limited: boolean };

function kids(element: Element, name: string) {
  return Array.from(element.children).filter(child => child.namespaceURI === SHEET && child.localName === name);
}

function clean(input: string) {
  return cleanLocalDisplay(input).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

function richText(element: Element) {
  return clean(Array.from(element.children).flatMap(node => {
    if (node.namespaceURI !== SHEET) return [];
    if (node.localName === "t") return [node.textContent ?? ""];
    if (node.localName === "r") return kids(node, "t").map(child => child.textContent ?? "");
    return [];
  }).join(""));
}

export function localCellValue(type: string | null, raw: string, strings: readonly string[], isFormula: boolean): string {
  if (isFormula) return "";
  if (type !== "s") return clean(raw);
  if (!/^(0|[1-9]\d{0,5})$/.test(raw)) invalidOffice();
  const indexed = strings[Number(raw)];
  if (indexed === undefined) invalidOffice();
  return indexed;
}

export function parseLocalSheet(root: Element, label: string, strings: readonly string[]): LocalSheet {
  const data = kids(root, "sheetData");
  if (data.length !== 1) invalidOffice();
  const cells: LocalCell[] = [];
  const seen = new Set<string>();
  let total = 0;
  let observed = 0;
  for (const row of kids(data[0], "row")) for (const c of kids(row, "c")) {
    if (++observed > MAX_CELLS) return { label, cells, limited: true };
    const ref = c.getAttribute("r") ?? "";
    const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(ref);
    if (!match || Number(match[2]) > 1048576 || match[2] !== row.getAttribute("r") || seen.has(ref)) invalidOffice();
    let column = 0;
    for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64;
    if (column > 16384) invalidOffice();
    seen.add(ref);
    const formula = kids(c, "f").length > 0;
    const type = c.getAttribute("t");
    const rich = kids(c, "is")[0];
    const raw = !formula && rich && type === "inlineStr" ? richText(rich) : kids(c, "v")[0]?.textContent ?? "";
    const value = localCellValue(type, raw, strings, formula);
    if (!value && !formula) continue;
    total += value.length;
    if (total > 256 * 1024) invalidOffice();
    cells.push({ ref, value, formula });
  }
  return { label, cells, limited: false };
}

export async function readLocalXlsx(bytes: ArrayBuffer): Promise<LocalSheet[]> {
  const parts = await readLocalOfficeParts(bytes,
    name => name === "[content_types].xml" || name === "xl/workbook.xml" || name === "xl/sharedstrings.xml" || SHEET_FILE.test(name),
    name => /(^|\/)(externallinks|querytables|connections\.xml|pivotcache)(\/|$)/.test(name));
  const types = xmlRoot(parts.get("[content_types].xml"), PACKAGE, "Types");
  const overrides = Array.from(types.getElementsByTagNameNS(PACKAGE, "Override"));
  const workbookTypes = overrides.filter(el => el.getAttribute("PartName") === "/xl/workbook.xml");
  if (workbookTypes.length !== 1 || workbookTypes[0].getAttribute("ContentType") !== XLSX_TYPE
    || Array.from(types.children).some(el => /macroenabled|vbaproject|activex|oleobject/i.test(el.getAttribute("ContentType") ?? ""))) invalidOffice();

  const paths = new Map<string, string>();
  for (const [name, content] of parts) {
    if (!name.endsWith(".rels")) continue;
    const rels = internalOfficeRelationships(content);
    if (name !== "xl/_rels/workbook.xml.rels") continue;
    for (const rel of rels) {
      if (rel.getAttribute("Type") !== REL + "/worksheet") continue;
      const id = rel.getAttribute("Id"), target = rel.getAttribute("Target") ?? "";
      if (!id || paths.has(id) || !SHEET_TARGET.test(target)) invalidOffice();
      paths.set(id, target.startsWith("/") ? target.slice(1) : "xl/" + target);
    }
  }

  const stringsXml = parts.get("xl/sharedstrings.xml");
  const stringEntries = stringsXml ? kids(xmlRoot(stringsXml, SHEET, "sst"), "si") : [];
  if (stringEntries.length > 8000) invalidOffice();
  const strings = stringEntries.map(richText);
  const book = xmlRoot(parts.get("xl/workbook.xml"), SHEET, "workbook");
  const list = kids(book, "sheets");
  if (list.length !== 1) invalidOffice();
  const labels = kids(list[0], "sheet").filter(sheet => (sheet.getAttribute("state") ?? "visible") === "visible");
  if (!labels.length || labels.length > 8) invalidOffice();
  let total = 0;
  const seen = new Set<string>();
  return labels.map(sheet => {
    const target = paths.get(sheet.getAttributeNS(REL, "id") ?? "");
    const label = clean(sheet.getAttribute("name") ?? "").trim().slice(0, 60);
    if (!target || !label || seen.has(target)) invalidOffice();
    seen.add(target);
    const parsed = parseLocalSheet(xmlRoot(parts.get(target), SHEET, "worksheet"), label, strings);
    total += parsed.cells.reduce((sum, cell) => sum + cell.value.length, 0);
    if (total > 512 * 1024) invalidOffice();
    return parsed;
  });
}

export function findLocalCells(sheet: LocalSheet, query: string): LocalCell[] {
  const key = foldLocalText(query.trim().slice(0, 100));
  return sheet.cells.filter(cell => !key || foldLocalText(cell.ref).includes(key) || foldLocalText(cell.value).includes(key)).slice(0, 40);
}

export function localCellExcerpt(cell: LocalCell, query: string): string {
  const max = 700;
  const text = cell.value.normalize("NFC");
  const key = foldLocalText(query.trim().slice(0, 100));
  const match = key ? foldLocalText(text).indexOf(key) : -1;
  let start = match > max - key.length ? Math.max(0, match - 70) : 0;
  let end = Math.min(start + max, text.length);
  if (start && /[\uDC00-\uDFFF]/u.test(text[start] ?? "")) start++;
  if (/[\uDC00-\uDFFF]/u.test(text[end] ?? "")) end--;
  return (start ? "… " : "") + text.slice(start, end) + (end < text.length ? " …" : "");
}
