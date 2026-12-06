import test from "node:test";
import assert from "node:assert/strict";
import { applyShelfRemoval, makeBoxedBookshelf, previewShelfRemoval, startBoxedBookshelf } from "../src/spatial/boxedBookshelf.ts";
import { stepGeometryRevision } from "../src/spatial/geometryRevisionHistory.ts";

test("selected shelf review does not change assembly and cannot apply to a different revision or frame", () => {
  const base = startBoxedBookshelf();
  const proposed = previewShelfRemoval(base, "orta-raf");
  assert.equal(base.current.length, 6);
  assert.equal(proposed.without.length, 5);
  assert.equal(previewShelfRemoval(base, "sol-yan"), null);
  const other = applyShelfRemoval(base, previewShelfRemoval(base, "alt-raf"));
  assert.strictEqual(applyShelfRemoval(other, proposed), other);
  const changed = applyShelfRemoval(base, proposed);
  assert.equal(previewShelfRemoval(changed, "orta-raf"), null);
  assert.equal(makeBoxedBookshelf(changed.current).children[4].userData.bookshelfPartId, "ust-raf");
  const undone = stepGeometryRevision(changed, "undo");
  assert.strictEqual(undone.current[4], base.current[4]);
  assert.strictEqual(applyShelfRemoval(undone, proposed), undone);
  assert.strictEqual(stepGeometryRevision(undone, "redo").current, changed.current);
});

test("production panel and selective shelf illustration use Turkish and preserve the remaining labels", async () => {
  const { createServer } = await import("vite");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: "custom" });
  try {
    const { default: Panel, BoxedShelfFront } = await server.ssrLoadModule("/src/components/LocalBoxedBookshelf.tsx");
    const html = renderToStaticMarkup(createElement(Panel));
    for (const label of ["Kutulu kitap rafı parçalarını düzenle", "Orta raf", "Çıkarmayı önizle", "Raf çıkarmayı geri al"]) {
      assert.ok(html.includes(label));
    }
    const parts = previewShelfRemoval(startBoxedBookshelf(), "orta-raf").without;
    const reduced = renderToStaticMarkup(createElement(BoxedShelfFront, { parts, selected: "" }));
    assert.equal(reduced.match(/<rect /g).length, 5);
    assert.ok(renderToStaticMarkup(createElement(Panel, { blocked: true })).includes("<fieldset disabled"));
  } finally { await server.close(); }
});

test("GLB retains only bounded authored shelf IDs at their actual assembly level", async () => {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { exportCreativeGlb } = await import("../src/components/creativeGlb.ts");
  const previous = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then(value => { this.result = value; this.onloadend(); });
    }
  };
  try {
    const source = makeBoxedBookshelf(startBoxedBookshelf().current);
    source.children[0].userData.untrustedText = "drop";
    source.children[1].userData.bookshelfPartId = "orta-raf";
    const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(source), "");
    assert.equal(scene.getObjectByName("Sol_yanlık").userData.bookshelfPartId, "sol-yan");
    assert.equal(scene.getObjectByName("Sol_yanlık").userData.untrustedText, undefined);
    assert.equal(scene.getObjectByName("Sağ_yanlık").userData.bookshelfPartId, undefined);
  } finally { globalThis.FileReader = previous; }
});
