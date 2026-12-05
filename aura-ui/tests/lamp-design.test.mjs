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
test("Turkish decimal shade revision updates only the shade and preserves undo/redo", () => {
  const base = changeLamp(null, parseLampDesign("Bir masa lambası tasarla"));
  const edited = changeLamp(base, parseLampDesign("Abajur genişliğini 1,40 model birimi yap"));
  assert.equal(edited.current.shadeWidth, 140);
  assert.deepEqual(parseLampDesign("Başlık genişliğini 1.4 model birimi yap"), { kind: "shade", width: 140 });
  assert.equal(changeLamp(edited, parseLampDesign("Abajur genişliğini 0,79 model birimi yap")), edited);
  assert.equal(changeLamp(edited, parseLampDesign("Abajur genişliğini 1,81 model birimi yap")), edited);
  assert.equal(changeLamp(edited, { kind: "shade", width: NaN }), edited);
  assert.equal(changeLamp(edited, parseLampDesign("Abajur genişliğini 1,40 model birimi yap")), edited);
  assert.equal(parseLampDesign("Abajur genişliğini 1,40 cm yap"), null);
  const a = measureAssembledScene(makeCreativeScene("lamp-v1", lampDesignTitle(base.current)), ["Abajur", "Gövde", "Taban"]);
  const b = measureAssembledScene(makeCreativeScene("lamp-v1", lampDesignTitle(edited.current)), ["Abajur", "Gövde", "Taban"]);
  assert.ok(Math.abs(a.parts.get("Abajur").width - 1.16) < 1e-6);
  assert.ok(Math.abs(b.parts.get("Abajur").width - 1.40) < 1e-6);
  assert.equal(a.parts.get("Abajur").height, b.parts.get("Abajur").height);
  assert.deepEqual(a.parts.get("Gövde"), b.parts.get("Gövde"));
  assert.deepEqual(a.parts.get("Taban"), b.parts.get("Taban"));
  const undone = changeLamp(edited, { kind: "undo" });
  assert.deepEqual(undone.current, base.current);
  assert.deepEqual(changeLamp(undone, { kind: "redo" }).current, edited.current);
});
test("shade controls are non-submit buttons gated to the local lamp scene", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /lampAction\?\.kind === "shade" && \(!lampOpen \|\| !lampHistory\)[\s\S]*?return;/);
  assert.match(app, /if \(blocked \|\| mainView !== "hud" \|\| hologramModelId !== "lamp-v1"/);
  assert.match(app, /type="button" className="astral-pill" disabled=\{blocked \|\| lampHistory.current.shadeWidth >= SHADE_WIDTH.max\}\s+onClick=\{\(\) => adjustOpenLampShade\(10\)\}/);
});
