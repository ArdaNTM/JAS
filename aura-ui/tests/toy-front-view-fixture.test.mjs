import test from "node:test";
import assert from "node:assert/strict";
import { engineeringTasks } from "../benchmarks/engineering-studio.v1.mjs";
import { makeToyFrontViewFixture } from "../benchmarks/toy-front-view-fixture.mjs";

test("ES-027 uses the Turkish-authored toy with five distinct groups in the reopened GLB", async () => {
  const priorReader = globalThis.FileReader;
  const { bytes, meshCount, meshesByPart } = await makeToyFrontViewFixture();
  assert.equal(globalThis.FileReader, priorReader);
  assert.equal(Buffer.from(bytes).toString("ascii", 0, 4), "glTF");
  assert.equal(meshCount, 22);
  assert.deepEqual(Object.keys(meshesByPart).sort(), ["bacaklar", "baş", "gövde", "toy.arm.left", "toy.arm.right"]);
  // This part only checks the GLB source; visual evidence is measured by opt-in Blender.
  assert.equal(engineeringTasks.find(task => task.id === "ES-027").evidence, "üretim-girişi");
});
