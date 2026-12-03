export const MAX_LOCAL_TEXT_BYTES = 256 * 1024;
const MAX_LINES = 1200;
const MAX_LINE_DISPLAY = 700;
export const MAX_SEARCH_RESULTS = 40;

export type LocalLine = { number: number; text: string; shortened: boolean };
export type LocalTextPreview = { name: string; lines: LocalLine[]; lineLimitReached: boolean };

export function supportsLocalText(name: string) {
  return /\.(txt|md|markdown|csv|tsv)$/i.test(name);
}

export function previewLocalText(name: string, bytes: Uint8Array): LocalTextPreview {
  if (!supportsLocalText(name)) throw new Error("TXT, Markdown, CSV veya TSV seç.");
  if (!bytes.length || bytes.length > MAX_LOCAL_TEXT_BYTES) throw new Error("En fazla 256 KB boyutunda dolu bir dosya seç.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Dosya UTF-8 metin olarak okunamadı.");
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) throw new Error("Bu dosya güvenli düz metin olarak okunamadı.");
  const clean = (value: string) => value.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "");
  const raw = text.replace(/\r\n?/g, "\n").split("\n");
  return {
    name: clean(name.replace(/[/\\]/g, "_")).slice(0, 100),
    lines: raw.slice(0, MAX_LINES).map((value, i) => ({
      number: i + 1, text: clean(value).slice(0, MAX_LINE_DISPLAY), shortened: value.length > MAX_LINE_DISPLAY,
    })),
    lineLimitReached: raw.length > MAX_LINES,
  };
}

export function findLocalLines(preview: LocalTextPreview, query: string): LocalLine[] {
  const key = query.trim().slice(0, 100).normalize("NFC").toLocaleLowerCase("tr-TR");
  return key ? preview.lines.filter(line => line.text.normalize("NFC").toLocaleLowerCase("tr-TR").includes(key))
    .slice(0, MAX_SEARCH_RESULTS) : preview.lines.slice(0, MAX_SEARCH_RESULTS);
}
