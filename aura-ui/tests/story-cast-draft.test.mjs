import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const fixture = new URL("../../core/tests/fixtures/son-seferin-isigi.json", import.meta.url);
const file = obj => new TextEncoder().encode(typeof obj === "string" ? obj : JSON.stringify(obj)).buffer;
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("ten-character story authoring only releases a reviewable canonical draft with intact story links", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyCastDraft.ts");
  const source = new Uint8Array(await readFile(fixture)).buffer;
  const plan = api.readStoryCast(source);
  const primary = plan.characters[0];
  const origin = plan.locations.find(room => room.id === primary.location);
  const other = plan.locations.find(room => room.id !== origin.id);
  const props = plan.characters.map(actor => actor.prop);
  const originalCounts = api.castRoomCounts(plan);
  assert.equal(plan.characters.length, 10);
  assert.equal(plan.locations.length, 3);
  assert.ok(originalCounts.get(origin.id) > 1, "sample plan must stay valid after the first character moves");
  assert.deepEqual(api.castChanges(plan, plan), { story: false, rooms: [], actors: [] });

  const brief = "  Bulutların üzerinde bir bahçe.\r\n\tÖzgün bir masal.  ";
  const prepared = await api.makeBriefReceipt(brief);
  assert.equal(prepared.text, "Bulutların üzerinde bir bahçe. Özgün bir masal.");
  assert.equal(new TextDecoder().decode(prepared.bytes), "Bulutların üzerinde bir bahçe.\n\tÖzgün bir masal.\n");
  assert.equal(prepared.sourceHash, sha(prepared.bytes));
  assert.equal(api.makeStoryBrief("🌿".repeat(480)).text, "🌿".repeat(480));
  for (const invalid of ["\n", "a".repeat(481), "a" + "\n".repeat(8190) + "b", "Öy\x00kü", "a\u200Fb", "a\uD800"]) {
    assert.throws(() => api.makeStoryBrief(invalid));
  }

  const moved = api.reviseCastActor(plan, primary.id, {
    role: "Bahçe ışıklarını onarır", location: other.id, height: 1.99, arms: .32, shoulders: .27,
  });
  const changed = api.reviseCastRoom(moved, other.id, { hook: "Bulut bahçesinin ışıkları birden parlar." });
  const updated = { ...changed, title: "Bulut Bahçesinin Işıkları" };
  assert.deepEqual(api.castChanges(updated, plan), { story: true, rooms: [other.id], actors: [primary.id] });
  assert.equal(api.castRoomCounts(updated).get(other.id), originalCounts.get(other.id) + 1);
  assert.equal(plan.characters[0], primary);
  assert.equal(updated.characters[1], plan.characters[1]);
  assert.deepEqual(updated.characters.map(actor => actor.prop), props);
  assert.equal(api.reviseCastActor(updated, "missing", { name: "Yok" }), updated);
  assert.equal(api.reviseCastRoom(updated, "missing", { label: "Yok" }), updated);
  const receipt = await api.makeCastReceipt(updated);
  assert.equal(receipt.projectHash, sha(receipt.bytes));
  assert.deepEqual(api.readStoryCast(receipt.bytes.buffer), updated);

  const firstPatch = patch => ({ ...updated, characters: [{ ...updated.characters[0], ...patch }, ...updated.characters.slice(1)] });
  for (const patch of [
    { name: plan.characters[1].name.toLocaleUpperCase("tr-TR") }, { id: plan.characters[1].id },
    { goal: plan.characters[1].goal.replace(/ /g, "   ").toLocaleUpperCase("tr-TR") },
    { id: "Karakter" }, { id: "bad\n" }, { prop: "constructor" }, { height: Infinity }, { shoulders: "0.29" },
    { arms: .45 }, { location: "olmayan" }, { goal: "x".repeat(181) }, { command: "bir şey çalıştır" },
  ]) assert.throws(() => api.readStoryCast(file(firstPatch(patch))), JSON.stringify(patch));
  assert.equal(api.readStoryCast(file({ ...updated, characters: updated.characters.slice(0, -1) })).characters.length, 9);
  assert.throws(() => api.readStoryCast(file({ ...updated, locations: [updated.locations[0]] })), /var olan bir mekâna/);
  const duplicateRoom = { ...updated, locations: [{ ...updated.locations[0], label: updated.locations[1].label }, ...updated.locations.slice(1)] };
  assert.throws(() => api.readStoryCast(file(duplicateRoom)), /Mekân adları birbirinden farklı olmalı/);
  const emptyRoom = { ...updated, characters: updated.characters.map(actor => ({ ...actor, location: origin.id })) };
  await assert.rejects(api.makeCastReceipt(emptyRoom), /en az bir karakter/);
  assert.throws(() => api.readStoryCast(file(JSON.stringify(updated).replace('"title":', '"\\u0074itle":"yeni","title":'))), /yinelenen/);
});

test("owner-selected count and large local cast preserve all identities, locations and approved bytes", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyCastDraft.ts");
  const source = api.readStoryCast(new Uint8Array(await readFile(fixture)).buffer);
  const extended = size => ({
    ...source,
    characters: Array.from({ length: size }, (_, i) => {
      if (i < source.characters.length) return source.characters[i];
      const index = i + 1;
      return { ...source.characters[i % 10], id: `gezgin-${index}`, name: `Gezgin ${index}`,
        role: `Çırak ${index}`, goal: `Öyküde ${index}. parçanın izini sür.` };
    }),
  });
  const receipts = [];
  for (const size of [20, 25]) {
    const plan = extended(size);
    const receipt = await api.makeCastReceipt(plan);
    receipts.push(receipt);
    assert.deepEqual(api.readStoryCast(receipt.bytes.buffer).characters, plan.characters);
    assert.equal([...api.castRoomCounts(plan).values()].reduce((a, b) => a + b, 0), size);
    assert.equal(sha(receipt.bytes), receipt.projectHash);
    assert.notEqual((await api.makeCastReceipt(api.reviseCastActor(plan, plan.characters.at(-1).id, { role: "Usta" }))).projectHash, receipt.projectHash);
    const approval = await api.makeBriefReceipt(source.premise, size);
    assert.equal(approval.count, size);
    assert.equal(approval.sourceHash, sha(approval.bytes));
  }
  assert.notEqual(receipts[0].projectHash, receipts[1].projectHash);
  assert.throws(() => api.readStoryCast(file(extended(26))), /ayrı üretim paketlerine böl/);
  const one = { ...source, locations: source.locations.slice(0, 1),
    characters: [source.characters.find(actor => actor.location === source.locations[0].id)] };
  assert.deepEqual(api.readStoryCast(file(one)), one);
  for (const invalid of ["", "01", " 20", "20.1", "25\n", "0", "26", "999", "-1", "٢٥"]) {
    assert.throws(() => api.parseStoryCastCount(invalid));
  }
  for (const valid of [1, 10, 20, 25]) assert.equal(api.parseStoryCastCount(String(valid)), valid);
  for (const invalid of [0, 26, 20.1, NaN, Infinity]) {
    await assert.rejects(api.makeBriefReceipt(source.premise, invalid), /karakter sayısı/);
  }
  const last = extended(25);
  last.characters[24] = { ...last.characters[24], id: last.characters[0].id };
  assert.throws(() => api.readStoryCast(file(last)), /kimlikleri yinelenemez/);
});
