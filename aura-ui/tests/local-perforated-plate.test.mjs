import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { makePerforatedContourPlate, reviewPerforatedContourPlate } from "../src/spatial/localContourPlate.ts";
import { inspectPlateSurface } from "../src/spatial/plateSurfaceReport.ts";

const outer = "0;0\n80;0\n80;50\n0;50";
const first = "10;10\n25;10\n25;20\n10;20";
const second = "45;20\n65;20\n65;30\n45;30";

test("explicit holes reject crossing, touching, nesting and exterior geometry", () => {
  for (const invalid of ["25;10\n35;10\n35;20\n25;20", "12;11\n14;11\n14;13\n12;13",
    "14;14\n27;14\n27;22\n14;22", "0;10\n5;10\n5;15\n0;15", "84;10\n86;10\n86;15\n84;15"]) {
    assert.equal(reviewPerforatedContourPlate(outer, first, invalid, "4").kind, "placement");
  }
  assert.equal(reviewPerforatedContourPlate(outer, first, "10;10\n25;20\n10;20\n25;10", "4").kind, "second-hole");
  assert.equal(reviewPerforatedContourPlate(outer, first, second, "0").kind, "thickness");
  const valid = reviewPerforatedContourPlate(outer, first.split("\n").reverse().join("\n"), second, "4");
  assert.equal(valid.plate.areaMm2, 3650);
  const object = makePerforatedContourPlate(valid.plate);
  try { assert.deepEqual(inspectPlateSurface(object.geometry), { triangles: 60, zeroArea: 0, incorrectNormals: 0 }); }
  finally { object.geometry.dispose(); object.material.dispose(); }
});

test("production Turkish studio presents separate surface counts and no unreviewed download", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Studio } = await vite.ssrLoadModule("/src/components/LocalImageStudio.tsx");
    const { PlateSurfaceSummary } = await vite.ssrLoadModule("/src/components/LocalPerforatedPlate.tsx");
    const html = renderToStaticMarkup(createElement(Studio, { shelfVoiceInput: null, primitiveVoiceInput: null }));
    assert.match(html, /İki delikli dekoratif plaka/);
    assert.doesNotMatch(html, /İki delikli plaka kopyasını GLB olarak indir/);
    const report = renderToStaticMarkup(createElement(PlateSurfaceSummary,
      { report: { triangles: 3, incorrectNormals: 1, zeroArea: 2 } }));
    assert.match(report, /Hatalı normalli üçgen<\/dt><dd>1<\/dd>/);
    assert.match(report, /Sıfır alanlı üçgen<\/dt><dd>2<\/dd>/);
    const source = readFileSync(new URL("../src/components/LocalPerforatedPlate.tsx", import.meta.url), "utf8");
    assert.match(source, /fillRule="evenodd"/);
    assert.match(source, /!report\.zeroArea && !report\.incorrectNormals/);
  } finally { await vite.close(); }
});
