import test from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { collectPdfText, localPdfOptions, validatePdfBytes } from "../src/documents/localPdfText.ts";

function fixture() {
  const commands = "BT /F1 14 Tf 50 700 Td (AURA PDF TEXT) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    "<< /Length " + commands.length + " >>\nstream\n" + commands + "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = ["0000000000 65535 f \n"];
  objects.forEach((value,i)=>{
    offsets.push(String(pdf.length).padStart(10,"0") + " 00000 n \n");
    pdf += (i+1) + " 0 obj\n" + value + "\nendobj\n";
  });
  const xref = pdf.length;
  pdf += "xref\n0 "+ offsets.length + "\n" + offsets.join("") + "trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
  return new TextEncoder().encode(pdf).buffer;
}

test("extracts a synthetic real PDF page through the pinned parser without requesting network resources", async () => {
  const buffer = fixture();
  validatePdfBytes(buffer);
  const fetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("local text may not fetch"); };
  const doc = getDocument({ data: new Uint8Array(buffer), ...localPdfOptions });
  try {
    assert.deepEqual(await collectPdfText(await doc.promise), {
      totalPages: 1, pages: [{number:1,text:"AURA PDF TEXT",shortened:false}],
    });
  } finally {
    await doc.destroy();
    globalThis.fetch = fetch;
  }
});

test("caps page count, text size, cleanup and invalid file headers", async () => {
  let cancelled = 0, read = 0;
  const pages = await collectPdfText({
    numPages: 99,
    getPage() {
      read++;
      return {streamTextContent: () => new ReadableStream({
        start(c) {c.enqueue({items:[{str:"x".repeat(9000)}]});},
        cancel() {cancelled++;}
      })};
    }
  });
  assert.equal(pages.totalPages, 99);
  assert.equal(read, 24);
  assert.equal(cancelled, 24);
  assert.equal(pages.pages[23].text.length, 8000);
  assert.ok(pages.pages.every(p=>p.shortened));
  assert.throws(() => validatePdfBytes(new Uint8Array(20).buffer), /PDF/);
});
