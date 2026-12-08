import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const fixture = name => new URL("../../core/tests/fixtures/" + name, import.meta.url);
const bytesOf = text => new TextEncoder().encode(text).buffer;

test("dialogue editor produces exactly the local Blender plan contract", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyDialogueDraft.ts");
  const { readCostumeStory } = await server.ssrLoadModule("/src/spatial/storyCostumeDraft.ts");
  const storyBytes = bytesOf(await readFile(fixture("son-seferin-isigi.json"), "utf8"));
  const text = await readFile(fixture("son-seferin-diyalogu.json"), "utf8");
  const story = readCostumeStory(storyBytes);
  const plan = api.readDialogueDraft(bytesOf(text), story);
  assert.deepEqual(plan, JSON.parse(text));
  assert.equal(story.cast.length, 10);
  const receipt = await api.makeDialogueReceipt(plan, story, storyBytes);
  assert.equal(receipt.storyHash, createHash("sha256").update(new Uint8Array(storyBytes)).digest("hex"));
  assert.equal(receipt.planHash, createHash("sha256").update(receipt.bytes).digest("hex"));
  assert.deepEqual(api.readDialogueDraft(receipt.bytes.buffer, story), plan);

  for (const [invalid, hint] of [
    [{ ...plan, karakter: "sahte" }, /karakter/],
    [{ ...plan, ekstra: true }, /yalnız/],
    [{ ...plan, kareler: plan.kareler.slice(0, 3) }, /4–48/],
    [{ ...plan, kareler: [{ kare: 1, agiz: "o" }, ...plan.kareler.slice(1)] }, /dinlenme/],
    [{ ...plan, kareler: plan.kareler.map((row, i) => i === 1 ? { ...row, kare: 1 } : row) }, /artan tam/],
    [{ ...plan, kareler: plan.kareler.map((row, i) => i === 1 ? { ...row, agiz: "constructor" } : row) }, /biçimi/],
    [{ ...plan, kareler: plan.kareler.map((row, i) => i === 1 ? { ...row, kare: 1.5 } : row) }, /tam sayılar/],
    [{ ...plan, kareler: [{kare:1,agiz:"dinlen"},{kare:3,agiz:"a"},{kare:5,agiz:"a"},{kare:13,agiz:"dinlen"}] }, /iki farklı/],
  ]) assert.throws(() => api.validateDialogue(invalid, story), hint);
  assert.throws(() => api.readDialogueDraft(bytesOf(text.replace('"surum": 1', '"surum": 1, "\\u0073urum": 1')), story), /yinelenen/);
  assert.throws(() => api.readDialogueDraft(new ArrayBuffer(api.DIALOGUE_MAX_BYTES + 1), story), /boyut/);

  const keys = api.newDialogueKeys();
  assert.equal(api.nextFreeDialogueFrame(keys, 5), 2);
  assert.equal(api.nextFreeDialogueFrame(keys, 6), 6);
  assert.equal(api.insertDialogueKey(keys, 5, "e"), null);
  const next = api.insertDialogueKey(keys, 6, "e");
  assert.deepEqual(next.map(key => key.kare), [1, 5, 6, 9, 13]);
  assert.ok(api.dialoguePreview(keys, 1).height < api.dialoguePreview(keys, 3).height);
  assert.ok(api.dialoguePreview(keys, 3).height < api.dialoguePreview(keys, 5).height);
  assert.equal(api.dialoguePreview(keys, 900).height, api.dialoguePreview(keys, 1).height);
});
