import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const fixture = new URL("../../core/tests/fixtures/son-seferin-isigi.json", import.meta.url);
const file = obj => new TextEncoder().encode(typeof obj === "string" ? obj : JSON.stringify(obj)).buffer;
const sha = data => createHash("sha256").update(new Uint8Array(data)).digest("hex");

test("local lamp plans preserve approved bounds, exact receipts, and valid placement", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyLampDraft.ts");
  const raw = new Uint8Array(await readFile(fixture)).buffer;
  const story = api.readLampStory(raw);
  const a = { id: "sol", x_cm: -193, y_cm: -63, yukseklik_cm: 190, renk: "kehribar", guc: 170, menzil_cm: 380 };
  const b = { id: "sag", x_cm: 153, y_cm: -38, yukseklik_cm: 215, renk: "ayisigi", guc: 115, menzil_cm: 310 };
  const plan = { surum: 1, mekan: "atolye", lambalar: [a, b] };
  assert.deepEqual(api.readLampDraft(file(plan), story), plan);
  assert.deepEqual(api.inspectLampPlan(plan, story), []);
  const receipt = await api.makeLampReceipt(plan, raw);
  assert.equal(receipt.storyHash, sha(raw));
  assert.equal(receipt.planHash, sha(receipt.bytes));
  assert.deepEqual(api.readLampDraft(receipt.bytes.buffer, story), plan);
  const repacked = await api.makeLampReceipt({ ...plan, lambalar: [b, a] }, raw);
  assert.notEqual(repacked.planHash, receipt.planHash);
  assert.throws(() => api.readLampDraft(file({ ...plan, mekan: "olmayan" }), story), /öyküde yok/);
  assert.throws(() => api.readLampDraft(file({ ...plan, lambalar: [] }), story), /1–4/);
  assert.throws(() => api.readLampDraft(file({ ...plan, lambalar: [a, b, a, b, a] }), story), /1–4/);
  assert.throws(() => api.readLampDraft(file({ ...plan, lambalar: [a, { ...b, id: "sol" }] }), story), /yalnız bir kez/);
  const close = { ...b, x_cm: a.x_cm + 89, y_cm: a.y_cm };
  assert.throws(() => api.readLampDraft(file({ ...plan, lambalar: [a, close] }), story), /90 cm/);
  let placements = { ...plan, lambalar: [] };
  for (let i = 0; i < 4; i++) {
    const next = api.nextLamp(placements, story);
    assert.ok(next, "each default lamp can be placed separately");
    placements = { ...placements, lambalar: [...placements.lambalar, next] };
    assert.deepEqual(api.inspectLampPlan(placements, story), []);
  }
  assert.equal(api.nextLamp(placements, story), null);
  const bogus = [
    { ...a, id: "a\n" }, { ...a, id: "__proto__" }, { ...a, renk: "constructor" },
    { ...a, x_cm: -221 }, { ...a, y_cm: 121 }, { ...a, guc: true }, { ...a, yukseklik_cm: 200.5 },
    { ...a, menzil_cm: "250" }, { ...a, dosya: "aldatma.glb" },
  ];
  for (const lamp of bogus) assert.throws(() => api.readLampDraft(file({ ...plan, lambalar: [lamp] }), story));
  const duplicate = JSON.stringify(plan).replace('"surum":1', '"surum":1,"\\u0073urum":1');
  assert.throws(() => api.readLampDraft(file(duplicate), story), /yinelenen/);
  assert.throws(() => api.readLampDraft(new ArrayBuffer(api.LAMP_LIMIT + 1), story), /boyut/);
  await assert.rejects(api.makeLampReceipt({ ...plan, lambalar: bogus }, raw));
});
