import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { applyPrimitivePlan, emptyPlanHistory, reviewPrimitiveBaseRow, reviewPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";

const text = ["Sarı kutu 12 × 12 × 14 mm; merkez -25 × 30 × 0 mm",
  "Mavi kutu 72 × 6 × 30 mm; merkez 5 × 3 × 8 mm", "Yeşil silindir 10 × 12 mm; merkez 0 × 25 × 0 mm",
  "Kırmızı kutu 16 × 12 × 14 mm; merkez 25 × 20 × 0 mm"].join("\n");
function history(brief = text) {
  const empty = emptyPlanHistory();
  return applyPrimitivePlan(empty, reviewPrimitivePlan(empty, brief));
}

test("base must be a selected box; depth, separation and model grid are respected", () => {
  const current = history();
  assert.equal(reviewPrimitiveBaseRow(current, "parca-3", "3").kind, "selection");
  assert.equal(reviewPrimitiveBaseRow(current, "parca-2", "-0,01").kind, "gap");
  assert.equal(reviewPrimitiveBaseRow(current, "parca-2", "18").kind, "fit");
  assert.equal(reviewPrimitiveBaseRow(history(text.replace("12 × 12 × 14", "12 × 12 × 31")), "parca-2", "3").kind, "fit");
  assert.equal(reviewPrimitiveBaseRow(history(text.replace("12 × 12 × 14", "12 × 12,01 × 14")), "parca-2", "3").kind, "precision");
  const ready = reviewPrimitiveBaseRow(current, "parca-2", "2,25");
  assert.equal(ready.kind, "ready");
  assert.deepEqual(ready.plan.next.map(p => p.center), [[-10.25,12,8],[5,3,8],[3,12,8],[18.25,12,8]]);
  const applied = applyPrimitivePlan(current, ready.plan);
  assert.equal(reviewPrimitiveBaseRow(applied, "parca-2", "2,25").kind, "no-change");
});

test("production four-part editor prepares a Turkish review without applying it", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, PrimitiveBaseRowDetails } = await server.ssrLoadModule("/src/components/LocalPrimitivePlan.tsx");
    const { DrawerImageVisibility } = await server.ssrLoadModule("/src/components/drawerImageVisibility.ts");
    const current = history();
    const tree = createElement(DrawerImageVisibility.Provider, { value: true }, createElement(Panel, { appliedHistory: current }));
    const html = renderToStaticMarkup(tree);
    assert.match(html, /Üç parçayı tabanın üstüne hizala/);
    assert.match(html, /Taban olarak kalacak kutu/);
    assert.doesNotMatch(html, /Hizalamayı uygula|value="parca-3"[^<]*>Parça 3: yeşil kutu/);
    const details = reviewPrimitiveBaseRow(current, "parca-2", "2,25");
    const preview = renderToStaticMarkup(createElement(PrimitiveBaseRowDetails, { details }));
    assert.match(preview, /Parça 2 taban olarak kalır/);
    assert.equal(preview.match(/tabanın üst yüzeyine oturur/g).length, 3);
    assert.match(preview, /boşluk: 2,25 mm/);
    assert.deepEqual(current.current[0].center, [-25,30,0]);
  } finally { await server.close(); }
});
