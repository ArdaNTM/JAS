import { cleanLocalDisplay } from "./localTextPreview.ts";

import type { LocalComparisonMode } from "./localDocumentComparison.ts";

type VisibleCitation = {
  sourceId: number;
  name: string;
  citation: string;
  text: string;
  leading?: boolean;
  trailing?: boolean;
};

export function localCitationReport(
  mode: LocalComparisonMode, partialSources: boolean, hits: readonly VisibleCitation[], includeExcerpts = false,
) {
  // Export only visible matches, never the query, input files, full index, or local paths.
  return JSON.stringify({
    format: "aura-local-citations-v1",
    mode,
    partialSources,
    results: hits.slice(0, 20).map(hit => ({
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
