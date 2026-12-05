import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BoxGeometry, Group, Mesh } from "three";
import { measureAssembledScene } from "../src/components/creativeSceneExtents.ts";
import { creativeParts, makeCreativeScene } from "../src/components/creativeScenes.ts";

test("actual vertex extents reflect transforms and parent scale, not translation", () => {
  const root = new Group();
  const part = new Group();
  part.name = "Panel";
  const mesh = new Mesh(new BoxGeometry(2, 4, 6));
  mesh.rotation.y = Math.PI / 2;
  mesh.position.x = 8;
  part.add(mesh);
  root.add(part);
  root.scale.setScalar(.5);
  const { whole, parts } = measureAssembledScene(root, ["Panel", "Missing"]);
  assert.ok(Math.abs(whole.width - 3) < 1e-10);
  assert.equal(whole.height, 2);
  assert.ok(Math.abs(whole.depth - 1) < 1e-10);
  assert.deepEqual(parts.get("Panel"), whole);
  assert.equal(parts.has("Missing"), false);
  assert.equal(measureAssembledScene(new Group(), []).whole, null);
});
test("all built-in creative models have bounded part extents; small house scales all axes", () => {
  for (const id of Object.keys(creativeParts)) {
    const ids = creativeParts[id].map(part => part.id);
    const { whole, parts } = measureAssembledScene(makeCreativeScene(id, ""), ids);
    assert.deepEqual([...parts.keys()], ids);
    for (const part of parts.values()) {
      for (const axis of ["width", "height", "depth"]) {
        assert.ok(part[axis] > 0 && part[axis] <= whole[axis] + 1e-10);
      }
    }
  }
  const regular = measureAssembledScene(makeCreativeScene("house-v1", "modern ev"), []).whole;
  const small = measureAssembledScene(makeCreativeScene("house-v1", "küçük modern ev"), []).whole;
  for (const axis of ["width", "height", "depth"]) assert.ok(Math.abs(small[axis] / regular[axis] - .83) < 1e-10);
});
test("the mounted scene measures before viewport transforms and labels uncalibrated units", () => {
  const panel = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(panel, /measureAssembledScene\(model,[\s\S]*?model\.rotation\.set/);
  assert.match(panel, /Genişlik × yükseklik × derinlik, model birimi/);
  assert.match(panel, /Üretim ölçüsü değildir/);
});
