import { MAX_COMPARISON_SOURCES, type LocalSource } from "./localDocumentComparison.ts";
import { foldLocalText } from "./localTextPreview.ts";

const MAX_ROWS = 1200;
const MAX_INPUT_PER_ROW = 8192;
const MAX_TOKENS_PER_ROW = 192;
const MAX_POSTINGS_PER_SOURCE = 16384;
const MAX_TERM_CHARS = 96;
const MAX_QUERY_TERMS = 12;
export const MAX_RANKED_HITS = 20;
const MAX_EXCERPT = 700;

type Posting = { row: number; count: number; at: number };
type Row = { sourceId: number; name: string; number: number; citation: string; text: string; length: number };
type Index = { terms: Map<string, Posting[]>; rows: Row[]; average: number; limited: boolean };

function termMatches(text: string) {
  return text.matchAll(/[\p{L}\p{M}\p{N}]+/gu);
}

export function buildRankedIndex(sources: readonly LocalSource[]): Index {
  const terms = new Map<string, Posting[]>();
  const rows: Row[] = [];
  let length = 0;
  let limited = sources.length > MAX_COMPARISON_SOURCES;
  for (const source of sources.slice(0, MAX_COMPARISON_SOURCES)) {
    const lines = source.preview.sourceLines;
    limited ||= source.preview.lineLimitReached || lines.length > MAX_ROWS;
    let postings = 0;
    for (let i = 0; i < Math.min(lines.length, MAX_ROWS); i++) {
      const original = lines[i];
      const text = original.slice(0, MAX_INPUT_PER_ROW).normalize("NFC");
      const folded = foldLocalText(text);
      const positions = new Map<string, { count: number; at: number }>();
      const rowLimited = original.length > MAX_INPUT_PER_ROW;
      limited ||= rowLimited;
      let tokens = 0;
      for (const match of termMatches(folded)) {
        if (rowLimited && match.index + match[0].length === folded.length) break;
        if (++tokens > MAX_TOKENS_PER_ROW) { limited = true; break; }
        const term = match[0];
        if (term.length > MAX_TERM_CHARS) { limited = true; continue; }
        const found = positions.get(term);
        if (found) found.count++;
        else positions.set(term, { count: 1, at: match.index });
      }
      if (!positions.size) continue;
      if (postings + positions.size > MAX_POSTINGS_PER_SOURCE) { limited = true; break; }
      const row = rows.length;
      postings += positions.size;
      for (const [term, position] of positions) {
        const posting = { row, ...position };
        const list = terms.get(term);
        if (list) list.push(posting);
        else terms.set(term, [posting]);
      }
      length += Math.min(tokens, MAX_TOKENS_PER_ROW);
      rows.push({ sourceId: source.id, name: source.preview.name, number: i + 1, citation: source.citations?.[i] ?? "Satır " + (i + 1), text: original, length: Math.min(tokens, MAX_TOKENS_PER_ROW) });
    }
  }
  return { terms, rows, average: rows.length ? length / rows.length : 1, limited };
}

export function searchRankedIndex(index: Index, query: string) {
  const keys = new Set<string>();
  const keyText = foldLocalText(query.trim().slice(0, 100));
  for (const match of termMatches(keyText)) {
    if (match[0].length <= MAX_TERM_CHARS) keys.add(match[0]);
    if (keys.size >= MAX_QUERY_TERMS) break;
  }
  const scores = new Map<number, { hits: number; score: number; at: number }>();
  for (const key of keys) {
    const list = index.terms.get(key);
    if (!list) continue;
    const idf = Math.log(1 + (index.rows.length - list.length + 0.5) / (list.length + 0.5));
    for (const { row, count, at } of list) {
      const old = scores.get(row) ?? { hits: 0, score: 0, at };
      const length = index.rows[row].length;
      const weight = idf * count * 2.2 / (count + 1.2 * (0.25 + 0.75 * length / index.average));
      scores.set(row, { hits: old.hits + 1, score: old.score + weight, at: Math.min(old.at, at) });
    }
  }
  return [...scores].sort((a, b) => b[1].hits - a[1].hits || b[1].score - a[1].score || a[0] - b[0])
    .slice(0, MAX_RANKED_HITS).map(([row, rank]) => {
      const { sourceId, name, number, citation, text } = index.rows[row];
      const nfc = text.slice(0, MAX_INPUT_PER_ROW).normalize("NFC");
      let start = rank.at > MAX_EXCERPT - 100 ? Math.max(0, rank.at - 80) : 0;
      let end = Math.min(start + MAX_EXCERPT, nfc.length);
      if (start && /[\uDC00-\uDFFF]/u.test(nfc[start] ?? "")) start++;
      if (/[\uDC00-\uDFFF]/u.test(nfc[end] ?? "")) end--;
      return { sourceId, name, number, citation, hits: rank.hits, text: nfc.slice(start, end), leading: start > 0, trailing: end < nfc.length || text.length > MAX_INPUT_PER_ROW };
    });
}
