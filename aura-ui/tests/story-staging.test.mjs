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
