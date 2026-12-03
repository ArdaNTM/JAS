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

test("each 3D family has real geometry in every inspectable group", () => {
  for (const id of ["house-v1", "character-v1", "room-v1"]) {
    const scene = makeCreativeScene(id, "blue");
    assert.equal(scene.children.length, creativeParts[id].length);
    for (const part of creativeParts[id]) {
      const group = scene.getObjectByName(part.id);
      assert.ok(group.children.every(child => child.isMesh));
      assert.ok(group.children.length > 3);
      assert.equal(group.userData.explodeDirection.length, 3);
    }
  }
});

test("interior scenes recognize localized and punctuated requests", () => {
  assert.equal(classifyCreativeScene("Küçük modern oturma odası tasarla!"), "room-v1");
  assert.equal(classifyCreativeScene("Ofisi çiz."), "room-v1");
  assert.equal(classifyCreativeScene("Show me a studio!"), "room-v1");
  assert.equal(classifyCreativeScene("Design a household"), undefined);
  assert.equal(classifyCreativeScene("İki odalı ev tasarla"), "house-v1");
});

test("interior presets have distinct layouts and bounded geometry for the CPU viewer", () => {
  for (const [request, expected] of [
    ["küçük mavi oda", "Kanepe"],
    ["küçük mavi ofis", "Monitör"],
    ["küçük mavi stüdyo", "Yatak"],
  ]) {
    const scene = makeCreativeScene("room-v1", request);
    assert.ok(scene.getObjectByName(expected)?.isMesh);
    assert.equal(scene.scale.x, .83);
    assert.equal(scene.getObjectByName("Lambader").isMesh, true);
    let meshCount = 0;
    scene.traverse(object => { if (object.isMesh) meshCount++; });
    assert.ok(meshCount >= 35 && meshCount < 75);
  }
  const blue = makeCreativeScene("room-v1", "mavi oda");
  const red = makeCreativeScene("room-v1", "kırmızı oda");
  assert.notEqual(blue.getObjectByName("Kanepe").material.color.getHex(),
    red.getObjectByName("Kanepe").material.color.getHex());
});
