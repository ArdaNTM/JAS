import test from "node:test";
import assert from "node:assert/strict";
import { createEnvelopeMockup } from "../src/spatial/envelopeMockup.ts";
import { inspectEnvelopePedestal, parsePedestalNumber } from "../src/spatial/envelopePedestal.ts";

const draft = createEnvelopeMockup({ width: 80, height: 50, depth: 30 });
const origin = { width: 100, depth: 50, x: 0, z: 0, lift: 0 };
test("bounded placement accepts Turkish decimals and leaves the reference draft unchanged", () => {
  assert.equal(parsePedestalNumber(" -1,125 "), -1.125);
  for (const bad of ["", "1e2", "1,0022", "2 cm", "NaN", "1.5.0"]) assert.ok(Number.isNaN(parsePedestalNumber(bad)));
  assert.equal(inspectEnvelopePedestal(draft, { ...origin, x: 10001 }), null);
  const displaced = inspectEnvelopePedestal(draft, { ...origin, z: -11.125, lift: -80 });
  assert.equal(displaced.contact, "below");
  assert.equal(displaced.overhang.front, 1.125);
  assert.equal(inspectEnvelopePedestal(draft, origin).contact, "level");
  assert.deepEqual(draft.dimensionsMm, { width: 80, height: 50, depth: 30 });
});

test("production panel and result render usable Turkish labels for both mesh footprints", async () => {
  const { createServer } = await import("vite");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ configFile: false, server: { middlewareMode: true, ws: false },
    appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Editor } = await server.ssrLoadModule("/src/components/EnvelopeMockupEditor.tsx");
    const { EnvelopePedestalResult } = await server.ssrLoadModule("/src/components/EnvelopePedestalCheck.tsx");
    const markup = renderToStaticMarkup(createElement(Editor, { measured: draft.dimensionsMm }));
    assert.match(markup, /Temsili kaideye yerleşimi incele/);
    assert.match(markup, /Yerleşimi kontrol et/);
    assert.match(markup, /Kaydedilmiş yerleşimi aç/);
    assert.doesNotMatch(markup, /Dosyadaki yerleşimi uygula|İncelenen kutu ve kaide projesini JSON olarak indir/);
    assert.doesNotMatch(markup, /Kaide yerleşimi sonucu|İncelenen kutu ve kaideyi GLB olarak indir/);
    const result = inspectEnvelopePedestal(draft, { ...origin, x: 15, lift: 2 });
    const html = renderToStaticMarkup(createElement(EnvelopePedestalResult, { result }));
    assert.match(html, /Üst yüzeyle arasında boşluk var/);
    assert.match(html, /sağ 5/);
    assert.equal((html.match(/<rect /g) ?? []).length, 2);
  } finally { await server.close(); }
});

test("reviewed JSON is exact, bounded, and requires the original box dimensions", async () => {
  const { readPedestalRevision, savePedestalRevision } = await import("../src/spatial/envelopePedestalProject.ts");
  const { newPedestalHistory, reviewPedestalPlacement } = await import("../src/spatial/envelopePedestalHistory.ts");
  const read = b => readPedestalRevision(b, draft);
  assert.equal(savePedestalRevision(draft, newPedestalHistory()), null);
  const review = reviewPedestalPlacement(draft, newPedestalHistory(), { ...origin, lift: 2.25 });
  const blob = savePedestalRevision(draft, review);
  const saved = JSON.parse(await blob.text());
  assert.deepEqual(Object.keys(saved), ["format", "version", "unit", "box", "placement"]);
  assert.equal((await read(blob)).history.current.report.clearance, 2.25);
  for (const bad of [{ ...saved, version: 2 }, { ...saved, image: "data" },
    { ...saved, placement: { ...saved.placement, x: 10001 } }, { ...saved, placement: { ...saved.placement, lift: .1234 } }]) {
    assert.equal((await read(new Blob([JSON.stringify(bad)]))).kind, "invalid");
  }
  assert.equal((await read(new Blob([new Uint8Array([0xc3, 0x28])]))).kind, "invalid");
  assert.equal((await read(new Blob(["x".repeat(1025)]))).kind, "invalid");
});
