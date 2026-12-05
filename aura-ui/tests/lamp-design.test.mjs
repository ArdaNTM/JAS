import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { changeLamp, lampDesignTitle, parseLampDesign } from "../src/components/lampDesign.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { measureAssembledScene } from "../src/components/creativeSceneExtents.ts";

test("bounded reviewed Turkish model commands share deterministic state and undo/redo", () => {
  const base = changeLamp(null, parseLampDesign("Hey AURA, bir masa lambası tasarla!"));
  const edited = changeLamp(base, parseLampDesign("Modeli yüzde 20 büyüt"));
  const colored = changeLamp(edited, parseLampDesign("Rengini mavi yap"));
  assert.equal(lampDesignTitle(colored.current), "Masa lambası · mavi · ölçek %120");
  const previous = changeLamp(colored, parseLampDesign("Son değişikliği geri al"));
  assert.deepEqual(previous.current, edited.current);
  assert.deepEqual(changeLamp(previous, parseLampDesign("Yinele")).current, colored.current);
  assert.equal(changeLamp(colored, parseLampDesign("Modeli %99 büyüt")), colored);
  assert.equal(parseLampDesign("Masa lambası tasarla ve dosya yükle"), null);
  assert.equal(parseLampDesign("Rengini mavi yap\nsonra kaydet"), null);
});
test("edits change actual assembled mesh scale and material, not only the label", () => {
  const before = makeCreativeScene("lamp-v1", "Masa lambası · beyaz · ölçek %100");
  const after = makeCreativeScene("lamp-v1", "Masa lambası · mavi · ölçek %120");
  const a = measureAssembledScene(before, []).whole, b = measureAssembledScene(after, []).whole;
  assert.ok(Math.abs(b.height / a.height - 1.2) < 1e-7);
  assert.equal(after.children[0].children[0].material.color.getHex(), 0x327cc3);
  assert.equal(after.children.length, 3);
});
test("reviewed speech goes into editable task input used by the local lamp route", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /else \{ setCommand\(append\); setVoiceTaskDraft\(true\); \}/);
  assert.match(app, /const lampAction = parseLampDesign\(text\)/);
  assert.match(app, /setHologramModelId\("lamp-v1"\);/);
});
