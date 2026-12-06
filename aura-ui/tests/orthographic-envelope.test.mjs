import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createEnvelopeMockup } from "../src/spatial/envelopeMockup.ts";
import { readEnvelopeMockupProject, saveEnvelopeMockupProject } from "../src/spatial/envelopeMockupProject.ts";
import { DEMO_REFERENCE_MM, DEMO_VIEWS, estimateOrthographicEnvelope, parseMeasurement, projectEnvelope } from "../src/spatial/orthographicEnvelope.ts";

test("independently calibrated views yield consistent units and bounded projected geometry", () => {
  const result = estimateOrthographicEnvelope(DEMO_REFERENCE_MM, DEMO_VIEWS);
  assert.equal(result.kind, "envelope");
  assert.deepEqual(result.dimensions, { width: 80, height: 50, depth: 30 });
  assert.deepEqual(result.mmPerPixel, { front: .5, side: 1/3, top: .25 });
  const tolerable = estimateOrthographicEnvelope(20, { ...DEMO_VIEWS, top: { ...DEMO_VIEWS.top, horizontalPx: 324 } });
  assert.equal(tolerable.kind, "envelope");
  assert.equal(tolerable.dimensions.width, 81);
  assert.equal(tolerable.estimates.width.delta, 1);
  const corners = projectEnvelope(result.dimensions).map(polygon => polygon.split(" "));
  assert.equal(corners.length, 3);
  assert.ok(corners.every(face => new Set(face).size === 4 && face.every(point => {
    const [x, y] = point.split(",").map(Number);
    return x >= 0 && x <= 320 && y >= 0 && y <= 188;
  })));
});

test("rejects impossible input and reports mismatched axis without drawing a box", () => {
  assert.ok(Number.isNaN(parseMeasurement("1e3")));
  assert.ok(Number.isNaN(parseMeasurement("  ")));
  assert.equal(parseMeasurement(" 20,5 "), 20.5);
  assert.equal(parseMeasurement("20.5"), 20.5);
  assert.equal(estimateOrthographicEnvelope(Infinity, DEMO_VIEWS).kind, "reference");
  assert.deepEqual(estimateOrthographicEnvelope(20, { ...DEMO_VIEWS, side: { ...DEMO_VIEWS.side, scalePx: 9 } }), { kind: "view", view: "side" });
  assert.deepEqual(estimateOrthographicEnvelope(20, { ...DEMO_VIEWS, front: { ...DEMO_VIEWS.front, horizontalPx: 1 } }), { kind: "range", axis: "width" });
  const mismatched = estimateOrthographicEnvelope(20, { ...DEMO_VIEWS, top: { ...DEMO_VIEWS.top, horizontalPx: 360 } });
  assert.equal(mismatched.kind, "disagreement");
  assert.equal(mismatched.axis, "width");
  assert.deepEqual(mismatched.estimate, { first: 80, second: 90, delta: 10, tolerance: 1.7 });
  assert.equal("dimensions" in mismatched, false);
});

test("only independent same-view scales are compared and partial checks fail closed", () => {
  const clean = estimateOrthographicEnvelope(20, DEMO_VIEWS, { front: { lengthMm: 15.15, spanPx: 30 },
    side: { lengthMm: 30, spanPx: 90 } });
  assert.equal(clean.kind, "envelope");
  assert.deepEqual(clean.checkedViews, ["front", "side"]);
  assert.deepEqual(clean.mmPerPixel, { front: .5, side: 1/3, top: .25 });
  const conflicts = estimateOrthographicEnvelope(20, DEMO_VIEWS, { front: { lengthMm: 15.31, spanPx: 30 } });
  assert.equal(conflicts.kind, "check-disagreement");
  assert.equal("dimensions" in conflicts, false);
  assert.deepEqual(estimateOrthographicEnvelope(20, DEMO_VIEWS, { top: { lengthMm: 20, spanPx: NaN } }),
    { kind: "check-input", view: "top" });
});

