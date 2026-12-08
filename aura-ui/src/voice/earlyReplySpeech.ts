import { normalizeSpeechText } from "./speechPresentation";

/** A stable plain Turkish sentence can be voiced while the stream is still open.
 * Leave formatted/ambiguous prefixes for the complete-text speech renderer. */
export function firstStreamSpeech(raw: string): { text: string; consumed: number } | null {
  const beginning = raw.slice(0, 330);
  for (const match of beginning.matchAll(/[.!?…][”’"'»)]*\s+/gu)) {
    const mark = match.index;
    const candidate = beginning.slice(0, mark + match[0].trimEnd().length).trim();
    // An unfinished Markdown construct, number, abbreviation or reachable URL
    // must not be sent to TTS while the rest of the construct is still in flight.
    const lastWord = beginning.slice(0, mark)
      .match(/[\p{L}\p{N}]+$/u)?.[0].toLocaleLowerCase("tr-TR") ?? "";
    if (match[0][0] === "." && (/\d/u.test(lastWord) || lastWord.length < 2
      || /^(dr|prof|doç|örn|bkz|sn|say|no|vs|vb|yak|bk|md|madd)$/u.test(lastWord))) continue;
    if (candidate.length > 300 || /[\n\r`_*#<>[\]{}\\]|(?:https?:\/\/|www\.)/iu.test(candidate)) return null;
    const text = normalizeSpeechText(candidate);
    if ((text.match(/\p{L}/gu)?.length ?? 0) < 6) continue;
    return { text, consumed: mark + match[0].length };
  }
  return null;
}
