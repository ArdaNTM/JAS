import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { COLOR_CONTRAST_SOURCE, inspectColorContrast } from "../src/image/localColorContrast.ts";

test("source-backed opaque sRGB contrast catches the fixture gap and suggests a measured alternative", () => {
  const original = inspectColorContrast("#777777", "#FFFFFF");
  assert.match(COLOR_CONTRAST_SOURCE, /^https:\/\/www\.w3\.org\/TR\/2023\/REC-WCAG22/);
  assert.ok(Math.abs(original.ratio - 4.478089453577214) < 1e-10);
  assert.equal(original.passes, false);
  assert.deepEqual(original.suggestion, { color: "#000000", ratio: 21 });
  assert.equal(inspectColorContrast("#767676", "#ffffff").passes, true);
  assert.deepEqual(inspectColorContrast("#000000", "#FFFFFF"), { ratio: 21, passes: true, suggestion: null });
});

test("color order does not change ratio, dark background suggests white, unsupported input is rejected", () => {
  assert.equal(inspectColorContrast("#0A0B0C", "#050403").ratio, inspectColorContrast("#050403", "#0A0B0C").ratio);
  assert.deepEqual(inspectColorContrast("#000000", "#000000"), { ratio: 1, passes: false, suggestion: { color: "#ffffff", ratio: 21 } });
  for (const invalid of ["#fff", "#00000080", "transparent", "url(/x)", "#000000\n"]) {
    assert.equal(inspectColorContrast(invalid, "#ffffff"), null);
  }
});

test("real local image studio renders opt-in Turkish contrast and both measured outcomes", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  try {
    const { default: Studio } = await server.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const { ColorContrastResult } = await server.ssrLoadModule("/src/components/LocalColorContrast.tsx");
    const initial = renderToStaticMarkup(React.createElement(Studio));
    assert.match(initial, /Kontrastı ölç/);
    assert.doesNotMatch(initial, /Ölçülen oran|<canvas/);
    const result = (foreground, background) =>
      renderToStaticMarkup(React.createElement(ColorContrastResult, { foreground, background }));
    assert.match(result("#777777", "#ffffff"), /4,47:1[\s\S]*eşiğinin altında[\s\S]*siyah yazı, 21,00:1/);
    assert.match(result("#ffffff", "#000000"), /eşiğini karşılıyor/);
    assert.doesNotMatch(result("#ffffff", "#000000"), /Yerel öneri/);
    assert.match(result("invalid", "#ffffff"), /altı haneli renk kodu/);
  } finally { await server.close(); }
});
