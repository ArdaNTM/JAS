import test from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh } from "three";
import { reviewCreativePartMesh, MESH_REVIEW_TRIANGLE_LIMIT } from "../src/components/creativeMeshReview.ts";

const fixture = (...geometries) => {
  const parent = new Group(), part = new Group();
  part.name = "Seçili parça";
  parent.add(part);
  for (const geometry of geometries) part.add(new Mesh(geometry));
  return parent;
};
const geo = (positions, index) => {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  if (index) geometry.setIndex(index);
  return geometry;
};
const scan = parent => reviewCreativePartMesh(parent, "Seçili parça");

test("indexed box seams are measured in each mesh, independent of placement", () => {
  const twoBoxes = fixture(new BoxGeometry(), new BoxGeometry());
  const initial = scan(twoBoxes);
  assert.deepEqual(initial, {
    status: "measured", meshes: 2, triangles: 24, invalid: 0, collapsed: 0, open: 0, overShared: 0, sameWinding: 0,
  });
  const first = twoBoxes.children[0].children[0];
  const positions = first.geometry.getAttribute("position").array.slice();
  first.position.set(1e8, -50, 0);
  first.scale.set(10, 0.1, 2);
  assert.deepEqual(scan(twoBoxes), initial);
  assert.deepEqual(first.geometry.getAttribute("position").array, positions);
  assert.deepEqual(reviewCreativePartMesh(twoBoxes, "Yanlış parça"), { status: "missing" });
});

test("inconsistent winding, >2 neighbors, and invalid or collapsed triangles are distinguishable", () => {
  const coordinates = [0,0,0, 1,0,0, 0,1,0, 0,-1,0, 0,0,1, 2,0,0];
  const opposite = scan(fixture(geo(coordinates, [0,1,2, 1,0,3])));
  assert.equal(opposite.open, 4);
  assert.equal(opposite.sameWinding, 0);
  const same = scan(fixture(geo(coordinates, [0,1,2, 0,1,3])));
  assert.equal(same.sameWinding, 1);
  const branched = scan(fixture(geo(coordinates, [0,1,2, 1,0,3, 0,1,4, 0,1,5, 0,1,12])));
  assert.equal(branched.open, 6);
  assert.equal(branched.overShared, 1);
  assert.equal(branched.invalid, 1);
  assert.equal(branched.collapsed, 1);
});

test("over-limit scans produce no partial evidence", () => {
  const bigGeometry = geo(new Float32Array((MESH_REVIEW_TRIANGLE_LIMIT + 1) * 9));
  assert.deepEqual(scan(fixture(new BoxGeometry(), bigGeometry)), { status: "limited" });
  assert.deepEqual(scan(fixture()), { status: "missing" });
});

test("real Turkish scene shows opt-in review only for active creative models", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const { fileURLToPath } = await import("node:url");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  const priorWindow = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: Scene } = await server.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const { CreativeMeshReviewResult } = await server.ssrLoadModule("/src/components/CreativeMeshReviewResult.tsx");
    const render = (modelId, active) => renderToStaticMarkup(React.createElement(Scene, { target: "Mavi lamba", modelId, active }));
    const preview = render("lamp-v1", true);
    assert.match(preview, /Parçanın yüzey ağını incele/);
    assert.match(preview, /Sahne hazır olduğunda/);
    assert.doesNotMatch(preview, /Açık kenar|<video/);
    assert.doesNotMatch(render("lamp-v1", false), /Parçanın yüzey ağını incele/);
    assert.doesNotMatch(render("motor-v1", true), /Parçanın yüzey ağını incele/);
    const { readToyRobotProject, serializeToyRobotProject } = await import("../src/components/toyRobotProject.ts");
    const { changeToyRobot, parseToyRobotDesign } = await import("../src/components/toyRobotDesign.ts");
    const { parseToyArmOperation } = await import("../src/components/toyArmOperation.ts");
    const edited = changeToyRobot(changeToyRobot(null, parseToyRobotDesign("Mavi oyuncak robot tasarla")),
      parseToyArmOperation("Sağ kolu otuz derece kaldır"));
    const opened = await readToyRobotProject(new File([serializeToyRobotProject(edited)], "robot.json"));
    assert.equal(opened.kind, "ready");
    const readyRobot = renderToStaticMarkup(React.createElement(Scene, { target: "Eski başlık",
      modelId: "toy-robot-v1", active: true,
      toySceneState: { modelId: "toy-robot-v1", design: opened.history.current } }));
    assert.match(readyRobot, /Oyuncak robot · mavi · ölçek %100 · sol kol 0° · sağ kol 30°/);
    assert.match(readyRobot, /Parçanın yüzey ağını incele/);
    assert.match(readyRobot, /GLB kopyasını önizle/);
    assert.doesNotMatch(readyRobot, /Önizlenen GLB kopyasını indir/);
    assert.doesNotMatch(readyRobot, /Eski başlık|<video/);

    const report = renderToStaticMarkup(React.createElement(CreativeMeshReviewResult, { review: scan(fixture(new BoxGeometry())) }));
    assert.match(report, /Açık kenar<\/dt><dd>0<\/dd>/);
    assert.match(report, /üretime uygunluğu doğrulamaz/);
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    await server.close();
  }
});
