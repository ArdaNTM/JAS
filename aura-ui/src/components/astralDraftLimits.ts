import { COMPOSER_TEXT_LIMIT } from "../voice/reviewTranscript.ts";

/** Enough room to inspect an oversized paste without increasing the Core request limit. */
export const ASTRAL_LOCAL_DRAFT_LIMIT = COMPOSER_TEXT_LIMIT * 4;

export function astralDraftCanSubmit(text: string) {
  const size = text.trim().length;
  return size > 0 && size <= COMPOSER_TEXT_LIMIT;
}

export function astralDraftOverflow(text: string) {
  return Math.max(0, text.trim().length - COMPOSER_TEXT_LIMIT);
}

/** Browser textareas normalize CRLF on insertion. Reject atomically instead of clipping the tail. */
export function astralDraftCanInsert(current: string, addition: string, from: number, to: number) {
  const start = Math.max(0, Math.min(current.length, from, to));
  const end = Math.max(start, Math.min(current.length, Math.max(from, to)));
  const remaining = ASTRAL_LOCAL_DRAFT_LIMIT - current.length + (end - start);
  if (addition.length <= remaining) return true;
  // CRLF normalization can at most halve the data. Avoid copying very large pastes.
  if (addition.length > remaining * 2) return false;
  return addition.replace(/\r\n?/gu, "\n").length <= remaining;
}
