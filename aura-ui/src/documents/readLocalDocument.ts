import { MAX_DOCX_BYTES, readLocalDocx } from "./localDocx.ts";
import { readLocalXlsx } from "./localXlsx.ts";
import { MAX_LOCAL_PDF_BYTES } from "./localPdfText.ts";
import { makeExtractedSource, workbookRows } from "./localCollectionSource.ts";
import { cleanLocalDisplay, MAX_LOCAL_TEXT_BYTES, previewLocalSourceLines, previewLocalText, supportsLocalText } from "./localTextPreview.ts";
import { addLocalSource, MAX_COMPARISON_SOURCES, type LocalSource } from "./localDocumentComparison.ts";

export async function readLocalDocument(file: Pick<File, "name" | "size" | "arrayBuffer">, id: number, signal: AbortSignal) {
  const name = file.name;
  const docx = /\.docx$/i.test(name);
  const xlsx = /\.xlsx$/i.test(name);
  const pdf = /\.pdf$/i.test(name);
  if (!docx && !xlsx && !pdf && !supportsLocalText(name)) throw new Error("TXT, Markdown, CSV, TSV, DOCX, XLSX veya PDF seç.");
  const maxBytes = pdf ? MAX_LOCAL_PDF_BYTES : docx || xlsx ? MAX_DOCX_BYTES : MAX_LOCAL_TEXT_BYTES;
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > maxBytes) {
    throw new Error(docx || xlsx || pdf ? "En fazla 4 MB boyutunda dolu bir belge seç." : "En fazla 256 KB boyutunda dolu bir dosya seç.");
  }
  signal.throwIfAborted();
  const buffer = await file.arrayBuffer();
  signal.throwIfAborted();
  if (buffer.byteLength !== file.size) throw new Error("Dosya boyutu değişti; dosyayı yeniden seç.");
  const bytes = new Uint8Array(buffer);
  const book = xlsx ? await readLocalXlsx(buffer) : null;
  let pdfText: Awaited<ReturnType<typeof import("./readLocalPdf.ts").readLocalPdf>> | null = null;
  if (pdf) {
    const { readLocalPdf } = await import("./readLocalPdf.ts");
    signal.throwIfAborted();
    pdfText = await readLocalPdf(buffer, signal);
  }
  const preview = pdfText ? previewLocalSourceLines(name, pdfText.pages.map(page => page.text)) : docx
    ? previewLocalSourceLines(name, await readLocalDocx(buffer)) : xlsx ? previewLocalSourceLines(name, []) : previewLocalText(name, bytes);
  signal.throwIfAborted();
  const pdfInfo = pdfText ? { total: pdfText.totalPages, read: pdfText.pages.length,
    shortened: pdfText.pages.some(page => page.shortened) } : null;
  const source = pdfText
    ? makeExtractedSource(id, name, pdfText.pages.map(page => ({ text: page.text, citation: "Sayfa " + page.number })),
      pdfText.pages.length < pdfText.totalPages || pdfText.pages.some(page => page.shortened))
    : book ? makeExtractedSource(id, name, workbookRows(book), book.some(sheet => sheet.limited))
      : docx ? makeExtractedSource(id, name, preview.sourceLines.map((text, index) => ({
          text, citation: "Paragraf " + (index + 1),
        })), preview.lineLimitReached)
        : preview.sourceLines.some(line => line.trim()) ? { id, bytes: bytes.byteLength, preview } : null;
  return { bytes, source, book, pdfInfo, preview };
}

export async function readLocalDocumentBatch(
  files: readonly Pick<File, "name" | "size" | "arrayBuffer">[], existing: readonly LocalSource[],
  nextId: () => number, signal: AbortSignal,
) {
  // Reject excess selections before reading even one file. Read only one file at a time.
  if (!files.length || files.length + existing.length > MAX_COMPARISON_SOURCES) throw new Error("En fazla 4 belge eklenebilir.");
  let sources = existing;
  const skipped: { position: number; name: string; explanation: string }[] = [];
  for (const [index, file] of files.entries()) {
    signal.throwIfAborted();
    try {
      const { source } = await readLocalDocument(file, nextId(), signal);
      if (!source) throw new Error("Aranabilir metin bulunamadı.");
      sources = addLocalSource(sources, source);
    } catch (reason) {
      signal.throwIfAborted();
      skipped.push({ position: index + 1, name: cleanLocalDisplay(file.name).slice(0, 100), explanation: reason instanceof Error ? reason.message : "Dosya okunamadı." });
    }
  }
  signal.throwIfAborted();
  return { sources, skipped, added: sources.length - existing.length };
}
