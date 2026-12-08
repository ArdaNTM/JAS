import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const fixture = file => new URL("../../core/tests/fixtures/" + file, import.meta.url);
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).buffer;
const sha = value => createHash("sha256").update(value).digest("hex");

test("montage preserves room and shot boundaries, order and only reviewed source", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyMontageDraft.ts");
  const stage = await server.ssrLoadModule("/src/spatial/storyStagingDraft.ts");
  const source = new Uint8Array(await readFile(fixture("son-seferin-isigi.json"))).buffer;
  const story = stage.readStagingStory(source);
  const a = stage.seedStage(story, "avlu"), b = stage.seedStage(story, "atolye"), c = stage.seedStage(story, "cati");
  const multi = stage.editShot(stage.retimeStageShot(stage.appendStageShot(a, a.kamera), 1, 73), 1, { x_cm: 55 });
  const sequence = api.appendMontageRooms([multi], [b, c], story);
  assert.throws(() => api.appendMontageRooms([multi], [b, a], story), /yalnızca bir kez/);
  assert.equal(api.moveMontageRoom(sequence, "avlu", -1), sequence);
  assert.equal(api.moveMontageRoom(sequence, "olmayan", 1), sequence);
  const reordered = api.moveMontageRoom(sequence, "atolye", -1);
  assert.deepEqual(reordered.map(row => row.mekan), ["atolye", "avlu", "cati"]);
  const chapters = api.montageChapters(story, reordered);
  assert.deepEqual(chapters.map(row => [row.first, row.last, row.shotCount]), [[1, 48, 1], [49, 168, 2], [169, 216, 1]]);
  assert.ok(chapters.every(row => !row.problems.length));
  for (const [frame, room, local, shot] of [
    [-5, "atolye", 1, 0], [48, "atolye", 48, 0], [49, "avlu", 1, 0],
    [120, "avlu", 72, 0], [121, "avlu", 73, 1], [168, "avlu", 120, 1],
    [169, "cati", 1, 0], [1000, "cati", 48, 0],
  ]) {
    const preview = api.inspectMontageFrame(story, reordered, chapters, frame);
    assert.deepEqual([preview.chapter.room, preview.localFrame, preview.shotIndex], [room, local, shot]);
  }
  assert.equal(api.inspectMontageFrame(story, [], [], 1), null);
  const replaced = api.replaceMontageRoom(reordered, "avlu", a, story);
  assert.deepEqual(replaced.map(row => row.mekan), ["atolye", "avlu", "cati"]);
  assert.deepEqual(api.montageChapters(story, replaced).map(row => row.first), [1, 49, 97]);
  assert.throws(() => api.replaceMontageRoom(reordered, "avlu", c, story), /ait olmalı/);
  const receipt = await api.makeStoryMontageReceipt(reordered, source);
  assert.equal(receipt.storyHash, sha(new Uint8Array(source)));
  assert.equal(receipt.planHash, sha(receipt.bytes));
  assert.deepEqual(api.readStoryMontage(receipt.bytes.buffer, story), { surum: 3, sahneler: reordered });
  assert.notEqual((await api.makeStoryMontageReceipt(sequence, source)).planHash, receipt.planHash);
  assert.throws(() => api.readStoryMontage(new ArrayBuffer(api.MONTAGE_LIMIT + 1), story), /boyut/);
  const duplicate = new TextDecoder().decode(receipt.bytes).replace('"surum": 3', '"surum": 3, "\\u0073urum": 3');
  assert.throws(() => api.readStoryMontage(new TextEncoder().encode(duplicate).buffer, story), /yinelenen/);
  assert.throws(() => api.readStoryMontage(bytes({ surum: 3, sahneler: [a, a] }), story), /bir kez/);
  assert.throws(() => api.readStoryMontage(bytes({ surum: 3, sahneler: [{ surum: 3, sahneler: [a, b] }, c] }), story));
  assert.throws(() => api.readStoryMontage(bytes({ surum: 3, sahneler: [a] }), story), /iki veya üç/);
  assert.throws(() => api.readStoryMontage(bytes({ surum: 3, sahneler: [a, b], beklenmeyen: true }), story));
  assert.throws(() => api.readStoryMontage(bytes({ surum: 3, sahneler: [{ ...a, oyuncular: b.oyuncular }, b] }), story));
  const bad = stage.editShot(multi, 1, { y_cm: -355, aci: 34, hedef_x_cm: 180 });
  assert.deepEqual(api.montageChapters(story, [b, bad])[0].problems, []);
  await assert.rejects(api.makeStoryMontageReceipt([b, bad], source), /2. çekim.*kadraja/);

  const long = base => stage.retimeStageShot(stage.appendStageShot(base, base.kamera), 1, 241);
  assert.throws(() => api.appendMontageRooms([long(a), long(b)], [long(c)], story), /720 kare/);
  const four = base => {
    let next = base;
    for (let i = 0; i < 3; i++) next = stage.appendStageShot(next, next.kamera);
    return next;
  };
  assert.throws(() => api.appendMontageRooms([four(a), four(b)], [c], story), /sekiz çekim/);
});
