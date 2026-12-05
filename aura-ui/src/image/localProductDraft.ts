const MAX_PREVIEW_PIXELS = 1280 * 1280;

export function photoPalette(pixels: Uint8ClampedArray): string[] {
  if (!pixels.length || pixels.length % 4 || pixels.length / 4 > MAX_PREVIEW_PIXELS) return [];
  const bins = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bin = bins.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bin.count++;
    bin.r += r; bin.g += g; bin.b += b;
    bins.set(key, bin);
  }
  return [...bins.entries()].sort(([a, x], [b, y]) => y.count - x.count || a - b).slice(0, 4)
    .map(([, { count, r, g, b }]) =>
      "#" + [r, g, b].map(sum => Math.round(sum / count).toString(16).padStart(2, "0")).join(""));
}

export const PRODUCT_DRAFT_LIMIT = { title: 100, details: 600, condition: 240 } as const;

export const PRODUCT_PHOTO_NOTES = { count: 4, length: 140 } as const;

export function confirmedPhotoNotes(notes: readonly string[]): string[] {
  const clean: string[] = [];
  for (const note of notes.slice(0, PRODUCT_PHOTO_NOTES.count)) {
    if (typeof note !== "string" || note.length > PRODUCT_PHOTO_NOTES.length) continue;
    const value = note.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
    if (value && !clean.includes(value)) clean.push(value);
  }
  return clean;
}

export type ProductDraftFields = Record<keyof typeof PRODUCT_DRAFT_LIMIT, string>;

export function reviewedProductText(fields: ProductDraftFields) {
  function clean(key: keyof ProductDraftFields) {
    return fields[key].slice(0, PRODUCT_DRAFT_LIMIT[key]).replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  }
  return { title: clean("title"), details: clean("details"), condition: clean("condition") };
}

export function localProductDraft(fields: ProductDraftFields, notes: readonly string[] = []): string {
  const { title, details, condition } = reviewedProductText(fields);
  if (!title) return "";
  const confirmed = confirmedPhotoNotes(notes);
  return [title, details, condition ? "Durum: " + condition : "",
    confirmed.length ? ["Fotoğraf gözlemleri (elle doğrulandı):", ...confirmed.map(note => "- " + note)].join("\n") : ""]
    .filter(Boolean).join("\n\n");
}
