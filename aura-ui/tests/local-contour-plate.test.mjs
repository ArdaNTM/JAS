import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { reviewContourPlate } from "../src/spatial/localContourPlate.ts";

const vertices = ["0; 0", "40; 0", "40; 30", "20; 12", "0; 30"];
test("contour refuses crossing, touching, repeated corners, straight runs and out-of-scope coordinates", () => {
  for (const raw of ["0;0\n40;30\n0;30\n40;0", "0;0\n40;0\n40;30\n20;0\n0;30",
    "0;0\n10;0\n10;10\n0;0", "0;0\n5;0\n10;0\n10;10", "0;0\n0.1;0\n0;0.1"]) {
    assert.equal(reviewContourPlate(raw, "4").kind, "outline");
  }
  for (const raw of ["0;0\n251;0\n0;4", "0;0\n20;0\n0,123;4", "0;0\n20;0\n0;4\t"]) {
    assert.equal(reviewContourPlate(raw, "4").kind, "format");
  }
  for (const depth of ["0.9", "40,01", "4e0", "4 mm"]) {
    assert.equal(reviewContourPlate(vertices.join("\n"), depth).kind, "thickness");
  }
  for (const rows of [vertices, vertices.slice().reverse()]) {
    const result = reviewContourPlate(rows.join("\n"), "4,50");
    assert.equal(result.kind, "ready");
    assert.equal(result.plate.areaMm2, 840);
    assert.equal(result.plate.thickness, 450);
  }
});

test("production local studio renders the Turkish contour tools without suggesting an unreviewed download", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Studio } = await vite.ssrLoadModule("/src/components/LocalImageStudio.tsx");
    const html = renderToStaticMarkup(createElement(Studio, { shelfVoiceInput: null, primitiveVoiceInput: null }));
    assert.match(html, /Çizgilerden dekoratif plaka/);
    assert.match(html, /disabled=""[^>]*>Konturu önizle/);
    assert.doesNotMatch(html, /Plaka kopyasını GLB olarak indir/);
  } finally { await vite.close(); }
});
