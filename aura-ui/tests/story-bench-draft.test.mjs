import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const fixture = new URL("../../core/tests/fixtures/son-seferin-isigi.json", import.meta.url);
const file = obj => new TextEncoder().encode(typeof obj === "string" ? obj : JSON.stringify(obj)).buffer;
const sha = data => createHash("sha256").update(new Uint8Array(data)).digest("hex");

test("editable workshop bench exports only strict placement and travel, not review playback", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyBenchDraft.ts");
  const source = new Uint8Array(await readFile(fixture)).buffer;
  const rooms = api.readBenchRooms(source);
  assert.deepEqual(rooms.map(room => room.id), ["atolye"]);
  const plan = api.newBenchDraft("atolye");
  assert.deepEqual(api.readBenchDraft(file(plan), rooms), plan);
  const bench = plan.tezgah;
  assert.deepEqual(api.drawerTravel(bench, [4.5, 400, Number.NaN, 10]), [5, 26, 0]);
  assert.deepEqual(api.drawerTravel(bench, []), [0, 0, 0]);
  assert.deepEqual(api.benchFootprint(bench, [15, 5, 20]), {
    left: 48, right: 172, front: 11, back: 59, opened: -9,
  });
  assert.deepEqual(api.drawerTravel({ ...bench, cekmece_sayisi: 2, acilim_cm: 18 }, [24, 5, 25]), [18, 5]);
  assert.equal(api.benchLampConflict(bench, { x_cm: 190, y_cm: -33 }), true);
  assert.equal(api.benchLampConflict(bench, { x_cm: 191, y_cm: -33 }), false);
  assert.equal(api.benchLampConflict(bench, { x_cm: 190, y_cm: -34 }), false);
  assert.equal(api.benchLampConflict(bench, { x_cm: 190, y_cm: 77 }), true);
  assert.equal(api.benchLampConflict(bench, { x_cm: 190, y_cm: 78 }), false);
  const receipt = await api.makeBenchReceipt(plan, source);
  assert.equal(receipt.storyHash, sha(source));
  assert.equal(receipt.planHash, sha(receipt.bytes));
  assert.deepEqual(api.readBenchDraft(receipt.bytes.buffer, rooms), plan);
  const changed = await api.makeBenchReceipt({ ...plan, tezgah: { ...bench, acilim_cm: 30 } }, source);
  assert.notEqual(changed.planHash, receipt.planHash);
  assert.equal(changed.storyHash, receipt.storyHash);
  assert.throws(() => api.readBenchDraft(file({ ...plan, mekan: "avlu" }), rooms), /atölyeye yerleşmeli/);
  assert.throws(() => api.readBenchDraft(file({ ...plan, mekan: "olmayan" }), rooms), /atölyeye yerleşmeli/);
  const differentStory = JSON.parse(new TextDecoder().decode(source));
  differentStory.locations.find(room => room.id === "atolye").kind = "roof";
  assert.deepEqual(api.readBenchRooms(file(differentStory)), []);
  await assert.rejects(api.makeBenchReceipt(plan, file(differentStory)), /atölyeye yerleşmeli/);

  for (const patch of [
    { id: "onarim\n" }, { id: "A" }, { x_cm: 54 }, { x_cm: 171 }, { y_cm: 9 }, { y_cm: 66 },
    { genislik_cm: 99 }, { genislik_cm: 141 }, { cekmece_sayisi: 4 }, { cekmece_sayisi: 1 },
    { acilim_cm: 17 }, { acilim_cm: 31 }, { acilim_cm: 29.5 }, { acilim_cm: true },
    { renk: "constructor" }, { animasyon: [0, 18, 21] }, { dosya: "yerel.glb" },
  ]) assert.throws(() => api.readBenchDraft(file({ ...plan, tezgah: { ...bench, ...patch } }), rooms), JSON.stringify(patch));
  const duplicate = JSON.stringify(plan).replace('"acilim_cm":26', '"acilim_cm":26,"\\u0061cilim_cm":26');
  assert.throws(() => api.readBenchDraft(file(duplicate), rooms), /yinelenen/);
  assert.throws(() => api.readBenchDraft(new ArrayBuffer(api.BENCH_LIMIT + 1), rooms), /boyut/);
});