test("production Vite panel uses Turkish labels and exposes drawing only on valid report", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  try {
    const { default: Panel, OrthographicEnvelopeResult, readReferenceChecks } = await server.ssrLoadModule("/src/components/LocalOrthographicEnvelope.tsx");
    const initial = renderToStaticMarkup(React.createElement(Panel));
    assert.match(initial, /Üç görünüşten yaklaşık kutu/);
    assert.match(initial, /Bilinen referans uzunluğu \(mm\)/);
    assert.equal(initial.match(/Aynı görünüşte ikinci bir referans çizgisiyle ölçeği denetle/g).length, 3);
    assert.doesNotMatch(initial, /İkinci çizginin karşılığı/);
    const props = { sample: false };
    const checks = readReferenceChecks({ front: { length: "15,1", span: "30" }, side: { length: "18", span: "60" } });
    assert.equal(checks.front.lengthMm, 15.1);
    const inconsistent = estimateOrthographicEnvelope(20, DEMO_VIEWS, checks);
    const rejected = renderToStaticMarkup(React.createElement(OrthographicEnvelopeResult, { ...props, outcome: inconsistent }));
    assert.match(rejected, /Yan görünüşte iki referansın ölçeği uyuşmuyor/);
    assert.match(rejected, /0,333333 ve 0,3 mm\/piksel/);
    assert.match(rejected, /Çevre kutusu oluşturulmadı/);
    assert.doesNotMatch(rejected, /<svg/);
    assert.match(initial, /Karton kutu örneğini doldur/);
    assert.match(initial, /Kaydedilmiş kutu taslağını aç/);
    assert.match(initial, /type="file" accept="image\/png/);
    assert.doesNotMatch(initial, /<svg|<video|Temsili kutuyu GLB olarak indir/);
    const outcome = estimateOrthographicEnvelope(20, DEMO_VIEWS);
    const measured = renderToStaticMarkup(React.createElement(OrthographicEnvelopeResult, { outcome, sample: true }));
    assert.match(measured, /Kaynak: temsili karton kutu ölçüleri/);
    assert.match(measured, /Görünmeyen yüzeyler/);
    assert.equal(measured.match(/<polygon/g)?.length, 3);
    const { default: Mockup, EnvelopeMockupProjectReview } = await server.ssrLoadModule("/src/components/EnvelopeMockupEditor.tsx");
    const editor = renderToStaticMarkup(React.createElement(Mockup, { measured: outcome.dimensions }));
    const local = renderToStaticMarkup(React.createElement(Mockup));
    assert.match(local, /Yerel kutu veya montaj projesini seç/);
    assert.doesNotMatch(local, /Düzenlenebilir taslağı kaydet|Hesaplanan ölçülere dön|Temsili kutuyu GLB olarak indir/);
    assert.match(editor, /Düzenlenebilir taslağı kaydet/);
    const reopened = await readEnvelopeMockupProject(saveEnvelopeMockupProject(createEnvelopeMockup({ width: 90, height: 55, depth: 30 })));
    assert.match(renderToStaticMarkup(React.createElement(EnvelopeMockupProjectReview, { complete: reopened })), /90 × 55 × 30 mm/);
    const placement = { width: 110, depth: 66.5, x: -5.25, z: 8, lift: 2.5 };
    const combined = renderToStaticMarkup(React.createElement(EnvelopeMockupProjectReview, { complete: reopened, placement }));
    assert.match(combined, /110 × 66,5 mm/);
    assert.match(combined, /-5,25 ve 8 mm; üst boşluk 2,5 mm/);
    assert.match(combined, /oturum geçmişi değiştirilir/);
    assert.match(editor, /Taslak boyutları \(mm\)/);
    assert.match(editor, /80 × 50 × 30 mm/);
    assert.match(editor, /Temsili kutuyu GLB olarak indir/);
    assert.match(editor, /nesnenin taraması veya üretim modeli değildir/);
    const invalid = renderToStaticMarkup(React.createElement(Mockup, { measured: { width: 0, height: 5, depth: 4 } }));
    assert.doesNotMatch(invalid, /Temsili kutuyu GLB olarak indir/);
    const error = renderToStaticMarkup(React.createElement(OrthographicEnvelopeResult, { outcome: { kind: "reference" }, sample: false }));
    assert.match(error, /role="status"/);
    assert.doesNotMatch(error, /<svg/);
  } finally { await server.close(); }
});

test("bounded project serializes only editable dimensions and rejects external fields and invalid bytes", async () => {
  const original = createEnvelopeMockup({ width: 10000, height: 20.125, depth: 1 });
  const saved = saveEnvelopeMockupProject(original);
  const reopened = await readEnvelopeMockupProject(new File([saved], "örnek.json"));
  assert.deepEqual(reopened, original);
  assert.ok(Object.isFrozen(reopened.dimensionsMm));
  const parsed = JSON.parse(await saved.text());
  assert.deepEqual(Object.keys(parsed), ["format", "version", "unit", "dimensions"]);
  for (const bad of [{ ...parsed, version: 2 }, { ...parsed, unit: "m" }, { ...parsed, png: "görsel" },
    { ...parsed, dimensions: { ...parsed.dimensions, width: -1 } },
    { ...parsed, dimensions: { ...parsed.dimensions, width: 20.1234 } },
    { ...parsed, dimensions: { ...parsed.dimensions, height: "20" } }]) {
    assert.equal(await readEnvelopeMockupProject(new Blob([JSON.stringify(bad)])), null);
  }
  assert.equal(await readEnvelopeMockupProject(new Blob([new Uint8Array([0xff, 0xff])])), null);
  let read = false;
  const tooBig = { size: 1025, async arrayBuffer() { read = true; return new ArrayBuffer(1025); } };
  assert.equal(await readEnvelopeMockupProject(tooBig), null);
  assert.equal(read, false);
});
