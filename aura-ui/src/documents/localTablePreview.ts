import { cleanLocalDisplay, decodeLocalText, foldLocalText, MAX_SEARCH_RESULTS } from "./localTextPreview.ts";

export const MAX_TABLE_ROWS = 1200;
export const MAX_TABLE_COLUMNS = 32;
const MAX_CELL_DISPLAY = 300;

type TableRow = { startLine: number; endLine: number; values: string[] };
export type LocalTable = { rows: TableRow[]; columns: number; rowLimitReached: boolean };
type DisplayCell = { text: string; matched: boolean; leading: boolean; trailing: boolean };
type DisplayRow = Omit<TableRow, "values"> & { cells: DisplayCell[] };

export function supportsLocalTable(name: string) {
  return /\.(csv|tsv)$/i.test(name);
}

export function previewLocalTable(name: string, bytes: Uint8Array): LocalTable {
  if (!supportsLocalTable(name)) throw new Error("CSV veya TSV seç.");
  const text = decodeLocalText(bytes);
  const delimiter = /\.tsv$/i.test(name) ? "\t" : ",";
  const table: LocalTable = { rows: [], columns: 0, rowLimitReached: false };
  let line = 1;
  let startLine = 1;
  let values: string[] = [];
  let field = "";
  let state: "start" | "bare" | "quoted" | "closed" = "start";

  function finishField() {
    if (values.length >= MAX_TABLE_COLUMNS) {
      throw new Error("Tablo en fazla 32 sütun içerebilir.");
    }
    values.push(cleanLocalDisplay(field));
    field = "";
    state = "start";
  }

  function finishRow() {
    finishField();
    if (table.rows.length < MAX_TABLE_ROWS) {
      table.columns = Math.max(table.columns, values.length);
      table.rows.push({ startLine, endLine: line, values });
    } else {
      table.rowLimitReached = true;
    }
    values = [];
  }

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (state === "quoted") {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        state = "closed";
      } else {
        field += char;
        if (char === "\n") line++;
      }
      continue;
    }
    if (char === delimiter) {
      finishField();
    } else if (char === "\n") {
      finishRow();
      startLine = ++line;
    } else if (char === '"' && state === "start") {
      state = "quoted";
    } else if (char === '"' || state === "closed") {
      throw new Error("Tablo alıntıları geçersiz. Satır görünümünü kullan.");
    } else {
      field += char;
      state = "bare";
    }
  }
  if (state === "quoted") throw new Error("Tablo alıntısı kapanmamış. Satır görünümünü kullan.");
  if (state !== "start" || values.length) finishRow();
  if (!table.rows.length) throw new Error("Tabloda satır bulunamadı.");
  return table;
}

export function findLocalTableRows(table: LocalTable, query: string): DisplayRow[] {
  const key = foldLocalText(query.trim().slice(0, 100));
  const result: DisplayRow[] = [];
  for (const { startLine, endLine, values } of table.rows) {
    const offsets = values.map(value => key ? foldLocalText(value).indexOf(key) : -1);
    if (key && offsets.every(offset => offset < 0)) continue;
    result.push({ startLine, endLine, cells: values.map((value, i) => {
      const shown = value.normalize("NFC");
      const at = offsets[i];
      let start = at > MAX_CELL_DISPLAY - key.length ? Math.max(0, at - 40) : 0;
      let end = Math.min(shown.length, start + MAX_CELL_DISPLAY);
      if (start && /[\uDC00-\uDFFF]/u.test(shown[start] ?? "")) start++;
      if (/[\uDC00-\uDFFF]/u.test(shown[end] ?? "")) end--;
      return { text: shown.slice(start, end), matched: at >= 0, leading: start > 0, trailing: end < shown.length };
    }) });
    if (result.length >= MAX_SEARCH_RESULTS) break;
  }
  return result;
}
