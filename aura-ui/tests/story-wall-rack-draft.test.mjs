import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const fixture = new URL("../../core/tests/fixtures/son-seferin-isigi.json", import.meta.url);
const file = obj => new TextEncoder().encode(typeof obj === "string" ? obj : JSON.stringify(obj)).buffer;
const sha = data => createHash("sha256").update(new Uint8Array(data)).digest("hex");

test("workshop rack binds exact story and ordered module geometry but not transient positions", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyWallRackDraft.ts");
  const { readBenchRooms } = await server.ssrLoadModule("/src/spatial/storyBenchDraft.ts");
  const source = new Uint8Array(await readFile(fixture)).buffer;
  const rooms = readBenchRooms(source);
  const plan = api.newWallRackDraft("atolye");
  const patch = props => ({ ...plan, raf: { ...plan.raf, ...props } });
  assert.deepEqual(rooms.map(room => room.id), ["atolye"]);
  assert.deepEqual(api.readWallRack(file(plan), rooms), plan);

  const changedStory = JSON.parse(new TextDecoder().decode(source));
  changedStory.locations.find(room => room.id === "atolye").kind = "roof";
  await assert.rejects(api.makeWallRackReceipt(plan, file(changedStory)), /atölyeye yerleşmeli/);
  const receipt = await api.makeWallRackReceipt(plan, source);
  assert.equal(receipt.storyHash, sha(source));
  assert.equal(receipt.planHash, sha(receipt.bytes));
  assert.deepEqual(api.readWallRack(receipt.bytes.buffer, rooms), plan);
  assert.equal(new TextDecoder().decode(receipt.bytes), JSON.stringify(plan, null, 2) + "\n");
  const moved = patch({ moduller: api.moveRackModule(plan.raf.moduller, 0, 1) });
  const movedReceipt = await api.makeWallRackReceipt(moved, source);
  assert.deepEqual(moved.raf.moduller, ["dosya", "saklama", "acik"]);
  assert.notEqual(movedReceipt.planHash, receipt.planHash);
  assert.equal(movedReceipt.storyHash, receipt.storyHash);
  assert.equal(api.moveRackModule(plan.raf.moduller, 0, -1), plan.raf.moduller);
  assert.equal(api.moveRackModule(plan.raf.moduller, 3, -1), plan.raf.moduller);

  const dims = api.rackDimensions(plan.raf);
  assert.equal(dims.left, -228);
  assert.equal(dims.right, -66);
  assert.equal(dims.bottom, 130);
  assert.equal(dims.top, 215.5);
  assert.equal(dims.wall - dims.front, 32);
  assert.equal(dims.moduleWidth * 3 + 9.2, 162);
  assert.deepEqual(api.rackBinTravel(plan.raf, [5.5, 7, 18]), [6, 0, 0]);
  const twice = patch({ moduller: ["saklama", "saklama"], renk: "ceviz" });
  assert.deepEqual(api.rackBinTravel(twice.raf, [19, 3]), [18, 3]);
  assert.deepEqual(api.rackBinTravel(twice.raf, [NaN, -4]), [0, 0]);
  const twin = await api.makeWallRackReceipt(twice, source);
  assert.deepEqual(api.readWallRack(twin.bytes.buffer, rooms), twice);

  for (const boundary of [
    { x_cm: -160, genislik_cm: 135, alt_cm: 145, moduller: ["acik", "saklama"] },
    { x_cm: -115, genislik_cm: 180, alt_cm: 120, renk: "grafit", moduller: ["dosya", "saklama", "do" + "sya"] },
  ]) assert.deepEqual(api.readWallRack(file(patch(boundary)), rooms), patch(boundary));

  for (const invalid of [
    { x_cm: -161 }, { x_cm: -114 }, { x_cm: -143.5 }, { x_cm: "-147" }, { genislik_cm: true },
    { genislik_cm: 134 }, { genislik_cm: 181 }, { alt_cm: 119 }, { alt_cm: 146 },
    { renk: "constructor" }, { id: "raf\n" }, { id: "Raf" }, { id: "x".repeat(25) },
    { moduller: ["dosya", "acik"] }, { moduller: ["saklama"] }, { moduller: ["saklama", "dosya", "acik", "dosya"] },
    { moduller: ["saklama", "constructor"] }, { moduller: { 0: "saklama", 1: "dosya" } },
    { sahne: "veri://diger.blend" }, { konum: [18] },
  ]) assert.throws(() => api.readWallRack(file(patch(invalid)), rooms), JSON.stringify(invalid));
  assert.throws(() => api.inspectWallRack(patch({ moduller: ["saklama", , "acik"] }), rooms), /iki veya üç/);
  assert.throws(() => api.readWallRack(file({ ...plan, mekan: "avlu" }), rooms), /atölyeye yerleşmeli/);
  assert.throws(() => api.readWallRack(file({ ...plan, surum: 2 }), rooms), /sürüm/);
  assert.throws(() => api.readWallRack(file(JSON.stringify(plan).replace('"alt_cm":130', '"alt_cm":130,"\\u0061lt_cm":130')), rooms), /yinelenen/);
  assert.throws(() => api.readWallRack(new ArrayBuffer(api.WALL_RACK_LIMIT + 1), rooms), /boyut/);
});
