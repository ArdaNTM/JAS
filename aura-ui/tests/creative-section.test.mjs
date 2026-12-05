import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BoxGeometry, Group, Mesh } from "three";
import { horizontalCreativeSection } from "../src/components/creativeSection.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { measureAssembledScene } from "../src/components/creativeSceneExtents.ts";

test("cross-section uses assembled child transforms on indexed geometry", () => {
  const model = new Group();
  const mesh = new Mesh(new BoxGeometry(2, 4, 6));
  mesh.position.set(1, 3, 5);
  model.add(mesh);
  const section = horizontalCreativeSection(model, 50);
  assert.equal(section.height, 3);
  assert.equal(section.segments.length, 8);
  assert.equal(Math.min(...section.segments.flatMap(([x,, x2]) => [x, x2])), 0);
  assert.equal(Math.max(...section.segments.flatMap(([, z,, z2]) => [z, z2])), 8);
  assert.equal(horizontalCreativeSection(model, 51), null);
  assert.equal(horizontalCreativeSection(new Group(), 50), null);
});

test("real lamp section changes with its level without altering assembled dimensions", () => {
  const model = makeCreativeScene("lamp-v1", "Masa lambası · mavi · ölçek %100");
  const before = measureAssembledScene(model, []).whole;
  const low = horizontalCreativeSection(model, 20);
  const high = horizontalCreativeSection(model, 80);
  assert.ok(low.segments.length && high.segments.length);
  assert.notDeepEqual(low.segments, high.segments);
  assert.deepEqual(measureAssembledScene(model, []).whole, before);
});

test("isolated section UI is scoped to the two decorative designs and resets with scene", () => {
  const component = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(component, /creative === "lamp-v1" \|\| creative === "toy-robot-v1"\) && <CreativeSectionPreview key=\{sceneKey\}/);
});
