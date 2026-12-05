import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localProductPresentation } from "../src/image/localProductPresentation.ts";

const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQaHD4DwADZAHY4hyFrAAAAABJRU5ErkJggg==";

test("standalone product presentation embeds only selected PNG and reviewed text", () => {
  const html = localProductPresentation({ title: "Seramik Kupa", details: "El yapımı 450 ml", condition: "Kullanılmış" }, pixel);
  assert.match(html, /<html lang="tr">/);
  assert.match(html, /<h1>Seramik Kupa<\/h1>/);
  assert.match(html, /<h2>Ürün bilgileri<\/h2><p>El yapımı 450 ml<\/p>/);
  assert.match(html, /<h2>Ürün durumu<\/h2><p>Kullanılmış<\/p>/);
  assert.ok(html.includes(`<img alt="Seçilen orijinal fotoğraf" src="${pixel}">`));
  assert.match(html, /default-src 'none'; img-src data:/);
  assert.doesNotMatch(html, /https?:|<script\b|<form\b|<a\b/);
  const withoutDetails = localProductPresentation({ title: "Kupa", details: "", condition: "" }, pixel);
  assert.doesNotMatch(withoutDetails, /<section>/);
});

test("export escapes input and rejects unsafe URLs, missing title and oversized data", () => {
  const fields = { title: "</title><script>alert(1)</script>", details: '<img src="https://example.com">', condition: "A & B" };
  const safe = localProductPresentation(fields, pixel);
  assert.match(safe, /&lt;\/title&gt;&lt;script&gt;/);
  assert.match(safe, /&lt;img src=&quot;https:\/\/example\.com&quot;&gt;/);
  assert.match(safe, /A &amp; B/);
  assert.equal((safe.match(/<img /g) ?? []).length, 1);
  assert.doesNotMatch(safe, /<script\b/);
  for (const invalid of ["https://example.com/a.png", "data:image/svg+xml;base64,iVBORw0KGgo=",
    pixel + '" onload="alert(1)', "data:image/png;base64,abc=", pixel + "a".repeat(10 * 1024 * 1024)]) {
    assert.equal(localProductPresentation(fields, invalid), "");
  }
  assert.equal(localProductPresentation({ ...fields, title: "" }, pixel), "");
});

test("the selected-image panel gates download on visible review and leaves network untouched", () => {
  const studio = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../src/components/LocalProductDraft.tsx", import.meta.url), "utf8");
  assert.match(studio, /\{source && <>[\s\S]*<LocalProductDraft key=\{generation\.current\} source=\{source\}/);
  assert.match(ui, /visible && <section[\s\S]*onClick=\{downloadPresentation\}/);
  assert.match(ui, /putImageData\(source, 0, 0\);\s*const html = localProductPresentation\(value, canvas\.toDataURL\("image\/png"\)\)/);
  assert.doesNotMatch(ui, /fetch\(|WebSocket|localStorage|ipcRenderer|window\.open/);
});
