import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readLocalDocumentBatch } from "../src/documents/readLocalDocument.ts";
import { compareDocumentPair } from "../src/documents/localDocumentPairDiff.ts";

async function files(oldText, newText) {
  let id = 0;
  const { sources } = await readLocalDocumentBatch([
    new File([oldText], "dün.md"), new File([newText], "bugün.txt"),
  ], [], () => ++id, new AbortController().signal);
  return sources;
}

test("actual selected TXT/Markdown source lines preserve previous/new numbering", async () => {
  const [before, after] = await files("Başlık\r\nTekrar\r\nEski ölçü\r\nTekrar\r\nDipnot",
    "Başlık\nTekrar\nYeni ölçü\nTekrar\nDipnot\nSon");
  const result = compareDocumentPair(before, after);
  assert.deepEqual({ ...result, visible: result.visible.map(({ changed, ...line }) => line) }, { before: 1, after: 2, visible: [
    { kind: "before", line: 3, text: "Eski ölçü", shortened: false },
    { kind: "after", line: 3, text: "Yeni ölçü", shortened: false },
    { kind: "after", line: 6, text: "Son", shortened: false },
  ] });
  assert.equal(before.preview.sourceLines[2], "Eski ölçü");
  assert.deepEqual(compareDocumentPair(after, { ...after, id: 8 }), { before: 0, after: 0, visible: [] });
});

test("incomplete or unsupported inputs fail; render stays bounded without splitting Unicode", async () => {
  const [tooLong, after] = await files("geniş\n".repeat(240), "metin");
  assert.throws(() => compareDocumentPair(tooLong, after), /240 satır/);
  assert.throws(() => compareDocumentPair(after, after), /iki farklı/);
  assert.throws(() => compareDocumentPair({ ...after, id: 3, preview: { ...after.preview, name: "belge.pdf" } }, after), /TXT/);
  const [a, b] = await files("x".repeat(279) + "🧩\n" + "a\n".repeat(100), "b\n".repeat(100));
  const result = compareDocumentPair(a, b);
  assert.deepEqual([result.before, result.after, result.visible.length, result.visible[0].text.length], [101, 100, 80, 279]);
  assert.equal(result.visible[0].shortened, true);
});

test("real Turkish Vite pair view requires explicit selection and escapes source text", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, PairDiffResults } = await server.ssrLoadModule("/src/components/LocalDocumentPairDiff.tsx");
    const sources = await files("<img>", "yeni");
    const initial = renderToStaticMarkup(createElement(Panel, { sources }));
    assert.match(initial, /Önceki belge/);
    assert.match(initial, /Sonraki belge/);
    assert.match(initial, /disabled="">Satır farklarını göster/);
    assert.doesNotMatch(initial, /&lt;img&gt;/);
    const html = renderToStaticMarkup(createElement(PairDiffResults, {
      beforeName: sources[0].preview.name, afterName: sources[1].preview.name,
      result: compareDocumentPair(...sources),
    }));
    assert.match(html, /1 satır çıkarılmış, 1 satır eklenmiş/);
    assert.match(html, /Çıkarılmış · Satır 1/);
    assert.match(html, /&lt;img&gt;/);
    assert.doesNotMatch(html, /<img>/);
  } finally { await server.close(); }
});

test("visible isolated replacement highlights whole Turkish words and complete graphemes", async () => {
  const result = compareDocumentPair(...await files(
    "Aynı\nÇap: kırk mm\nAyırıcı\nRenk: 👩‍🔬 örneği\nSon",
    "Aynı\nÇap: kırk beş mm\nAyırıcı\nRenk: 👨‍🔬 örneği\nSon",
  ));
  const selected = result.visible.map(change => change.changed
    ? change.text.slice(change.changed.start, change.changed.end) : null);
  assert.deepEqual(selected, [null, "beş ", "👩‍🔬", "👨‍🔬"]);
});

