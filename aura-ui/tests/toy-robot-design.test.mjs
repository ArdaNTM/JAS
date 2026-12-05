import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { changeToyRobot, parseToyRobotDesign, toyRobotTitle } from "../src/components/toyRobotDesign.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { measureAssembledScene } from "../src/components/creativeSceneExtents.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { readLocalGlbModel } from "../src/spatial/localGlbPreview.ts";

function localized(history, command) {
  const action = parseToyRobotDesign(command);
  assert.ok(action);
  return changeToyRobot(history, action);
}

test("civilian toy has local bounded Turkish color, scale and history", () => {
  const base = localized(null, "Hey AURA, bir sarı oyuncak robot tasarla!");
  const colored = localized(base, "Robotun rengini mavi yap");
  const scaled = localized(colored, "Robotu yüzde 20 büyüt");
  assert.equal(toyRobotTitle(scaled.current), "Oyuncak robot · mavi · ölçek %120");
  const undo = localized(scaled, "Son değişikliği geri al");
  assert.deepEqual(undo.current, colored.current);
  assert.deepEqual(localized(undo, "Yinele").current, scaled.current);
  assert.equal(localized(scaled, "Robotu yüzde 80 büyüt"), scaled);
  assert.equal(localized(undo, "Rengini yeşil yap").future.length, 0);
  assert.equal(parseToyRobotDesign("Oyuncak robot tasarla ve hesabıma gönder"), null);
  assert.equal(parseToyRobotDesign("Lambayı yüzde 20 büyüt"), null);
});

test("exported toy robot has distinct actual colored mesh and valid local GLB", async () => {
  const previous = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      void blob.arrayBuffer().then(value => {
        this.result = value;
        this.onloadend?.();
      });
    }
  };
  try {
    const neutral = makeCreativeScene("toy-robot-v1", "Oyuncak robot · sarı · ölçek %100");
    const toy = makeCreativeScene("toy-robot-v1", "Oyuncak robot · mavi · ölçek %120");
    const a = measureAssembledScene(neutral, []).whole, b = measureAssembledScene(toy, []).whole;
    assert.ok(Math.abs(b.height / a.height - 1.2) < 1e-6);
    assert.equal(toy.getObjectByName("Gövde").children[0].material.color.getHex(), 0x327cc3);
    const { parts, assembly } = readLocalGlbModel(await exportCreativeGlb(toy));
    assert.ok(parts.length > 10);
    assert.ok(assembly.points.length > 27);
  } finally {
    if (previous === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = previous;
  }
});

test("explicit submitted task uses toy locally before the normal directive, with isolated history", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /const robotAction = parseToyRobotDesign\(text\)/);
  assert.match(app, /const toyOpen = .*hologramModelId === "toy-robot-v1"/);
  assert.match(app, /robotAction\.kind === "new" \|\| toyOpen && toyRobotHistory/);
  assert.match(app, /setLampHistory\(null\);\s+setToyRobotHistory\(next\);\s+setHologramModelId\("toy-robot-v1"\);/);
  assert.match(app, /setHologramTarget\(""'?\); setLampHistory\(null\); setToyRobotHistory\(null\);/);
  assert.match(app, /onSubmit=\{handleSubmit\}/);
});
