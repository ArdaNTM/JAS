import test from "node:test";
import assert from "node:assert/strict";
import { changeToyRobot, parseToyRobotDesign, toyRobotSceneKey } from "../src/components/toyRobotDesign.ts";
import { applyShoulderWidth, previewShoulderWidth } from "../src/components/toyShoulderAssembly.ts";
import { MAX_TOY_PROJECT_BYTES, readToyRobotProject, serializeToyRobotProject } from "../src/components/toyRobotProject.ts";

const initial = () => changeToyRobot(null, parseToyRobotDesign("Bir mavi oyuncak robot tasarla"));
const key = design => toyRobotSceneKey({ modelId: "toy-robot-v1", design });

test("omuz ölçüsü doğal Türkçe kabul eder, açık uygulama ve revizyon kimliği gerektirir", () => {
  const subject = initial();
  const review = previewShoulderWidth(subject, "BİR VİRGÜL YİRMİ DÖRT");
  assert.deepEqual(review, previewShoulderWidth(subject, "1,24"));
  assert.equal(subject.current.shoulderWidth, undefined);
  const revised = applyShoulderWidth(subject, review);
  assert.notEqual(key(revised.current), key(subject.current));
  assert.equal(revised.current.shoulderWidth, 124);
  assert.equal(revised.current.arms, subject.current.arms);
  assert.equal(applyShoulderWidth(revised, review), revised);
  const recolored = changeToyRobot(subject, { kind: "color", color: "kırmızı" });
  assert.equal(applyShoulderWidth(recolored, review), recolored);
  const restored = applyShoulderWidth(revised, previewShoulderWidth(revised, "0,90"));
  assert.deepEqual(restored.current, subject.current);
  assert.equal(applyShoulderWidth(subject, previewShoulderWidth(subject, "0,90")), subject);
  for (const input of ["0,899", "0,89", "1,51", "1\n", "1,20 ve gönder", "-1", "Infinity", "é".repeat(49)]) {
    assert.equal(previewShoulderWidth(subject, input), null);
  }
  assert.equal(applyShoulderWidth(subject, { ...review, after: 94.5 }), subject);
});

test("düzenlenebilir yerel robot dosyası omuz geçmişini taşır ve sınırsız ölçüyü reddeder", async () => {
  const source = initial();
  const revised = applyShoulderWidth(source, previewShoulderWidth(source, "1,24"));
  const undone = changeToyRobot(revised, { kind: "undo" });
  const data = serializeToyRobotProject(undone);
  assert.equal(await readToyRobotProject(new Blob([data])).then(result => result.kind), "ready");
  assert.deepEqual((await readToyRobotProject(new Blob([data]))).history, undone);
  const after = changeToyRobot((await readToyRobotProject(new Blob([data]))).history, { kind: "redo" });
  assert.equal(after.current.shoulderWidth, 124);
  let many = after;
  for (let i = 0; i < 15; i++) {
    many = applyShoulderWidth(many, previewShoulderWidth(many, i % 2 ? "1,24" : "1,25"));
  }
  assert.equal(many.past.length, 12);
  assert.ok(new Blob([serializeToyRobotProject(many)]).size <= MAX_TOY_PROJECT_BYTES);
  const invalid = JSON.parse(data); invalid.revision.future[0].shoulderWidth = 160;
  assert.deepEqual(await readToyRobotProject(new Blob([JSON.stringify(invalid)])), { kind: "invalid" });
});
