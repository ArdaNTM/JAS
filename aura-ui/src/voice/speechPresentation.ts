/** Prepare an independent speech copy; never rewrite transcript/history. */
export function normalizeSpeechText(raw: string): string {
  const clean = raw.replace(/\r\n?/g, "\n")
    .replace(/[0-9#*]\uFE0F?\u20E3|[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D]+/gu, " ")
    // Treat an unclosed code fence as code through the end of the reply.
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/!?\[([^\[\]]+)\]\(\s*(?:https?:\/\/|www\.)[^)]*\)/gi, "$1")
    .replace(/(?:https?:\/\/|www\.)[^\s<>{}\[\]"']+/gi, url => url.match(/[.!?;:,]+$/)?.[0] ?? " ")
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_match, a: string, b: string) => a || b)
    .replace(/(?<!\w)\*([^*\n]+)\*(?!\w)|(?<!\w)_([^_\n]+)_(?!\w)/g, (_match, a: string, b: string) => a || b)
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/<[^<>]*>/g, " ")
    .replace(/\[\^?\d+\]|\[kaynak\s*\d+\]/gi, " ");

  // A deliberately formatted list or heading needs a speech pause, but a
  // wrapped line in ordinary prose does not. Keep the original reading order.
  const units: string[] = [];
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
function sentenceBoundary(rest: string, max: number) {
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
export function speechChunks(raw: string, max = 700): string[] {
  const limit = Number.isSafeInteger(max) && max >= 2 ? max : 700;
  const result: string[] = [];
  let rest = normalizeSpeechText(raw);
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
