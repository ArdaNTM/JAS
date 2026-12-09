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

test("authored guide choices bind exact source, never leak a clue from the wrong answer and preserve legacy bytes", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/spatial/storyQuestRoute.ts");
  const source = new Uint8Array(await readFile(fixture)).buffer;
  const story = api.readQuestStory(source);
  const old = {
    surum: 2, ad: "Yönünü bul", oyuncu: "jale", adimlar: [
      { mekan: "avlu", hedef: "Duru’ya uğra.", ipucu: "Açık mavi işarete bak.", karakter: "duru" },
      { mekan: "atolye", hedef: "Notu teslim et.", ipucu: "Zarfı kapat.", karakter: null },
    ],
  };
  const draft = { soru: "  Hangi işaret eksik?  ", secenekler: [" Yeşil ", " Mavi "], dogru: 1, yanit: "  Kaydı masaya bırak. " };
  const accepted = { soru: "Hangi işaret eksik?", secenekler: ["Yeşil", "Mavi"], dogru: 1, yanit: "Kaydı masaya bırak." };
  const v3 = api.updateQuestStep(old, 0, { sohbet: draft });
  const expected = { ...old, surum: 3, adimlar: [{ ...old.adimlar[0], sohbet: accepted }, { ...old.adimlar[1], sohbet: null }] };
  assert.deepEqual(api.readQuestRoute(file(v3), story), expected);
  const first = await api.makeQuestReceipt(v3, source);
  assert.equal(first.routeHash, sha(first.bytes));
  assert.equal(first.storyHash, sha(source));
  assert.equal(new TextDecoder().decode(first.bytes), JSON.stringify(expected, null, 2) + "\n");
  const alternateSource = new TextEncoder().encode(new TextDecoder().decode(source) + " ").buffer;
  const second = await api.makeQuestReceipt(v3, alternateSource);
  assert.equal(second.routeHash, first.routeHash);
  assert.notEqual(second.storyHash, first.storyHash);
  assert.notEqual((await api.makeQuestReceipt(api.updateQuestStep(v3, 0, { sohbet: { ...accepted, dogru: 0 } }), source)).routeHash, first.routeHash);
  assert.deepEqual(api.chooseQuestPlayer(v3, story, "ipek").adimlar, v3.adimlar);
  assert.throws(() => api.chooseQuestPlayer(v3, story, null), /önce rehber konuşmalarını kaldır/);
  assert.throws(() => api.chooseQuestPlayer(v3, story, "duru"), /aynı rotada rehber/);

  const strip = api.updateQuestStep(v3, 0, { sohbet: null });
  assert.deepEqual(strip, old);
  assert.deepEqual(await api.makeQuestReceipt(strip, source), await api.makeQuestReceipt(old, source));
  assert.equal(api.updateQuestStep(v3, 0, { karakter: null }).surum, 2);
  assert.equal(api.updateQuestStep(v3, 0, { karakter: "other" }).adimlar[0].sohbet, undefined);
  const reverse = api.moveQuestStep(v3, 0, 1);
  assert.equal(reverse.adimlar[1].sohbet, draft);
  const extended = api.amendQuestSteps(v3, [...v3.adimlar, api.emptyQuestStep("cati")]);
  assert.equal(extended.adimlar[2].sohbet, null);
  const imported = api.inspectQuestRoute(expected, story);
  assert.deepEqual(api.amendQuestSteps(imported, imported.adimlar.slice(1)), { ...old, adimlar: old.adimlar.slice(1) });
  assert.deepEqual(api.amendQuestSteps(old, [{ ...old.adimlar[0], karakter: null, sohbet: draft }, old.adimlar[1]]),
    { ...old, adimlar: [{ ...old.adimlar[0], karakter: null }, old.adimlar[1]] });

  const withDialogue = sohbet => ({ ...expected, adimlar: [{ ...expected.adimlar[0], sohbet }, expected.adimlar[1]] });
  for (const [invalid, detail] of [
    [withDialogue({ ...accepted, soru: "" }), /sorusu/],
    [withDialogue({ ...accepted, soru: "A".repeat(141) }), /sorusu/],
    [withDialogue({ ...accepted, yanit: "a\u202Eb" }), /rehber yanıtı/],
    [withDialogue({ ...accepted, secenekler: ["çok uzun".repeat(30), "Mavi"] }), /birinci cevap/],
    [withDialogue({ ...accepted, secenekler: ["Yok"] }), /iki cevap seçeneği ekle/],
    [withDialogue({ ...accepted, secenekler: ["Mavi", "  MAVİ "] }), /farklı/],
    [withDialogue({ ...accepted, secenekler: ["ışık", "IŞIK"] }), /farklı/],
    [withDialogue({ ...accepted, secenekler: ["Yeşil", "Yes\u0327il"] }), /farklı/],
    [withDialogue({ ...accepted, dogru: true }), /doğru cevabı seç/],
    [withDialogue({ ...accepted, dogru: "1" }), /doğru cevabı seç/],
    [withDialogue({ ...accepted, dogru: 2 }), /doğru cevabı seç/],
    [withDialogue({ ...accepted, betik: "next()" }), /eksik alan/],
    [withDialogue(null), /en az bir rehber/],
    [{ ...expected, surum: 2 }, /eksik alan/],
    [{ ...expected, adimlar: [{ ...expected.adimlar[0], karakter: null }, expected.adimlar[1]] }, /rehber seç/],
    [{ ...expected, adimlar: [expected.adimlar[0], old.adimlar[1]] }, /eksik alan/],
  ]) assert.throws(() => api.readQuestRoute(file(invalid), story), detail);
  const injected = JSON.stringify(expected).replace('"dogru":1','"dogru":1,"d\\u006fgru":0');
  assert.throws(() => api.readQuestRoute(file(injected), story), /yinelenen/);
  assert.equal(api.readQuestRoute(file(withDialogue({ ...accepted, secenekler: ["  Sıcak ", "Sicat"] })), story).adimlar[0].sohbet.secenekler[0], "Sıcak");

  const turn = (state, event) => api.questDialoguePreview(state, event, expected);
  assert.equal(turn(api.CLOSED_QUEST_PREVIEW, "answer-second"), api.CLOSED_QUEST_PREVIEW);
  const start = turn(api.CLOSED_QUEST_PREVIEW, "open");
  assert.equal(turn(start, "next"), start);
  assert.equal(turn(start, "clue"), start);
  const wrong = turn(start, "answer-first");
  assert.deepEqual(wrong, { phase: "retry", index: 0 });
  assert.equal(turn(wrong, "next"), wrong);
  assert.equal(turn(wrong, "clue"), wrong);
  const right = turn(wrong, "answer-second");
  assert.deepEqual(right, { phase: "clue", index: 0 });
  assert.equal(turn(right, "answer-first"), right);
  const secondStop = turn(right, "next");
  assert.deepEqual(secondStop, { phase: "inspect", index: 1 });
  assert.equal(turn(secondStop, "answer-second"), secondStop);
  assert.deepEqual(turn(turn(secondStop, "clue"), "next"), { phase: "done", index: 1 });
  assert.equal(turn(wrong, "close"), api.CLOSED_QUEST_PREVIEW);
  assert.deepEqual(turn(right, "open"), start);
  assert.equal((await api.makeQuestReceipt(expected, source)).routeHash, first.routeHash);
});
