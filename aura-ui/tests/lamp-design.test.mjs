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
  assert.match(app, /else \{ setCommand\(next\); setVoiceTaskDraft\(true\); \}/);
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

test("stem revision leaves shade and base dimensions unchanged and preserves assembly contact", () => {
  const base = changeLamp(null, parseLampDesign("Bir masa lambası tasarla"));
  const edited = changeLamp(base, parseLampDesign("Lambanın gövde yüksekliğini 1,50 model birimi yap"));
  assert.equal(edited.current.stemHeight, 150);
  assert.equal(lampDesignTitle(edited.current), "Masa lambası · beyaz · ölçek %100 · gövde 1,50 model birimi");
  assert.equal(changeLamp(edited, parseLampDesign("Gövde yüksekliğini 1.61 model birimi yap")), edited);
  assert.equal(changeLamp(edited, parseLampDesign("Gövde yüksekliğini 0,89 model birimi yap")), edited);
  assert.equal(parseLampDesign("Gövde yüksekliğini 1,50 cm yap"), null);
  const a = makeCreativeScene("lamp-v1", lampDesignTitle(base.current));
  const b = makeCreativeScene("lamp-v1", lampDesignTitle(edited.current));
  const rod = model => model.getObjectByName("Gövde").children[0];
  const bottom = model => rod(model).position.y - rod(model).geometry.parameters.height / 2;
  const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-6);
  close(bottom(a), bottom(b));
  const ma = measureAssembledScene(a, ["Abajur", "Taban"]);
  const mb = measureAssembledScene(b, ["Abajur", "Taban"]);
  close(mb.whole.height - ma.whole.height, .26);
  for (const axis of ["width", "height", "depth"]) {
    close(mb.parts.get("Abajur")[axis], ma.parts.get("Abajur")[axis]);
    close(mb.parts.get("Taban")[axis], ma.parts.get("Taban")[axis]);
  }
  const undo = changeLamp(edited, { kind: "undo" });
  assert.deepEqual(undo.current, base.current);
  assert.deepEqual(changeLamp(undo, { kind: "redo" }).current, edited.current);
  const combined = changeLamp(edited, parseLampDesign("Abajur genişliğini 1,40 model birimi yap"));
  const model = makeCreativeScene("lamp-v1", lampDesignTitle(combined.current));
  close(rod(model).geometry.parameters.height, 1.50);
  close(measureAssembledScene(model, ["Abajur"]).parts.get("Abajur").width, 1.40);
});

test("stem controls require the mounted local lamp and guard unmatched scope", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /lampAction\?\.kind === "stem" && \(!lampOpen \|\| !lampHistory\)[\s\S]*?return;/);
  assert.match(app, /function adjustOpenLampStem[\s\S]*?if \(blocked \|\| mainView !== "hud" \|\| hologramModelId !== "lamp-v1"/);
  assert.match(app, /onClick=\{\(\) => adjustOpenLampStem\(10\)\}/);
});

test("Turkish lamp base revisions change only the two base pieces and are reversible", () => {
  const base = changeLamp(null, parseLampDesign("Bir masa lambası tasarla"));
  const edited = changeLamp(base, parseLampDesign("Lambanın taban genişliğini 1,30 model birimi yap"));
  assert.deepEqual(parseLampDesign("Taban genişliğini 1.3 model birimi yap"), { kind: "base", width: 130 });
  assert.equal(edited.current.baseWidth, 130);
  assert.match(lampDesignTitle(edited.current), /taban 1,30 model birimi$/);
  for (const width of [69, 141, NaN, 85.5]) assert.equal(changeLamp(edited, { kind: "base", width }), edited);
  assert.equal(parseLampDesign("Taban genişliğini 1,30 cm yap"), null);
  const a = measureAssembledScene(makeCreativeScene("lamp-v1", lampDesignTitle(base.current)), ["Abajur", "Gövde", "Taban"]);
  const b = measureAssembledScene(makeCreativeScene("lamp-v1", lampDesignTitle(edited.current)), ["Abajur", "Gövde", "Taban"]);
  assert.ok(Math.abs(a.parts.get("Taban").width - .96) < 1e-6);
  assert.ok(Math.abs(b.parts.get("Taban").width - 1.30) < 1e-6);
  assert.equal(a.parts.get("Taban").height, b.parts.get("Taban").height);
  for (const part of ["Abajur", "Gövde"]) assert.deepEqual(a.parts.get(part), b.parts.get(part));
  const undone = changeLamp(edited, { kind: "undo" });
  assert.deepEqual(undone.current, base.current);
  assert.deepEqual(changeLamp(undone, { kind: "redo" }).current, edited.current);
});

test("HUD submission keeps lamp base intent local and buttons require an open lamp", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /lampAction\?\.kind === "base" && \(!lampOpen \|\| !lampHistory\)[\s\S]*?return;/);
  assert.match(app, /function adjustOpenLampBase[\s\S]*?if \(blocked \|\| mainView !== "hud" \|\| hologramModelId !== "lamp-v1"/);
  assert.match(app, /onClick=\{\(\) => adjustOpenLampBase\(10\)\}>Tabanı genişlet/);
});
