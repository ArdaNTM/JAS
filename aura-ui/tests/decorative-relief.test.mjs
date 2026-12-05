import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { reliefOutline, reliefTitle, parseDecorativeReliefBrief } from "../src/components/decorativeRelief.ts";
import { measureAssembledScene } from "../src/components/creativeSceneExtents.ts";

test("Turkish briefs produce a standalone decoration and reject chained commands", () => {
  assert.deepEqual(parseDecorativeReliefBrief("Hey AURA, sarı daireden dekoratif rozet oluştur!"), { color: "sarı", outline: "daire" });
  assert.equal(parseDecorativeReliefBrief("mavi yapraktan duvar rozeti tasarla").outline, "yaprak");
  assert.equal(parseDecorativeReliefBrief("sarı daireden rozet oluştur ve yükle"), null);
  assert.equal(parseDecorativeReliefBrief("sarı daireden\nrozet oluştur"), null);
});
test("shared flat contour is extruded into actual bounded layers and nonzero depth", () => {
  const p = parseDecorativeReliefBrief("sarı daireden rozet oluştur");
  const relief = makeCreativeScene("relief-v1", reliefTitle(p));
  const measured = measureAssembledScene(relief, ["Ana plaka", "Rölyef yüzü", "Merkez deseni"]);
  const xs = reliefOutline(p).map(p=>p[0]);
  assert.equal(xs.length, 64);
  assert.equal(measured.parts.size, 3);
  assert.ok(measured.whole.depth > .33);
  assert.ok(Math.abs(measured.parts.get("Ana plaka").width - (Math.max(...xs) - Math.min(...xs))) < 1e-6);
  assert.equal(relief.children[1].children[0].material.color.getHex(), 0xffc948);
  const shaped = makeCreativeScene("relief-v1", "Dekoratif duvar rozeti · mavi · yaprak");
  assert.ok(measureAssembledScene(shaped, []).whole.width < 2);
});
test("scene entry uses both model and matching 2D preview", () => {
  const rd = file => readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
  assert.match(rd("App.tsx"), /parseDecorativeReliefBrief\(text\)[\s\S]*?setHologramModelId\("relief-v1"\)/);
  assert.match(rd("components/DynamicHologram3D.tsx"), /2B kaynak kontur[\s\S]*?reliefOutline\(relief\)/);
});
