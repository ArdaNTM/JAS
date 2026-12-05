import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { confirmedPhotoNotes, localProductDraft } from "../src/image/localProductDraft.ts";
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
  assert.match(ui, /putImageData\(source, 0, 0\);\s*const html = localProductPresentation\(value, canvas\.toDataURL\("image\/png"\), notes\)/);
  assert.doesNotMatch(ui, /fetch\(|WebSocket|localStorage|ipcRenderer|window\.open/);
});

test("marked observations agree across listing and static offline export, separately from general condition", () => {
  const values = { title: "Kupa", details: "", condition: "Kullanılmış" };
  const observations = [ " Sapın altında\nçizik ", "Kenar <b>mat</b> & temiz" ];
  assert.deepEqual(confirmedPhotoNotes(observations), ["Sapın altında çizik", "Kenar <b>mat</b> & temiz"]);
  const listing = localProductDraft(values, observations);
  const html = localProductPresentation(values, pixel, observations);
  assert.match(listing, /Durum: Kullanılmış\n\nFotoğraf gözlemleri \(elle doğrulandı\):\n- Sapın altında çizik\n- Kenar <b>mat<\/b> & temiz$/);
  assert.match(html, /Ürün durumu<\/h2><p>Kullanılmış<\/p><\/section><section><h2>Fotoğraf gözlemleri \(elle doğrulandı\)<\/h2><ul><li><bdi>Sapın altında çizik<\/bdi><\/li><li><bdi>Kenar &lt;b&gt;mat&lt;\/b&gt; &amp; temiz<\/bdi><\/li><\/ul>/);
  assert.ok(html.includes(pixel));
  assert.doesNotMatch(localProductPresentation(values, pixel, observations.slice(0, 1)), /Kenar/);
  assert.deepEqual(confirmedPhotoNotes(["Çizik", "Çizik", "x".repeat(141), "\u202E   ", "Beşinci"]), ["Çizik"]);
});

test("photo-review component exposes an explicit confirmation action, bounds, and removable reviewed notes", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: LocalProductDraft, ConfirmedProductPhotoNotes } = await server.ssrLoadModule("/src/components/LocalProductDraft.tsx");
    const markup = renderToStaticMarkup(React.createElement(LocalProductDraft, {
      source: { width: 1, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255]) },
    }));
    assert.match(markup, /Fotoğraf gözlemi ekle/);
    assert.match(markup, /Yeni gözlem<input[^>]*maxLength="140"/);
    assert.match(markup, /<button[^>]*disabled="">Doğrula ve taslağa ekle/);
    assert.doesNotMatch(markup, /HTML taslağını indir/);
    const notes = ["Sap çizik", "Kenar <mat>"];
    const reviewed = renderToStaticMarkup(React.createElement(ConfirmedProductPhotoNotes, { notes, onRemove() {} }));
    assert.match(reviewed, /Gözlemi kaldır: Sap çizik/);
    assert.match(reviewed, /<bdi>Kenar &lt;mat&gt;<\/bdi>/);
    const presentation = renderToStaticMarkup(React.createElement(ConfirmedProductPhotoNotes, { notes }));
    assert.doesNotMatch(presentation, /<button/);
    const ui = readFileSync(new URL("../src/components/LocalProductDraft.tsx", import.meta.url), "utf8");
    assert.match(ui, /setNotes\(previous => previous\.filter\(value => value !== note\)\)/);
    assert.match(ui, /localProductDraft\(value, notes\)/);
    assert.match(ui, /if \(!visible \|\| notePending\) return;/);
  } finally { await server.close(); }
});
