import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

test("the production drawer requests the optional studio only on its tab, with accessible Turkish loading", async () => {
  const [{ createElement, lazy }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Drawer } = await vite.ssrLoadModule("/src/components/SystemDrawer.tsx");
    let requested = 0;
    const Probe = lazy(() => { requested++; return new Promise(() => {}); });
    const sections = { image: createElement(Probe), documents: createElement("p", null, "Yerel belge görünümü") };
    const render = (open, startSection) => renderToStaticMarkup(createElement(Drawer, { open, startSection, sections, onClose() {} }));
    assert.equal(render(false, "image"), "");
    assert.match(render(true, "system"), /Sistem Çekirdeği/);
    assert.match(render(true, "documents"), /Yerel belge görünümü/);
    assert.equal(requested, 0);
    const loading = render(true, "image");
    assert.equal(requested, 1);
    assert.match(loading, /<p role="status">Görüntü stüdyosu hazırlanıyor…<\/p>/);
    assert.match(loading, /aria-label="Kapat"/);
    const { default: RealStudio } = await vite.ssrLoadModule("/src/components/LocalImageStudio.tsx");
    const html = renderToStaticMarkup(createElement(RealStudio, { shelfVoiceInput: null, primitiveVoiceInput: null }));
    assert.match(html, /Metinle geometrik kompozisyon/);
    assert.doesNotMatch(html, /<video/);
  } finally { await vite.close(); }
});

test("studio is an actual dynamic module and remains mounted after first visit until the drawer closes", () => {
  const source = file => readFileSync(new URL(file, import.meta.url), "utf8");
  const app = source("../src/App.tsx");
  assert.match(app, /lazy\(\(\) => import\("\.\/components\/LocalImageStudio"\)\)/);
  assert.doesNotMatch(app, /import (?:LocalDeskShelf|OfflinePhotoStudio|LocalPrimitivePlan) from/);
  assert.match(app, /const closeDrawer = useCallback\(\(\) => \{\s*setShelfVoiceInput\(null\); setPrimitiveVoiceInput\(null\); setPrimitiveVoicePart\(null\); setDrawer\(false\);/);
  const drawer = source("../src/components/SystemDrawer.tsx");
  assert.match(drawer, /if \(!open\) setImageVisited\(false\);[\s\S]*?section === "image"\) setImageVisited\(true\)/);
  assert.match(drawer, /section === id \|\| imageVisited\) && <DrawerImageVisibility.Provider value=\{section === "image"\}>\s*<DeferredImageStudioBoundary>/);
});
