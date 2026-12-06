import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { applyBookmarkCorner, beginBookmarkVariants, bookmarkOutline, previewBookmarkCorner } from "../src/spatial/bookmarkVariant.ts";

test("only explicit current review updates B; locale bounds, A and stale edits are preserved", () => {
  const a = beginBookmarkVariants();
  for (const value of ["", "0,49", "6,01", "2e0", "-2", "2,456", "2\n3"]) assert.equal(previewBookmarkCorner(a, value), null);
  const review = previewBookmarkCorner(a, " 2,5 ");
  assert.equal(a.variant, null);
  const changed = applyBookmarkCorner(a, review);
  assert.equal(changed.original, a.original);
  assert.deepEqual(bookmarkOutline(changed.original.cornerMm), [[0,0],[30,0],[30,130],[0,130]]);
  assert.equal(previewBookmarkCorner(changed, "2.50"), null);
  const replaced = applyBookmarkCorner(changed, previewBookmarkCorner(changed, "6"));
  assert.equal(replaced.original, a.original);
  assert.equal(replaced.variant.cornerMm, 6);
  assert.equal(applyBookmarkCorner(replaced, review), replaced);
});

test("production Turkish comparison has equal scales, separate preview and local GLB actions", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, BookmarkOutlineComparison } = await vite.ssrLoadModule("/src/components/LocalBookmarkVariants.tsx");
    const html = renderToStaticMarkup(createElement(Panel));
    assert.match(html, /B değişikliğini önizle/);
    assert.match(html, /A sürümünü GLB olarak indir/);
    assert.doesNotMatch(html, /B sürümünü GLB olarak indir|Yalnız B sürümüne uygula/);
    assert.match(html, /<fieldset disabled/);
    assert.match(html, /data-bookmark-enabled="false"/);
    const a = beginBookmarkVariants(), b = applyBookmarkCorner(a, previewBookmarkCorner(a, "2,5"));
    const comparison = renderToStaticMarkup(createElement(BookmarkOutlineComparison, { rows: [
      { label: "İlk sürüm A", variant: b.original }, { label: "B önizleme", variant: b.variant },
    ] }));
    assert.equal(new Set(comparison.match(/viewBox="[^"]+"/g)).size, 1);
    assert.match(comparison, /B önizleme: 2,5 mm köşe pahı/);
    const studio = readFileSync(new URL("../src/components/LocalImageStudio.tsx", import.meta.url), "utf8");
    assert.match(studio, /<LocalBookmarkVariants blocked=\{plan.blocked\}/);
  } finally { await vite.close(); }
});
