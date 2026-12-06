import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { emptyPlanHistory, reviewPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { inspectPrimitivePair } from "../src/spatial/primitivePairInspection.ts";

const parts = reviewPrimitivePlan(emptyPlanHistory(), [
  "mavi kutu 20 × 12 × 10 mm; merkez 0 × 0 × 0 mm",
  "sarı silindir 10 × 12 mm; merkez 22 × 12 × 0 mm",
  "mavi kutu 10 × 8 × 10 mm; merkez 22 × 22 × 18 mm",
].join("\n")).next;
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + " versus " + b);

test("actual millimetre mesh boxes distinguish gaps, near touch and projection overlap", () => {
  const compared = inspectPrimitivePair(parts, "parca-1", "parca-2");
  assert.equal(compared.relation.kind, "separate");
  assert.deepEqual(compared.axes.map(({ kind }) => kind), ["gap", "near", "overlap"]);
  near(compared.axes[0].mm, 7);
  near(compared.axes[2].mm, 10);
  near(compared.relation.boxDistance, 7);
  assert.deepEqual(inspectPrimitivePair(parts, "parca-2", "parca-1"), compared);
  assert.equal(inspectPrimitivePair(parts, "parca-1", "parca-1"), null);
  assert.equal(inspectPrimitivePair(parts, "parca-1", "parca-4"), null);
  const diagonal = inspectPrimitivePair(parts, "parca-1", "parca-3");
  assert.deepEqual(diagonal.axes.map(({ kind }) => kind), ["gap", "gap", "gap"]);
  near(diagonal.relation.boxDistance, Math.hypot(7, 12, 8));
});

test("geometric inspector starts with two explicit choices and labels model-only result in Turkish", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, PrimitivePairReport } = await server.ssrLoadModule("/src/components/PrimitivePairInspection.tsx");
    const html = renderToStaticMarkup(createElement(Panel, { history: { current: parts, past: [] } }));
    assert.match(html, /fiziksel uyumu doğrulamaz/);
    assert.match(html, /Birinci parça/);
    assert.match(html, /İkinci parça/);
    assert.match(html, /disabled="">Sınır kutularını karşılaştır/);
    assert.doesNotMatch(html, /Parçaların sınır kutusu sonucu/);
    const output = renderToStaticMarkup(createElement(PrimitivePairReport, {
      value: inspectPrimitivePair(parts, "parca-1", "parca-2"),
    }));
    assert.match(output, /7 mm izdüşüm açıklığı/);
    assert.match(output, /tolerans içinde bitişik/);
    assert.match(output, /10 mm izdüşüm örtüşmesi/);
  } finally { await server.close(); }
});
