import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const fixture = new URL("../../core/tests/fixtures/son-seferin-isigi.json", import.meta.url);
const file = obj => new TextEncoder().encode(typeof obj === "string" ? obj : JSON.stringify(obj)).buffer;
const sha = bytes => createHash("sha256").update(new Uint8Array(bytes)).digest("hex");

test("quest order, known story membership and clue progression survive independent browser authoring", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyQuestRoute.ts");
  const source = new Uint8Array(await readFile(fixture)).buffer;
  const story = api.readQuestStory(source);
  const original = {
    surum: 1, ad: "Son işaretlerin izi",
    adimlar: [
      { mekan: "avlu", hedef: "Duru ile ilk kaydı karşılaştır.", ipucu: "Panodaki üç kısa çizgi…", karakter: "duru" },
      { mekan: "atolye", hedef: "Atölyedeki çizimleri incele.", ipucu: "Eski defterdeki sıra terası gösteriyor.", karakter: null },
      { mekan: "cati", hedef: "Çatıdaki ışığa doğru ilerle.", ipucu: "Kayıt, gözlem noktasında sona eriyor.", karakter: null },
    ],
  };
  assert.deepEqual(story.rooms.map(room => room.id), ["avlu", "atolye", "cati"]);
  assert.ok(story.rooms[0].actors.some(actor => actor.id === "duru"));
  assert.ok(!story.rooms[1].actors.some(actor => actor.id === "duru"));
  assert.deepEqual(api.seedQuest(story).adimlar.map(step => step.mekan), ["avlu", "atolye"]);
  assert.deepEqual(api.readQuestRoute(file(original), story), original);
  assert.throws(() => api.inspectQuestRoute(api.seedQuest(story), story), /Rota adı/);
  const receipt = await api.makeQuestReceipt(original, source);
  assert.equal(receipt.storyHash, sha(source));
  assert.equal(receipt.routeHash, sha(receipt.bytes));
  assert.equal(new TextDecoder().decode(receipt.bytes), JSON.stringify(original, null, 2) + "\n");
  const reordered = api.moveQuestStep(original, 1, -1);
  assert.deepEqual(reordered.adimlar.map(row => row.mekan), ["atolye", "avlu", "cati"]);
  assert.equal(reordered.adimlar[1].karakter, "duru");
  assert.notEqual((await api.makeQuestReceipt(reordered, source)).routeHash, receipt.routeHash);
  assert.equal(api.moveQuestStep(original, 0, -1), original);
  assert.equal(api.moveQuestStep(original, 1.5, 1), original);
  assert.deepEqual(api.eligibleQuestRooms(original, story, 0).map(row => row.id), ["avlu"]);
  const shortened = { ...original, adimlar: original.adimlar.slice(0, 2) };
  assert.deepEqual(api.eligibleQuestRooms(shortened, story).map(row => row.id), ["cati"]);
  assert.equal(api.changeQuestRoom(original.adimlar[0], story.rooms[2]).karakter, null);
  assert.equal(api.changeQuestRoom(original.adimlar[0], story.rooms[0]).karakter, "duru");
  const spaced = { ...original, ad: "  Son işaretlerin izi   " };
  assert.deepEqual(api.readQuestRoute(file(spaced), story), original);
  assert.deepEqual(api.readQuestRoute(file(shortened), story), shortened);

  const patchFirst = patch => ({ ...original, adimlar: [{ ...original.adimlar[0], ...patch }, ...original.adimlar.slice(1)] });
  for (const invalid of [
    { ...original, surum: 2 }, { ...original, ad: "x".repeat(65) },
    { ...original, adimlar: [original.adimlar[0]] }, { ...original, adimlar: [...original.adimlar, original.adimlar[0]] },
    patchFirst({ mekan: "atolye" }), patchFirst({ mekan: "yok" }), patchFirst({ karakter: "yok" }),
    patchFirst({ karakter: 7 }), patchFirst({ hedef: "x".repeat(141) }), patchFirst({ ipucu: "x".repeat(201) }),
    patchFirst({ hedef: "yerel\nbetik" }), patchFirst({ ipucu: "a\u202Eb" }), patchFirst({ ipucu: "" }),
    patchFirst({ betik: "goster" }), patchFirst({ karakter: undefined }),
  ]) assert.throws(() => api.readQuestRoute(file(invalid), story), JSON.stringify(invalid));
  assert.throws(() => api.readQuestRoute(file(JSON.stringify(original).replace('"surum":1','"surum":1,"\\u0073urum":1')), story), /yinelenen/);
  assert.throws(() => api.readQuestRoute(new ArrayBuffer(api.QUEST_LIMIT + 1), story), /boyut/);

  const candidates = api.questPlayerChoices(original, story);
  assert.equal(candidates.length, 10);
  assert.deepEqual(candidates.filter(person => person.guide).map(person => person.id), ["duru"]);
  assert.deepEqual(api.findQuestPlayer(story.rooms, "jale"), {
    id: "jale", name: "Jale Tan", homeId: "avlu", homeName: story.rooms[0].name,
  });
  const playable = api.chooseQuestPlayer(original, story, "jale");
  const expectedPlayable = { surum: 2, ad: original.ad, oyuncu: "jale", adimlar: original.adimlar };
  assert.deepEqual(playable, expectedPlayable);
  assert.deepEqual(api.readQuestRoute(file(playable), story), expectedPlayable);
  assert.equal(api.chooseQuestPlayer(playable, story, "jale"), playable);
  assert.equal(api.chooseQuestPlayer(original, story, null), original);
  assert.equal(api.questGuideChoices(original, story.rooms[0]), story.rooms[0].actors);
  assert.equal(api.questGuideChoices(playable, story.rooms[0]).some(actor => actor.id === "jale"), false);
  assert.equal(api.questGuideChoices(playable, story.rooms[0]).some(actor => actor.id === "duru"), true);
  assert.deepEqual(api.questGuideChoices(playable, story.rooms[1]), story.rooms[1].actors);
  assert.deepEqual(api.moveQuestStep(playable, 0, 1).oyuncu, "jale");
  const playableReceipt = await api.makeQuestReceipt(playable, source);
  assert.equal(playableReceipt.storyHash, receipt.storyHash);
  assert.equal(playableReceipt.routeHash, sha(playableReceipt.bytes));
  assert.notEqual(playableReceipt.routeHash, receipt.routeHash);
  assert.equal(new TextDecoder().decode(playableReceipt.bytes), JSON.stringify(expectedPlayable, null, 2) + "\n");
  assert.deepEqual(await api.makeQuestReceipt(api.chooseQuestPlayer(playable, story, null), source), receipt);
  for (const bad of [null, 1, true, "", "olmayan", "  jale  ", "jále", "constructor"]) {
    assert.throws(() => api.readQuestRoute(file({ ...playable, oyuncu: bad }), story), /bu öyküde var olan/);
  }
  for (const value of [
    { ...playable, oyuncu: "duru" },
    { ...playable, adimlar: [{ ...playable.adimlar[0], karakter: "jale" }, ...playable.adimlar.slice(1)] },
  ]) assert.throws(() => api.readQuestRoute(file(value), story), /aynı rotada rehber/);
  assert.throws(() => api.chooseQuestPlayer(original, story, "duru"), /aynı rotada rehber/);
  assert.throws(() => api.readQuestRoute(file({ ...original, oyuncu: "jale" }), story), /eksik alan/);
  assert.throws(() => api.readQuestRoute(file({ ...original, surum: 2 }), story), /eksik alan/);
  assert.throws(() => api.chooseQuestPlayer(original, story, "unrelated"), /bu öyküde var olan/);
  const tampered = JSON.stringify(playable).replace('"oyuncu":"jale"', '"oyuncu":"jale","\\u006fyuncu":"duru"');
  assert.throws(() => api.readQuestRoute(file(tampered), story), /yinelenen/);

  const turn = api.questPreviewTurn;
  const start = turn(api.CLOSED_QUEST_PREVIEW, "open", 3);
  assert.deepEqual(start, { phase: "inspect", index: 0 });
  assert.equal(turn(start, "next", 3), start, "next is gated by this stop's clue");
  const first = turn(start, "clue", 3);
  assert.deepEqual(first, { phase: "clue", index: 0 });
  let current = turn(first, "next", 3);
  assert.deepEqual(current, { phase: "inspect", index: 1 });
  for (let i = 1; i < 3; i++) current = turn(turn(current, "clue", 3), "next", 3);
  assert.deepEqual(current, { phase: "done", index: 2 });
  assert.deepEqual(turn(current, "open", 3), start);
  assert.equal(turn(current, "close", 3), api.CLOSED_QUEST_PREVIEW);
  assert.equal(turn(current, "next", 1), api.CLOSED_QUEST_PREVIEW);
  assert.equal((await api.makeQuestReceipt(original, source)).routeHash, receipt.routeHash, "preview never writes route state");
});
