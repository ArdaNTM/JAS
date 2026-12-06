import { cleanLocalDisplay } from "./localTextPreview.ts";

export type VisibleCitation = {
  sourceId: number;
  name: string;
  citation: string;
  text: string;
  leading?: boolean;
  trailing?: boolean;
};

export const MAX_CITATION_REPORT_ROWS = 20;
export const citationRowKey = (sourceId: number, number: number) => sourceId + ":" + number;
export type CitationSelection = Readonly<{ revision: number; keys: readonly string[] }>;

export function updateCitationSelection(current: CitationSelection, revision: number, visible: readonly string[],
  key: string, checked: boolean): CitationSelection {
  if (current.revision !== revision || !visible.includes(key)) return current;
  if (!checked) return { revision, keys: current.keys.filter(value => value !== key) };
  if (current.keys.includes(key) || current.keys.length >= MAX_CITATION_REPORT_ROWS) return current;
  return { revision, keys: [...current.keys, key] };
}

export function selectedCitationReport(mode: "phrase" | "ranked", partialSources: boolean,
  hits: readonly (VisibleCitation & { number: number })[], selection: CitationSelection, revision: number,
  includeExcerpts = false) {
  if (selection.revision !== revision || !selection.keys.length) return null;
  const keys = new Set(selection.keys);
  const selected = hits.filter(hit => keys.has(citationRowKey(hit.sourceId, hit.number)));
  if (selected.length !== keys.size || selected.length > MAX_CITATION_REPORT_ROWS) return null;
  return localCitationReport(mode, partialSources, selected, includeExcerpts);
}

export function localCitationReport(
  mode: "phrase" | "ranked", partialSources: boolean, hits: readonly VisibleCitation[], includeExcerpts = false,
) {
  // Export only visible matches, never the query, input files, full index, or local paths.
  return JSON.stringify({
    format: "aura-local-citations-v1",
    mode,
    partialSources,
    results: hits.slice(0, MAX_CITATION_REPORT_ROWS).map(hit => ({
      sourceId: hit.sourceId,
      name: cleanLocalDisplay(hit.name.split(/[/\\]/).at(-1) ?? "").slice(0, 100),
      citation: cleanLocalDisplay(hit.citation).slice(0, 120),
      ...(includeExcerpts ? {
        excerpt: cleanLocalDisplay(hit.text).slice(0, 700).replace(/[\uD800-\uDBFF]$/u, ""),
        leadingOmitted: !!hit.leading,
        trailingOmitted: !!hit.trailing || hit.text.length > 700,
      } : {}),
    })),
  }, null, 2) + "\n";
}
