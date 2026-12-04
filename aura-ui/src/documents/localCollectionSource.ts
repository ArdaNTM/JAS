import type { LocalSource } from "./localDocumentComparison.ts";
import { cleanLocalDisplay, MAX_LOCAL_TEXT_BYTES, previewLocalSourceLines } from "./localTextPreview.ts";
import type { LocalSheet } from "./localXlsx.ts";

type ExtractedRow = { text: string; citation: string };
const MAX_ROWS = 1200;

export function makeExtractedSource(id: number, name: string, rows: Iterable<ExtractedRow>,
                                    upstreamLimited = false): LocalSource | null {
  const values: string[] = [];
  const citations: string[] = [];
  const encoder = new TextEncoder();
  const scratch = new Uint8Array(MAX_LOCAL_TEXT_BYTES);
  let bytes = 0;
  let limited = upstreamLimited;
  for (const row of rows) {
    if (values.length >= MAX_ROWS) { limited = true; break; }
    const label = cleanLocalDisplay(row.citation).slice(0, 120);
    const overhead = encoder.encode(label).byteLength + 1;
    const available = MAX_LOCAL_TEXT_BYTES - bytes - overhead;
    if (available < 1) { limited = true; break; }
    const { read, written } = encoder.encodeInto(row.text, scratch.subarray(0, available));
    if (row.text.length && !read) { limited = true; break; }
    values.push(row.text.slice(0, read));
    citations.push(label);
    bytes += written + overhead;
    if (read !== row.text.length) { limited = true; break; }
  }
  if (!values.some(value => value.trim())) return null;
  const preview = previewLocalSourceLines(name, values);
  return { id, bytes, citations, preview: { ...preview, lineLimitReached: limited } };
}

export function* workbookRows(sheets: readonly LocalSheet[]): Generator<ExtractedRow> {
  for (const sheet of sheets) {
    for (const cell of sheet.cells) {
      if (!cell.formula && cell.value) {
        yield { text: cell.value, citation: sheet.label + " · " + cell.ref };
      }
    }
  }
}
