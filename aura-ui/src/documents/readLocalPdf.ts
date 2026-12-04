import { getDocument, PDFWorker } from "pdfjs-dist";
import workerAsset from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { collectPdfText, localPdfOptions, validatePdfBytes } from "./localPdfText";

const TIME_BUDGET_MS = 9000;

export async function readLocalPdf(buffer: ArrayBuffer, signal: AbortSignal) {
  validatePdfBytes(buffer);
  signal.throwIfAborted();
  const nativeWorker = new Worker(workerAsset, { type: "module", name: "aura-local-pdf-text" });
  let worker: PDFWorker | undefined;
  let task: ReturnType<typeof getDocument> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: () => void = () => undefined;
  try {
    const interrupted = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("PDF önizleme zaman sınırına ulaştı.")), TIME_BUDGET_MS);
      stop = () => reject(new DOMException("PDF önizleme iptal edildi.", "AbortError"));
      signal.addEventListener("abort", stop, { once: true });
    });
    const parsed = (async () => {
      // Supply the dedicated port explicitly, never fall back to a main-thread parser.
      worker = PDFWorker.create({ port: nativeWorker });
      task = getDocument({ data: new Uint8Array(buffer), worker, ...localPdfOptions });
      // Only PDF text streams; no viewer, annotations, JS, forms, links or attachments.
      const doc = await task.promise;
      return collectPdfText(doc);
    })();
    return await Promise.race([parsed, interrupted]);
  } finally {
    signal.removeEventListener("abort", stop);
    clearTimeout(timer);
    // Do not wait for a stuck document to cooperate with cleanup.
    void task?.destroy().catch(() => undefined);
    worker?.destroy();
    nativeWorker.terminate();
  }
}
