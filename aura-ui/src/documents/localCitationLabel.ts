import { cleanLocalDisplay } from "./localTextPreview.ts";

type CitationIdentity = { sourceId: number; name: string; citation: string };

function cleanLabel(value: string, limit: number) {
  return cleanLocalDisplay(value).replace(/[\p{Cc}]/gu, " ").trim()
    .slice(0, limit).replace(/[\uD800-\uDBFF]$/u, "");
}

/** One visible citation identity, never an excerpt, query, index, or local path. */
export function localCitationLabel({ sourceId, name, citation }: CitationIdentity): string | null {
  if (!Number.isSafeInteger(sourceId) || sourceId < 1) return null;
  const basename = cleanLabel(name.split(/[/\\]/).at(-1) ?? "", 100);
  const position = cleanLabel(citation, 120);
  if (!basename || !position) return null;
  return `Kaynak #${sourceId}: ${basename} · ${position}`;
}
