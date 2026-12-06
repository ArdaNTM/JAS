import { cleanLocalDisplay } from "./localTextPreview.ts";
import type { VisibleCitation } from "./localCitationReport.ts";

export const MAX_PINNED_CITATIONS = 8;
export type PinnedCitation = Readonly<VisibleCitation & { number: number }>;

export function pinLocalCitation(current: readonly PinnedCitation[], hit: PinnedCitation): readonly PinnedCitation[] {
  if (current.length >= MAX_PINNED_CITATIONS || !Number.isSafeInteger(hit.sourceId) || hit.sourceId < 1
      || !Number.isSafeInteger(hit.number) || hit.number < 1
      || current.some(cite => cite.sourceId === hit.sourceId && cite.number === hit.number)) return current;
  const text = cleanLocalDisplay(hit.text).slice(0, 700).replace(/[\uD800-\uDBFF]$/u, "");
  return [...current, {
    sourceId: hit.sourceId, number: hit.number, name: cleanLocalDisplay(hit.name.split(/[/\\]/).at(-1) ?? "").slice(0, 100),
    citation: cleanLocalDisplay(hit.citation).slice(0, 120), text,
    leading: !!hit.leading, trailing: !!hit.trailing || text.length < hit.text.length,
  }];
}
export function removePinnedCitation(current: readonly PinnedCitation[], sourceId: number, number?: number) {
  return current.filter(cite => cite.sourceId !== sourceId || (number !== undefined && cite.number !== number));
}
