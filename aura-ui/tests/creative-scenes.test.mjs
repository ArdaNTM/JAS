import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyCreativeScene, creativeStyle, makeCreativeScene, creativeParts } from "../src/components/creativeScenes.ts";

test("local catalog classifies bounded Turkish and English design requests", () => {
  assert.equal(classifyCreativeScene("Küçük modern mavi ev tasarla"), "house-v1");
  assert.equal(classifyCreativeScene("Fütüristik robot karakter oluştur"), "character-v1");
  assert.equal(classifyCreativeScene("Create a forest cabin"), "house-v1");
  assert.equal(classifyCreativeScene("server"), undefined);
  assert.equal(classifyCreativeScene("Motoru göster"), undefined);
});

test("style, palette and size change only through accepted parameters", () => {
  const b = creativeStyle("house-v1", "Küçük modern mavi ev");
  assert.deepEqual(b, { modern: true, robotic: false, color: 0x327cc3, scale: .83 });
  assert.equal(creativeStyle("character-v1", "Fütüristik yeşil robot").robotic, true);
  assert.equal(creativeStyle("character-v1", "Kırmızı karakter").color, 0xab454d);
  assert.equal(creativeStyle("house-v1", "fetch https://example.invalid").scale, 1);
});

test("both 3D families have real geometry in every inspectable group", () => {
  for (const id of ["house-v1", "character-v1"]) {
    const scene = makeCreativeScene(id, "blue");
    assert.equal(scene.children.length, 3);
    for (const part of creativeParts[id]) {
      const group = scene.getObjectByName(part.id);
      assert.ok(group.children.every(child => child.isMesh));
      assert.ok(group.children.length > 3);
      assert.equal(group.userData.explodeDirection.length, 3);
    }
  }
});
