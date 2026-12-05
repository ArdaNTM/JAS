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
