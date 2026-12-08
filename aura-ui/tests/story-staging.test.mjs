import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const encode = text => new TextEncoder().encode(text).buffer;
const packed = data => encode(JSON.stringify(data));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("staging leaves exact, bounded local plan evidence and rejects framing or spacing failures", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyStagingDraft.ts");
  const source = encode(await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json", import.meta.url), "utf8"));
  const story = api.readStagingStory(source);
  assert.equal(story.cast.length, 10);
  assert.equal(story.rooms.length, 3);

  for (const room of story.rooms) {
    const draft = api.seedStage(story, room.id);
    const original = JSON.stringify(draft);
    const report = api.inspectStage(story, draft);
    assert.deepEqual(report.errors, [], room.label);
    assert.equal(report.frames.length, story.cast.filter(actor => actor.location === room.id).length);
    assert.ok(report.frames.every(frame => frame.inFrame && frame.box.every(Number.isFinite)));
    const receipt = await api.makeStageReceipt(draft, source);
    assert.equal(receipt.storyHash, sha(new Uint8Array(source)));
    assert.equal(receipt.planHash, sha(receipt.bytes));
    assert.deepEqual(api.readStageDraft(receipt.bytes.buffer, story), draft);
    assert.equal(JSON.stringify(draft), original);
    assert.notEqual((await api.makeStageReceipt({ ...draft, kamera: { ...draft.kamera, aci: 54 } }, source)).planHash, receipt.planHash);
  }

  const draft = api.seedStage(story, story.rooms[0].id);
  const a = draft.oyuncular[0], b = draft.oyuncular[1];
  const edit = changes => ({ ...draft, oyuncular: [...draft.oyuncular.slice(0, 1),
    { ...b, ...changes }, ...draft.oyuncular.slice(2)] });
  assert.match(api.inspectStage(story, edit({ x_cm: a.x_cm, y_cm: a.y_cm })).errors[0], /75 cm/);
  const cut = { ...draft, kamera: { ...draft.kamera, y_cm: -355, aci: 34, hedef_x_cm: 180 } };
  assert.ok(api.inspectStage(story, cut).frames.some(frame => !frame.inFrame));
  await assert.rejects(api.makeStageReceipt(cut, source), /kadraja/);

  for (const invalid of [
    { ...draft, surum: true },
    { ...draft, mekan: "constructor" },
    { ...draft, oyuncular: draft.oyuncular.slice(1) },
    edit({ karakter: a.karakter }),
    edit({ x_cm: true }),
    edit({ y_cm: -211 }),
    edit({ yon: 14.5 }),
    { ...draft, kamera: { ...draft.kamera, aci: 58.2 } },
    { ...draft, kamera: { ...draft.kamera, dosya: "local" } },
    { ...draft, otomatik: true },
  ]) assert.throws(() => api.readStageDraft(packed(invalid), story));
  assert.throws(() => api.readStageDraft(encode(originalWithDuplicate(draft)), story), /yinelenen/);
  assert.throws(() => api.readStageDraft(new ArrayBuffer(api.STAGING_LIMIT + 1), story), /boyut/);
  const sourceEdited = JSON.parse(new TextDecoder().decode(source));
  sourceEdited.characters[0].height = true;
  assert.throws(() => api.readStagingStory(packed(sourceEdited)), /boy ve omuz/);
  sourceEdited.characters[0].height = .8;
  sourceEdited.characters[0].shoulders = .33;
  assert.equal(api.readStagingStory(packed(sourceEdited)).cast[0].shoulders, .33);
});

function originalWithDuplicate(plan) {
  return JSON.stringify(plan).replace('"surum":1', '"surum":1,"\\u0073urum":1');
}

