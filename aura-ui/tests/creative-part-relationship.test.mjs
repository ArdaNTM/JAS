import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { BoxGeometry, Group, Mesh } from "three";
import { compareCreativePartBoxes } from "../src/components/creativePartRelationship.ts";
import { measureAssembledScene } from "../src/components/creativeSceneExtents.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";

test("assembled model boxes include authored child transforms but are independent snapshots", () => {
  const model = makeCreativeScene("lamp-v1", "Mavi masa lambası");
  const parts = ["Abajur", "Taban"];
  const snapshot = measureAssembledScene(model, parts);
  const review = compareCreativePartBoxes(snapshot.partBoxes, ...parts);
  assert.equal(review.kind, "separate");
  assert.ok(review.gaps[1] > 0);
  assert.deepEqual(compareCreativePartBoxes(snapshot.partBoxes, ...parts.toReversed()), review);
  model.rotateY(.8);
  model.children[0].position.y += 99;
  assert.deepEqual(compareCreativePartBoxes(snapshot.partBoxes, ...parts), review);
  model.traverse(part => {
    if (part.isMesh) { part.geometry.dispose(); part.material.dispose(); }
  });
});

test("distance combines two separated axes and rejects missing, ambiguous or invalid boxes", () => {
  const boxes = new Map([
    ["a", { min: [0, 0, 0], max: [1, 1, 1] }],
    ["b", { min: [4, 5, 0], max: [5, 6, 1] }],
    ["bad", { min: [0, 0, NaN], max: [1, 1, 1] }],
    ["reversed", { min: [2, 0, 0], max: [1, 1, 1] }],
    ["large", { min: [0, 0, 0], max: [1, 1, 1e7] }],
    ["near", { min: [1.0005, 0, 0], max: [2, 1, 1] }],
    ["far", { min: [1.002, 0, 0], max: [2, 1, 1] }],
  ]);
  assert.deepEqual(compareCreativePartBoxes(boxes, "a", "b"), { kind: "separate", gaps: [3, 4, 0], boxDistance: 5 });
  assert.equal(compareCreativePartBoxes(boxes, "a", "near").kind, "within-tolerance");
  assert.equal(compareCreativePartBoxes(boxes, "a", "far").kind, "separate");
  for (const id of ["bad", "reversed", "large", "a", "missing"]) {
    assert.equal(compareCreativePartBoxes(boxes, "a", id), null);
  }
  const model = new Group();
  const geometry = new BoxGeometry();
  const parts = [new Mesh(geometry), new Mesh(geometry)];
  for (const node of parts) { node.name = "a"; model.add(node); }
  assert.equal(measureAssembledScene(model, ["a"]).partBoxes.has("a"), false);
  geometry.dispose();
  for (const node of parts) node.material.dispose();
});

test("real design inspector exposes a localized source-pair selector and honest result labels", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  const priorWindow = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: Studio } = await server.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const { CreativePartRelationshipResult } = await server.ssrLoadModule("/src/components/CreativePartRelationshipReview.tsx");
    const scene = active => renderToStaticMarkup(React.createElement(Studio, { target: "Mavi lamba", active, modelId: "lamp-v1" }));
    const active = scene(true);
    assert.match(active, /Parçaların konumunu karşılaştır/);
    assert.match(active, /İkinci parça[\s\S]*?<select disabled/);
    assert.match(active, /Tolerans: 0,001 model birimi/);
    assert.doesNotMatch(scene(false), /Parçaların konumunu karşılaştır/);
    const result = renderToStaticMarkup(React.createElement(CreativePartRelationshipResult, {
      result: { kind: "overlap", gaps: [0, 0, 0], boxDistance: 0 },
    }));
    assert.match(result, /Sınır kutuları örtüşüyor/);
    assert.doesNotMatch(result, /Yüzey çarpışması/);
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    await server.close();
  }
});
