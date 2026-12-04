import { cleanLocalDisplay } from "./localTextPreview.ts";

export const MAX_LOCAL_PDF_BYTES = 4 * 1024 * 1024;
const MAX_PAGES = 24;
const MAX_CHARS_PER_PAGE = 8000;
const MAX_PAGE_ITEMS = 8000;

type PageProxy = {
  streamTextContent(): ReadableStream<{ items: Array<{ str?: unknown; hasEOL?: unknown }> }>;
};
type PdfProxy = { numPages: number; getPage(n: number): Promise<PageProxy> };
export type LocalPdfText = { totalPages: number; pages: { number: number; text: string; shortened: boolean }[] };

export function validatePdfBytes(buffer: ArrayBuffer) {
  if (buffer.byteLength < 8 || buffer.byteLength > MAX_LOCAL_PDF_BYTES
    || new TextDecoder().decode(new Uint8Array(buffer, 0, 5)) !== "%PDF-") {
    throw new Error("4 MB’a kadar geçerli ve standart bir PDF seç.");
  }
}

export const localPdfOptions = {
  disableAutoFetch: true,
  disableFontFace: true,
  disableRange: true,
  disableStream: true,
  enableXfa: false,
  isEvalSupported: false, // Retained as deny-by-default if the packaged reader exposes it.
  isImageDecoderSupported: false,
  isOffscreenCanvasSupported: false,
  stopAtErrors: true,
  useSystemFonts: false,
  useWasm: false,
  useWorkerFetch: false,
  verbosity: 0,
};

export async function collectPdfText(doc: PdfProxy): Promise<LocalPdfText> {
  const count = doc.numPages;
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("PDF sayfa sayısı geçersiz.");
  const pages: LocalPdfText["pages"] = [];
  for (let number = 1; number <= Math.min(count, MAX_PAGES); number++) {
    const page = await doc.getPage(number);
    const reader = page.streamTextContent().getReader();
    let text = "", seen = 0, shortened = false, done = false;
    try {
      while (!shortened) {
        const chunk = await reader.read();
        if (chunk.done) { done = true; break; }
        for (const item of chunk.value.items) {
          if (++seen > MAX_PAGE_ITEMS) { shortened = true; break; }
          if (typeof item.str !== "string") continue;
          const part = item.str.slice(0, MAX_CHARS_PER_PAGE + 1) + (item.hasEOL === true ? "\n" : " ");
          text += part.slice(0, MAX_CHARS_PER_PAGE - text.length);
          if (text.length >= MAX_CHARS_PER_PAGE) { shortened = true; break; }
        }
      }
    } finally {
      if (!done) await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    const clean = cleanLocalDisplay(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
    pages.push({ number, text: clean, shortened });
  }
  return { totalPages: count, pages };
}
