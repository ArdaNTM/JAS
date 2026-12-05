import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { inspectBorderContrast, NON_TEXT_SOURCE } from "../src/image/localColorContrast.ts";

test("both real adjacent ratios must reach threshold without round-up; true neutral alternatives are checked", () => {
  assert.match(NON_TEXT_SOURCE, /REC-WCAG22-20231005\/#non-text-contrast$/);
  let r = inspectBorderContrast("#959595", "#000000", "#FFFFFF");
  assert.ok(r.ratios[0] > 3 && r.ratios[1] > 2.99 && r.ratios[1] < 3);
  assert.equal(r.passes, false);
  assert.deepEqual(inspectBorderContrast(r.suggestion.color, "#000000", "#FFFFFF").ratios, r.suggestion.ratios);
  assert.ok(r.suggestion.ratios.every(value => value >= 3));
  assert.equal(inspectBorderContrast("#949494", "#000000", "#FFFFFF").passes, true);
  r = inspectBorderContrast("#949494", "#555555", "#AAAAAA");
  assert.equal(r.suggestion, null);
  assert.equal(r.passes, false);
  assert.equal(inspectBorderContrast("#0000", "#555555", "#ffffff"), null);
});

test("production image studio and result show the reviewed contrasting edge in Turkish only on request", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Studio } = await server.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const { BorderContrastResult } = await server.ssrLoadModule("/src/components/LocalBorderContrast.tsx");
    const initial = renderToStaticMarkup(createElement(Studio));
    assert.match(initial, /Kenar kontrastını ölç/);
    assert.doesNotMatch(initial, /İç zemine karşı|Tek çizgi için gri önerisi/);
    const render = (border, inside, outside) => renderToStaticMarkup(createElement(BorderContrastResult, { border, inside, outside }));
    const failed = render("#959595", "#000000", "#ffffff");
    assert.match(failed, /dış zemine karşı 2,99:1[\s\S]*eşiğinin altında[\s\S]*gri önerisi/);
    assert.match(failed, /border:4px solid #959595/);
    assert.match(failed, /border:4px solid #[a-f\d]{6}/);
    assert.match(render("#949494", "#000000", "#ffffff"), /İki zemin de 3,00:1 eşiğini karşılıyor/);
    assert.match(render("#949494", "#555555", "#aaaaaa"), /tek bir gri bulunamadı/);
  } finally { await server.close(); }
});