test("every cut must frame the cast, and only explicit camera editing changes its receipt", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyStagingDraft.ts");
  const source = encode(await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json", import.meta.url), "utf8"));
  const story = api.readStagingStory(source);
  const old = api.seedStage(story, "avlu");
  const oldReceipt = await api.makeStageReceipt(old, source);
  const draft = api.appendStageShot(old, old.kamera);
  assert.equal(draft.surum, 2);
  assert.deepEqual(draft.kesmeler.map(cut => cut.kare), [1, 49]);
  assert.equal(api.stageLastFrame(draft.kesmeler), 96);
  assert.equal(api.shotAtFrame(draft.kesmeler, 48), 0);
  assert.equal(api.shotAtFrame(draft.kesmeler, 49), 1);
  assert.equal(api.shotAtFrame(draft.kesmeler, Number.NaN), 0);

  const changed = api.editShot(api.retimeStageShot(draft, 1, 73), 1, { x_cm: 55 });
  const third = api.appendStageShot(changed, old.kamera);
  assert.equal(third.kesmeler[2].kare, 121);
  assert.deepEqual(api.cutBounds(third.kesmeler, 1), [25, 97]);
  assert.equal(api.retimeStageShot(third, 1, 98), third);
  assert.equal(api.retimeStageShot(third, 0, 25), third);
  const fourth = api.appendStageShot(third, old.kamera);
  assert.equal(api.appendStageShot(fourth, old.kamera), fourth);
  const atBound = api.retimeStageShot(changed, 1, 241);
  assert.equal(api.appendStageShot(atBound, old.kamera), atBound);

  assert.equal(api.insertStageShot(changed, 24, old.kamera), changed);
  assert.equal(api.insertStageShot(changed, 50, old.kamera), changed);
  assert.equal(api.insertStageShot(changed, 73, old.kamera), changed);
  const mid = api.insertStageShot(changed, 36, old.kamera);
  assert.deepEqual(mid.kesmeler.map(x => x.kare), [1, 36, 73]);
  const swappedFirst = api.swapStageShotCameras(mid, 0, 2);
  assert.equal(swappedFirst.kamera, swappedFirst.kesmeler[0].kamera);
  assert.equal(swappedFirst.kamera.x_cm, 55);
  assert.equal(swappedFirst.kesmeler[2].kamera.x_cm, 0);
  assert.deepEqual(swappedFirst.kesmeler.map(x => x.kare), [1, 36, 73]);
  assert.equal(api.swapStageShotCameras(mid, 0, 1), mid);
  assert.equal(api.swapStageShotCameras(mid, 0, 3), mid);
  assert.equal(api.insertStageShot(fourth, 210, old.kamera), fourth);

  const head = api.editShot(changed, 0, { z_cm: 216 });
  assert.equal(head.kamera, head.kesmeler[0].kamera);
  assert.equal(head.kesmeler[1].kamera.x_cm, 55);
  const retained = api.inspectStageSequence(story, head);
  assert.deepEqual(retained.map(x => x.errors), [[], []]);
  assert.notDeepEqual(retained[0].frames[0].box, retained[1].frames[0].box);
  const receipt = await api.makeStageReceipt(head, source);
  assert.deepEqual(api.readStageDraft(receipt.bytes.buffer, story), head);
  assert.notEqual(receipt.planHash, oldReceipt.planHash);
  assert.deepEqual(api.removeStageShot(draft, 1), old);
  assert.deepEqual((await api.makeStageReceipt(api.removeStageShot(draft, 1), source)).bytes, oldReceipt.bytes);

  const outOfFrame = api.editShot(changed, 1, { y_cm: -355, aci: 34, hedef_x_cm: 180 });
  assert.deepEqual(api.inspectStageSequence(story, outOfFrame)[0].errors, []);
  await assert.rejects(api.makeStageReceipt(outOfFrame, source), /2. çekim.*kadraja/);
  const [cut1, cut2] = head.kesmeler;
  for (const invalid of [
    { ...head, surum: 1 },
    { ...head, kesmeler: [cut1] },
    { ...head, kesmeler: [cut1, cut1] },
    { ...head, kesmeler: [{ ...cut1, kare: 2 }, cut2] },
    { ...head, kesmeler: [{ ...cut1, kamera: cut2.kamera }, cut2] },
    { ...head, kesmeler: [cut1, { ...cut2, kare: 24 }] },
    { ...head, kesmeler: [cut1, { ...cut2, kare: 25.2 }] },
    { ...head, kesmeler: [cut1, { ...cut2, kare: 242 }] },
    { ...head, kesmeler: [cut1, { ...cut2, aci: 50 }] },
  ]) assert.throws(() => api.readStageDraft(packed(invalid), story));
});
