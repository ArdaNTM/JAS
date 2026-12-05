import { MAX_LOCAL_TEXT_BYTES } from "./localTextPreview.ts";

export const MAX_REVISION_FRAGMENT = 160;
const MAX_LINE = 700;
const CONTROL = /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

/** Review one literal edit against the already visible source, never alter the source. */
export function previewLocalLineRevision(lines: readonly string[], rawLine: string, search: string, replacement: string) {
  if (!/^[1-9]\d{0,3}$/.test(rawLine)) return { problem: "Geçerli bir kaynak satırı seç." } as const;
  const line = Number(rawLine), before = lines[line - 1];
  if (line > 1200 || before === undefined) return { problem: "Bu satır yerel önizlemede yok." } as const;
  if (before.length > MAX_LINE) return { problem: "Bu satır eksiksiz önizlenemeyecek kadar uzun." } as const;
  if (!search.trim() || search.length > MAX_REVISION_FRAGMENT || replacement.length > MAX_REVISION_FRAGMENT ||
      CONTROL.test(search) || CONTROL.test(replacement) || search === replacement) {
    return { problem: "Farklı ve kısa iki düz metin tanımla; yeni metin silmek için boş olabilir." } as const;
  }
  const index = before.indexOf(search);
  if (index === -1) return { problem: "Aranan ifade bu satırda bulunamadı." } as const;
  if (before.indexOf(search, index + 1) !== -1) return { problem: "Bu satırda birden çok eşleşme var; daha belirgin bir ifade seç." } as const;
  const after = before.slice(0, index) + replacement + before.slice(index + search.length);
  if (after.length > MAX_LINE) return { problem: "Önerilen satır önizleme için çok uzun." } as const;
  return { line, before, after } as const;
}

export function supportsLocalLineRevision(name: string) {
  return /\.(txt|md|markdown)$/i.test(name);
}

export const MAX_LOCAL_REVISION_DRAFTS = 2;

export type LocalRevisionDraft = Readonly<{
  line: string;
  search: string;
  replacement: string;
  reviewed: Readonly<{ line: number; before: string; after: string }>;
}>;

export function addLocalRevisionDraft(drafts: readonly LocalRevisionDraft[], draft: LocalRevisionDraft) {
  if (drafts.length >= MAX_LOCAL_REVISION_DRAFTS || drafts.some(item => item.reviewed.line === draft.reviewed.line)) return drafts;
  return [...drafts, draft];
}

/** Apply only separately reviewed and accepted lines to a new UTF-8 snapshot. */
export function localRevisionBatchCopy(name: string, bytes: Uint8Array, drafts: readonly LocalRevisionDraft[]) {
  if (!drafts.length || drafts.length > MAX_LOCAL_REVISION_DRAFTS ||
      new Set(drafts.map(item => item.reviewed.line)).size !== drafts.length) {
    throw new Error("Bir veya iki farklı gözden geçirilmiş satır seç.");
  }
  const format = /\.(txt|md|markdown)$/i.exec(name)?.[1].toLowerCase();
  if (!format || !bytes.length || bytes.length > MAX_LOCAL_TEXT_BYTES) throw new Error("Bu belge kopya için uygun değil.");
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const parts = text.slice(bom.length).split(/(\r\n|\r|\n)/);
  const source = parts.filter((_, n) => n % 2 === 0);
  for (const { line, search, replacement, reviewed } of drafts) {
    const actual = previewLocalLineRevision(source, line, search, replacement);
    if ("problem" in actual || actual.line !== reviewed.line || actual.before !== reviewed.before || actual.after !== reviewed.after) {
      throw new Error("Kaynak satırı önizlemeyle aynı değil; kopya oluşturulmadı.");
    }
    parts[(actual.line - 1) * 2] = actual.after;
  }
  const copy = new TextEncoder().encode(bom + parts.join(""));
  if (copy.length > MAX_LOCAL_TEXT_BYTES) throw new Error("Düzenlenen kopya 256 KB sınırını aşıyor.");
  const base = (name.split(/[/\\]/).pop() ?? "").replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N}_. -]/gu, "").slice(0, 60).replace(/^[. ]+|[. ]+$/g, "");
  return { name: (base || "aura-belge") + "-duzenlenmis." + format, bytes: copy };
}

export function localRevisionCopy(
  name: string, bytes: Uint8Array, line: string, search: string, replacement: string,
  reviewed: LocalRevisionDraft["reviewed"],
) {
  return localRevisionBatchCopy(name, bytes, [{ line, search, replacement, reviewed }]);
}
