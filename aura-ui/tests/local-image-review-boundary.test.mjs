import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const read = file => readFileSync(new URL(file, import.meta.url), "utf8");

test("actual drawer mounts only the active image capture/OCR review, while keeping offline editor separate", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile:false, server:{middlewareMode:true,ws:false},
    appType:"custom", esbuild:{jsx:"automatic"},
  });
  try {
    const { default: Drawer } = await server.ssrLoadModule("/src/components/SystemDrawer.tsx");
    const { default: WindowReview } = await server.ssrLoadModule("/src/components/LocalWindowPreview.tsx");
    const { default: PngReview } = await server.ssrLoadModule("/src/components/LocalImageRegionOcr.tsx");
    const render = (open, startSection) => renderToStaticMarkup(React.createElement(Drawer, {
      open, startSection, onClose: () => assert.fail(),
      imageReview: React.createElement(React.Fragment, null, React.createElement(WindowReview), React.createElement(PngReview)),
      sections: { image: React.createElement("p", null, "Çevrimdışı fotoğraf taslağı") },
    }));
    const active = render(true,"image");
    assert.match(active, /Geçici görüntü incelemesi/);
    assert.match(active, /Bu bölümden çıktığında pencere görüntüsü/);
    assert.doesNotMatch(render(true,"documents"), /Geçici görüntü incelemesi/);
    assert.match(render(true,"documents"), /Çevrimdışı fotoğraf taslağı/);
    assert.equal(render(false,"image"),"");
  } finally { await server.close(); }
});

test("image review unmount reuses existing abort and bitmap disposal, without clearing offline edits", () => {
  const app = read("../src/App.tsx");
  assert.match(app, /imageReview=\{<><LocalWindowPreview \/><LocalImageRegionOcr \/><\/>\}/);
  assert.match(app, /image: <><LocalGlbPreview \/><OfflinePhotoStudio \/><\/>/);
  const localWindow = read("../src/components/LocalWindowPreview.tsx");
  const localPng = read("../src/components/LocalImageRegionOcr.tsx");
  assert.match(localWindow, /removeEventListener\("visibilitychange", hide\);\s*active.current\?\.abort\(\);[\s\S]*?reading.current\?\.abort\(\)/);
  assert.match(localPng, /removeEventListener\("visibilitychange", hide\);\s*release\(\);/);
  assert.match(localPng, /function release\(\) \{\s*active.current\?\.abort\(\);[\s\S]*?bitmap.current\?\.close\(\)/);
});
