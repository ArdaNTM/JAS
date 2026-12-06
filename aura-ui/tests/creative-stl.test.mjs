import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { measureAssembledScene } from "../src/components/creativeSceneExtents.ts";
import { exportCreativeStl } from "../src/components/creativeStl.ts";

test("edited lamp binary STL round-trips assembled extents in unchanged model units", async () => {
  const lamp = makeCreativeScene("lamp-v1", "Masa lambası · mavi · ölçek %120 · abajur 1,40 model birimi");
  const { whole } = measureAssembledScene(lamp, []);
  assert.ok(Math.abs(whole.width - 1.68) < 1e-6);
  const data = await exportCreativeStl(lamp);
  const triangles = new DataView(data).getUint32(80, true);
  assert.equal(data.byteLength, 84 + triangles * 50);
  const reopened = new STLLoader().parse(data);
  assert.equal(reopened.getAttribute("position").count, triangles * 3);
  assert.equal(reopened.getAttribute("color"), undefined);
  reopened.computeBoundingBox();
  const { max, min } = reopened.boundingBox;
  assert.ok(Math.abs((max.x - min.x) - whole.width) < 1e-6);
  assert.ok(Math.abs((max.y - min.y) - whole.height) < 1e-6);
  assert.ok(Math.abs((max.z - min.z) - whole.depth) < 1e-6);
  reopened.dispose();
});
test("empty or non-finite meshes are rejected and generated resources disposed", async () => {
  await assert.rejects(exportCreativeStl(new Group()), /outside/);
  const geometry = new BoxGeometry(), material = new MeshStandardMaterial();
  let disposed = 0;
  for (const item of [geometry, material]) item.addEventListener("dispose", () => disposed++);
  const mesh = new Mesh(geometry, material);
  mesh.position.x = Infinity;
  await assert.rejects(exportCreativeStl(mesh), /Invalid STL coordinate/);
  assert.equal(disposed, 2);
});
test("scene offers STL only for the assembled benign lamp and states format limits", async () => {
  const source = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(source, /creative === "lamp-v1" && !lampIsSeparated && <>[\s\S]*?downloadDesign\("stl"\)/);
  assert.match(source, /format === "stl" && \(creative !== "lamp-v1" \|\| lampIsSeparated\)/);
  assert.match(source, /Renk ve fiziksel birim içermez; baskıya hazır olduğu doğrulanmadı/);
  const [{ createServer }, { createElement }, { renderToStaticMarkup }] = await Promise.all([
    import("vite"), import("react"), import("react-dom/server"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const priorWindow = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: Model } = await vite.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const render = (modelId, target) => renderToStaticMarkup(createElement(Model, { active: true, modelId, target }));
    const lamp = "Masa lambası · mavi · ölçek %120";
    assert.match(render("lamp-v1", lamp), /STL olarak indir/);
    const separated = render("lamp-v1", lamp + " · parçalar ayrı");
    assert.doesNotMatch(separated, /STL olarak indir|Önizlenen GLB kopyasını indir/);
    assert.match(separated, /STL için parçaları başlangıç konumlarına getir/);
    assert.match(separated, /GLB kopyasını önizle/);
    assert.doesNotMatch(render("house-v1", "Mavi ev"), /STL olarak indir/);
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    await vite.close();
  }
});
