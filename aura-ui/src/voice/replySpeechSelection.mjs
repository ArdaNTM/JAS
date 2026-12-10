/** Prepare an independent speech copy; never rewrite transcript/history. */
export function normalizeSpeechText(raw) {
  const clean = raw.replace(/\r\n?/g, "\n")
    .replace(/[0-9#*]\uFE0F?\u20E3|[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D]+/gu, " ")
    // Treat an unclosed code fence as code through the end of the reply.
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/!?\[([^\[\]]+)\]\(\s*(?:https?:\/\/|www\.)[^)]*\)/gi, "$1")
    .replace(/(?:https?:\/\/|www\.)[^\s<>{}\[\]"']+/gi, url => url.match(/[.!?;:,]+$/)?.[0] ?? " ")
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_match, a, b) => a || b)
    .replace(/(?<!\w)\*([^*\n]+)\*(?!\w)|(?<!\w)_([^_\n]+)_(?!\w)/g, (_match, a, b) => a || b)
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/<[^<>]*>/g, " ")
    .replace(/\[\^?\d+\]|\[kaynak\s*\d+\]/gi, " ");

  // A deliberately formatted list or heading needs a speech pause, but a
  // wrapped line in ordinary prose does not. Keep the original reading order.
  const units = [];
  let unit = "";
  let priorStructured = false;
  function flush() { if (unit) units.push(unit); unit = ""; }
  for (const rawLine of clean.split("\n")) {
    if (!rawLine.trim()) { flush(); priorStructured = false; continue; }
    const list = /^\s*(?:[-*+]|\d+[.)])\s+/;
    const heading = /^\s{0,3}#{1,6}\s+/;
    const structured = list.test(rawLine) || heading.test(rawLine);
    const line = rawLine.replace(list, "").replace(heading, "").replace(/^\s*>\s*/, "")
      .replace(/[*#`~_]+/g, " ")
      .replace(/\s+([,.;:!?])/g, "$1").replace(/\s+/g, " ").trim();
    if (!line || /^[.!?;:,]+$/.test(line)) continue;
    if (structured || priorStructured) flush();
    unit += unit ? " " + line : line;
    priorStructured = structured;
  }
  flush();
  return units.map((part, index) =>
    index + 1 < units.length && !/[.!?;:,…][”’"'»)]*$/u.test(part) ? part + "." : part,
  ).join(" ");
}

const NOT_END_OF_SENTENCE = new Set(["dr", "prof", "doç", "örn", "bkz", "sn", "say", "no", "s", "vs", "vb", "mr", "mrs", "ms"]);
function sentenceBoundary(rest, max) {
  let boundary = -1;
  for (const match of rest.slice(0, max + 1).matchAll(/[.!?…][”’"'»)]*\s/gu)) {
    const start = match.index;
    const end = start + match[0].length - 1;
    if (start < Math.floor(max / 3) || end > max) continue;
    const preceding = rest.slice(0, start).match(/[\p{L}]+$/u)?.[0].toLocaleLowerCase("tr-TR");
    if (match[0][0] === "." && preceding && (preceding.length === 1 || NOT_END_OF_SENTENCE.has(preceding))) continue;
    boundary = end;
  }
  return boundary;
}

/** Keep all voiced text while respecting the existing bounded TTS requests. */
export function speechChunks(raw, max = 700) {
  return splitNormalizedSpeech(normalizeSpeechText(raw), speechChunkLimit(max));
}

function speechChunkLimit(max) {
  return Number.isSafeInteger(max) && max >= 2 ? max : 700;
}

function splitNormalizedSpeech(rest, limit) {
  const result = [];
  while (rest.length > limit) {
    const boundary = sentenceBoundary(rest, limit);
    let length = boundary > 0 ? boundary : rest.lastIndexOf(" ", limit);
    if (length <= 0) {
      // Cap long tokens without splitting a surrogate pair.
      const lastUnit = rest.charCodeAt(limit - 1);
      length = lastUnit >= 0xd800 && lastUnit <= 0xdbff ? limit - 1 : limit;
    }
    const part = rest.slice(0, length).trim();
    if (part) result.push(part);
    rest = rest.slice(length).trimStart();
  }
  if (rest) result.push(rest);
  return result;
}


// These are complete standalone utterances, not guesses about how an
// open clause will end. Preserve the words and spelling picked by the model.
const ACOUSTIC_STANDALONE_PARAGRAPHS = new Set([
  "evet", "hayır", "bilmiyorum", "emin değilim", "hazırım", "anladım",
  "merhaba", "selam", "günaydın", "iyi akşamlar", "iyi geceler",
  "teşekkür ederim", "rica ederim",
]);

// These short turns already carry meaning without the next clause.
const ACOUSTIC_SHORT_ANSWERS = new Set(["evet", "hayır", "olur", "peki", "tabii", "selam"]);

function isAcousticShortAnswer(text) {
  return /[.!]$/u.test(text) && ACOUSTIC_SHORT_ANSWERS.has(text.slice(0, -1).toLocaleLowerCase("tr-TR"));
}

function completedStandaloneParagraph(beginning) {
  const match = /^(?:[ \t]*\r?\n){0,4} {0,3}(\*\*)?([\p{L}]+(?: [\p{L}]+)?)(\*\*)?[ \t]*\r?\n[ \t]*\r?\n/u.exec(beginning);
  if (!match || match[1] !== match[3] || !ACOUSTIC_STANDALONE_PARAGRAPHS.has(match[2].toLocaleLowerCase("tr-TR"))) {
    return null;
  }
  return { text: match[2], consumed: match[0].length };
}

/** A balanced strong list item can speak before the following item finishes.
 * A same-indent peer witnesses a real list rather than a wrapped line. For
 * numbered lists require 1→2 with the same delimiter; decimals and stray
 * ordinals are not authority. Never consume any of the peer. */
/** A list cursor is derived only after an exact peer witnesses the sealed item. */
export function witnessedAcousticListSpeech(beginning, cursor = null, allowBriefAnswer = true) {
  const match = /^(?<blank>(?:[ \t]*\r?\n){0,4})(?<indent> {0,3})(?<marker>[*+-]|[1-9]\d?[.)]) {1,3}(?<raw>\S[^\r\n]{0,299})\r?\n/u.exec(beginning.slice(0, 330));
  if (!match) return null;
  const { blank, indent, marker, raw } = match.groups;
  const numbered = marker.length > 1, ordinal = numbered ? Number(marker.slice(0, -1)) : 0;
  if (cursor ? blank || cursor.prefix !== indent + marker : numbered && ordinal !== 1) return null;
  if (ordinal >= 99) return null;
  const nextPrefix = indent + (numbered ? String(ordinal + 1) + marker.at(-1) : marker);
  const peer = beginning.slice(match[0].length, 330);
  if (!peer.startsWith(nextPrefix)) return null;
  const peerBody = peer.slice(nextPrefix.length);
  const itemSource = raw.trimEnd();
  const strong = /^\*\*([^*\r\n]+)\*\*$/u.exec(itemSource);
  // Keep the existing plain asterisk path. Other plain list forms are
  // already handled by plain speech selection; don't alter that behavior.
  if (marker === "*" ? Boolean(strong) : !strong) return null;
  if (!(strong ? /^ {1,3}(?:\*\*)?[\p{L}\p{N}]/u : /^ {1,3}[\p{L}\p{N}]/u).test(peerBody)) return null;

  const item = strong?.[1] ?? itemSource;
  // Recognize a single already-complete sentence only. The original spelling
  // (not a cleaned link, markup or abbreviation) must be the spoken copy.
  if (item.trim() !== item || /["«»“”()]/u.test(item) || /[’']$/u.test(item)) return null;
  const projected = firstStreamSpeech(item + " ", allowBriefAnswer);
  if (!projected || projected.text !== item || projected.consumed !== item.length + 1
      || normalizeSpeechText(match[0]) !== item) return null;
  return { text: item, consumed: match[0].length, next: { prefix: nextPrefix } };
}

function completedListItem(beginning, allowBriefAnswer) {
  const item = witnessedAcousticListSpeech(beginning, null, allowBriefAnswer);
  return item ? { text: item.text, consumed: item.consumed } : null;
}


/** A small internal highlight can be projected only once the raw sentence
 * and its line/space delimiter are complete. Preserve lexical code points. */
function completedInlineEmphasis(beginning, allowBriefAnswer) {
  const opening = /^(?:[ \t]*\r?\n){0,4} {0,3}/u.exec(beginning)[0];
  const source = beginning.slice(opening.length);
  if (!/^\S/u.test(source) || !source.includes("**")) return null;

  for (const boundary of source.matchAll(/[.!?…](?<after>(?:[ \t]+|\r?\n)+)/gu)) {
    const rawEnd = boundary.index + 1;
    const raw = source.slice(0, rawEnd);
    if (/["«»“”()\r\n]/u.test(raw) || /[’']$/u.test(raw)) return null;
    let highlights = 0;
    const plain = raw.replace(/(?<![\p{L}\p{M}\p{N}*])\*\*([\p{L}\p{M}\p{N}]+(?: [\p{L}\p{M}\p{N}]+){0,4})\*\*(?![\p{L}\p{M}\p{N}*])/gu,
      (_matched, words) => { highlights++; return words; });
    if (highlights > 2 || plain.includes("*")) return null;
    // An abbreviation before the first highlight can satisfy the outer
    // punctuation scan, but cannot independently become speech.
    if (!highlights) {
      if (firstStreamSpeech(plain + " ", allowBriefAnswer)) return null;
      continue;
    }
    const projected = firstStreamSpeech(plain + " ", allowBriefAnswer);
    if (!projected) continue;
    if (projected.text !== plain || projected.consumed !== plain.length + 1
        || normalizeSpeechText(raw) !== plain) return null;
    return { text: plain, consumed: opening.length + rawEnd + boundary.groups.after.length };
  }
  return null;
}


function completedStructuredAcousticPrefix(beginning) {
  return completedStandaloneParagraph(beginning) ?? completedListItem(beginning, true)
    ?? completedInlineEmphasis(beginning, true);
}

/** A stable plain Turkish sentence can be voiced while the stream is still open.
 * Leave formatted/ambiguous prefixes for the complete-text speech renderer. */
export function firstStreamSpeech(raw, allowBriefAnswer = false, allowAcousticPrefix = false) {
  const beginning = raw.slice(0, 330);
  if (allowAcousticPrefix && allowBriefAnswer) {
    // A real blank paragraph, including both halves of any CRLF, seals a
    // short explicit utterance. Nothing opens on a single wrapped line or
    // unfinished emphasis. No punctuation is injected to the speech copy.
    const structured = completedStructuredAcousticPrefix(beginning);
    if (structured) return structured;
  }
  if (allowAcousticPrefix && beginning.trimStart().startsWith("**")) {
    // One explicitly closed, plain sentence at the start of an authorized
    // acoustic reply. Don't treat arbitrary Markdown as stable speech.
    // Native thought removal may leave a blank paragraph before the
    // answer. Blank lines and a complete LF/CRLF are delimiters, never part
    // of the spoken sentence. Four spaces or a tab before content are code.
    const strong = /^(?:[ \t]*\r?\n){0,4} {0,3}\*\*([^*\r\n]{1,300})\*\*(?:[ \t]+|\r?\n)/u.exec(beginning);
    if (!strong) return null;
    const wrapped = strong[1];
    if (wrapped.trim() !== wrapped) return null;
    const projected = firstStreamSpeech(wrapped + " ", allowBriefAnswer);
    if (!projected || projected.consumed !== wrapped.length + 1) return null;
    // The spoken copy has no emphasis characters; tell the caller where
    // the original raw content actually ends to avoid duplicating its tail.
    return { text: projected.text, consumed: strong[0].length };
  }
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
    // A verified live turn can answer a yes/no question without holding
    // "Evet." or "Hayır." for its explanation. Only negotiated acoustic
    // replies accept other exact standalone acknowledgments on the first clip.
    // Never generalize this to questions, ellipses, or rewritten Markdown.
    const short = text.toLocaleLowerCase("tr-TR");
    const briefAnswer = allowBriefAnswer && (/^(evet|hayır)\.$/u.test(short)
      || (allowAcousticPrefix && text === candidate && isAcousticShortAnswer(candidate)));
    if (!briefAnswer && (text.match(/\p{L}/gu)?.length ?? 0) < 6) continue;
    return { text, consumed: mark + match[0].length };
  }
  return null;
}


/** A committed acoustic reply can synthesize one verified first sentence
 * separately instead of making Piper finish its explanation in the same WAV.
 * No general Markdown splitting and no change to the already-normalized text. */
export function completedAcousticSpeech(raw, max = 420) {
  const limit = speechChunkLimit(max);
  // The committed reply uses the same raw structure proofs as streaming.
  // Normalization alone would erase the original separators and markup.
  const structured = completedStructuredAcousticPrefix(raw.slice(0, 330));
  if (structured && structured.text.length <= limit) {
    return [structured.text, ...splitNormalizedSpeech(normalizeSpeechText(raw.slice(structured.consumed)), limit)];
  }
  const normalized = normalizeSpeechText(raw);
  const first = firstStreamSpeech(normalized, true, true);
  if (!first || first.consumed >= normalized.length || first.text.length > limit
    || /["«»“”()]/u.test(first.text) || /[’']$/u.test(first.text)
    || normalized.slice(0, first.consumed).trim() !== first.text) {
    return splitNormalizedSpeech(normalized, limit);
  }

  // The actual raw answer must contain that same complete punctuated first
  // sentence, optionally wrapped once in ordinary inline emphasis. Do not
  // mistake a normalized heading, fenced source, link, or indented code for it.
  const source = raw.replace(/^(?:[ \t]*\r?\n){0,4} {0,3}/u, "");
  const spelled = [first.text, `*${first.text}*`, `_${first.text}_`, `**${first.text}**`, `__${first.text}__`];
  if (!spelled.some(prefix => source.startsWith(prefix) && /^[ \t\r\n]/u.test(source.slice(prefix.length)))) {
    return splitNormalizedSpeech(normalized, limit);
  }
  return [first.text, ...splitNormalizedSpeech(normalized.slice(first.consumed), limit)];
}


/** Retain only the same conservative leading sentences used by early speech.
 * A validated model length limit is not permission to voice the trailing fragment.
 */
export function finishVoiceAtLimit(raw, alreadyReserved = 0, allowAcousticBrief = false, listCursor = null) {
  let end = alreadyReserved;
  const segments = [];
  for (let count = 0; count < 12 && end < raw.length; count++) {
    // At EOF there is no further whitespace token, but a complete final
    // punctuation mark is still usable under the same prefix guard.
    const rest = raw.slice(end);
    if (listCursor) {
      const sealed = witnessedAcousticListSpeech(rest, listCursor);
      if (!sealed) break;
      end += sealed.consumed;
      listCursor = sealed.next;
      segments.push(sealed.text);
      continue;
    }
    // A provider can commit one fully punctuated short answer in its limit
    // record, with no trailing space. Use the same exact first acoustic
    // vocabulary; trailing fragments are still ineligible.
    const head = rest.match(/^[\p{L}]+[.!](?=[ \t\r\n]|$)/u)?.[0];
    const approvedBrief = allowAcousticBrief && end === 0 && Boolean(head && isAcousticShortAnswer(head));
    const next = firstStreamSpeech(rest + " ", approvedBrief, approvedBrief);
    if (!next) break;
    end = Math.min(end + next.consumed, raw.length);
    segments.push(next.text);
  }
  return { completePrefix: raw.slice(0, end).trimEnd(), segments };
}