test("multi-line and clipped hunk never guesses a paired substring", async () => {
  const result = compareDocumentPair(...await files(
    "Ayrı\nÖlçü eski\nÖlçü daha eski\n" + "Başlık " + "x".repeat(280) + "\nBitir",
    "Ayrı\nÖlçü yeni\nÖlçü en yeni\n" + "Başlık " + "y".repeat(280) + "\nBitir",
  ));
  assert.equal(result.visible.length, 6);
  assert.ok(result.visible.every(change => !change.changed));
  const clipped = compareDocumentPair(...await files(
    "a\n".repeat(79) + "Ölçü eski",
    "Ölçü yeni",
  ));
  assert.equal(clipped.visible.length, 80);
  assert.ok(clipped.visible.every(change => !change.changed));
});

test("Turkish inline review exposes escaped changes as accessible marks", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { PairDiffResults } = await server.ssrLoadModule("/src/components/LocalDocumentPairDiff.tsx");
    const result = compareDocumentPair(...await files("Ölçü: <kırk> mm", "Ölçü: <elli> mm"));
    const html = renderToStaticMarkup(createElement(PairDiffResults, { beforeName: "önce.md", afterName: "sonra.md", result }));
    assert.match(html, /değişen metin ayrıca vurgulanır/);
    assert.equal((html.match(/<mark /g) ?? []).length, 2);
    assert.match(html, /Değişen bölüm: <\/span>kırk/);
    assert.match(html, /&lt;<mark/);
    assert.doesNotMatch(html, /<elli>/);
  } finally { await server.close(); }
});

test("context uses nearby unchanged aligned lines with both original line numbers", async () => {
  const sources = await files("Kılavuz\nÖnceki satır\nEski ölçü\n<bağlam>\nNot\nSon",
    "Kılavuz\nÖnceki satır\nYeni satır\nYeni ölçü\n<bağlam>\nNot\nSon");
  const result = compareDocumentPair(...sources, true);
  assert.deepEqual(result.context, [{ firstVisibleIndex: 0, clipped: false,
    before: [
      { before: 1, after: 1, text: "Kılavuz", shortened: false },
      { before: 2, after: 2, text: "Önceki satır", shortened: false },
    ], after: [
      { before: 4, after: 5, text: "<bağlam>", shortened: false },
      { before: 5, after: 6, text: "Not", shortened: false },
    ],
  }]);
  assert.equal(compareDocumentPair(...sources).context, undefined);
});

test("context never crosses another change or shows following lines beyond a clipped change", async () => {
  const near = compareDocumentPair(...await files("Giriş\nKırk\nOrtak\nDört\nSon",
    "Giriş\nElli\nOrtak\nAltı\nSon"), true);
  assert.deepEqual(near.context.map(hunk => [hunk.before.map(line => line.text), hunk.after.map(line => line.text)]),
    [[["Giriş"], ["Ortak"]], [["Ortak"], ["Son"]]]);
  const masked = compareDocumentPair(...await files("Giriş\n" + "eski\n".repeat(81) + "Özel son",
    "Giriş\nYeni\nÖzel son"), true);
  assert.equal(masked.context.length, 1);
  assert.equal(masked.context[0].clipped, true);
  assert.deepEqual(masked.context[0].after, []);
  assert.equal(masked.visible.length, 80);
});

test("the actual Turkish Vite context view escapes text and reports distinct line numbering", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { PairDiffResults } = await server.ssrLoadModule("/src/components/LocalDocumentPairDiff.tsx");
    const result = compareDocumentPair(...await files("Giriş\nÖnce\n<b>\nSon", "Giriş\nSonra\nEk\n<b>\nSon"), true);
    const html = renderToStaticMarkup(createElement(PairDiffResults, { beforeName: "önce.md", afterName: "sonra.md", result }));
    assert.match(html, /Bu değişikliğin çevresindeki ortak satırlar/);
    assert.match(html, /Önceki belge: satır 3 · Sonraki belge: satır 4/);
    assert.match(html, /&lt;b&gt;/);
    assert.doesNotMatch(html, /<pre[^>]*><b>/);
  } finally { await server.close(); }
});
