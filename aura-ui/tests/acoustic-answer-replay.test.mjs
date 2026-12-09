import test from "node:test";
import assert from "node:assert/strict";
import {
  acceptsScopedAcousticReplay, completeAcousticReplaySegments, createAcousticAnswerReplay,
  isAcousticAnswerReplay, MAX_ACOUSTIC_REPLAY_SEGMENTS, REPLAY_UNAVAILABLE_TEXT,
} from "../src/voice/acousticAnswerReplay.ts";

test("exact Turkish repeat forms only, normal context/quoted/compound directions are not intercepted", () => {
  for (const spoken of [
    "Son yanıtını tekrar et.", "Hey AURA, son cevabını tekrar eder misin?",
    "SON SÖYLEDİĞİNİ TEKRAR ET", "Hey AURA… Son söylediğini tekrar eder misin…",
    "  son  yanıtını   tekrar eder misin? ", "Son cevabını tekrar et",
    "Son yanıtını bir daha söyler misin?", "Hey AURA, son cevabını bir daha söyler misin?",
    "SON SÖYLEDİĞİNİ BİR DAHA SÖYLER MİSİN", "Son yanıtını tekrar söyle.",
    "Hey AURA, son cevabını tekrar söyle.", "Son söylediğini tekrar söyle.",
  ]) assert.equal(isAcousticAnswerReplay(spoken), true, spoken);

  for (const spoken of [
    "", "Hey AURA", "AURA son yanıtını tekrar et", "Tekrar et", "Son yanıtı açıkla",
    "Hey AURA olarak son yanıtını tekrar et", "Ali'ye son yanıtını tekrar et",
    "Son yanıtını tekrar et ve not al", "Son yanıtını tekrar et. Sonra kaydet.",
    "Son yanıtını yeniden yaz", "Bana önceki oturumda ne dediğini tekrar et",
    "“Son yanıtını tekrar et.”", "Bana 'son yanıtını tekrar et' dedi",
    "Son yanıtını tekrar et mi dedim?", "> Son yanıtını tekrar et",
    "“Son yanıtını bir daha söyler misin?”", "Bir daha söyler misin?", "Ne dedin?",
    "Son yanıtını tekrar söyle ve kaydet.", "Bana son cevabını bir daha söyler misin dedi.",
    "Son yanıtını bir daha söyler misin diye sordu", "Son yanıtını bir daha söyler misin? Sonra açıkla.",
    "Dünkü yanıtını tekrar söyle.", "> Son söylediğini tekrar söyle",
    "Son yanıtını\\n tekrar et".replace("\\n", "\n"),
    "Son yanıtını tekrar et\u200d", "Son yanıtını tekrar et" + " ".repeat(85),
  ]) assert.equal(isAcousticAnswerReplay(spoken), false, spoken);
});

test("validate the entire bounded spoken sequence; do not truncate or retain caller-owned arrays", () => {
  const submitted = ["Günaydın", "Bugün önce taslağa dönelim."];
  const ready = completeAcousticReplaySegments(submitted);
  assert.notEqual(ready, submitted);
  assert.ok(Object.isFrozen(ready));
  submitted[0] = "Değişti";
  assert.deepEqual(ready, ["Günaydın", "Bugün önce taslağa dönelim."]);
  for (const bad of [[], [""], [" Son."], ["Son. "], ["a".repeat(421)],
    Array(MAX_ACOUSTIC_REPLAY_SEGMENTS + 1).fill("a"),
    Array(10).fill("a".repeat(400)),
  ]) assert.equal(completeAcousticReplaySegments(bad), null);
  assert.ok(completeAcousticReplaySegments(Array(MAX_ACOUSTIC_REPLAY_SEGMENTS).fill("a")));
  assert.ok(completeAcousticReplaySegments(Array(10).fill("a".repeat(399))));
});

test("replay accepts only the completed, exact current answer for this same acoustic session", () => {
  const memory = createAcousticAnswerReplay();
  const fallback = [REPLAY_UNAVAILABLE_TEXT];
  const answer = ["İlk cümle.", "Son cümle."];
  assert.deepEqual(memory.take("a", null, "r0").segments, fallback);
  memory.begin("a", "m1");
  assert.equal(memory.complete("b", "m1", answer), false);
  assert.equal(memory.complete("a", "m2", answer), false);
  assert.equal(memory.complete("a", "m1", null), false);
  assert.equal(memory.complete("a", "m1", ["x".repeat(421)]), false);
  assert.equal(memory.complete("a", "m1", answer), true);
  assert.equal(memory.complete("a", "m1", ["Geç kalan başka cevap"]), false);
  assert.deepEqual(memory.take("a", "m1", "r1"), { sessionId: "a", replyId: "r1", segments: answer });
  assert.equal(memory.complete("a", "r1", ["Yineleme kaynağı değil."]), false);
  assert.equal(memory.complete("a", "m1", ["Geç kalan asıl cevap"]), false);
  assert.deepEqual(memory.take("a", "r1", "r2").segments, answer);
  assert.deepEqual(memory.take("a", "m1", "r3").segments, fallback, "past owner cannot claim same source");
  assert.deepEqual(memory.take("a", "r2", "r4").segments, fallback, "no stale rollback");
});

test("pending, superseded, typed and other-session answers are no source, even after late settlement", () => {
  const answer = ["Başka bir kişinin yanıtı değil."];
  const fallback = [REPLAY_UNAVAILABLE_TEXT];
  const memory = createAcousticAnswerReplay();
  memory.begin("a", "cut");
  assert.deepEqual(memory.take("a", "cut", "repeat").segments, fallback);
  assert.equal(memory.complete("a", "cut", answer), false);
  memory.begin("a", "older-complete");
  assert.equal(memory.complete("a", "older-complete", answer), true);
  memory.begin("a", "new-incomplete");
  assert.deepEqual(memory.take("a", "new-incomplete", "repeat2").segments, fallback, "not an older answer");
  memory.begin("a", "completed1");
  assert.equal(memory.complete("a", "completed1", answer), true);
  memory.keepOnlySession("a");
  assert.deepEqual(memory.take("a", "completed1", "repeat3").segments, answer);
  memory.keepOnlySession(null);
  assert.deepEqual(memory.take("b", "repeat3", "repeat4").segments, fallback);
  memory.begin("b", "completed2");
  assert.equal(memory.complete("b", "completed2", answer), true);
  memory.begin(null, "unrelated typed");
  assert.deepEqual(memory.take("b", "completed2", "repeat5").segments, fallback);
});

test("dispatch independently requires both current exact ownership and a negotiated acoustic proof", () => {
  const replay = { sessionId: "session", replyId: "r", segments: ["Yanıt."] };
  assert.equal(acceptsScopedAcousticReplay(replay, { sessionId: "session", replyId: "r", confirmed: true }), true);
  for (const invalid of [
    { sessionId: "session", replyId: "other", confirmed: true },
    { sessionId: "other", replyId: "r", confirmed: true },
    { sessionId: "session", replyId: "r", confirmed: false },
    { sessionId: null, replyId: "r", confirmed: true },
    { sessionId: "session", replyId: null, confirmed: true },
  ]) assert.equal(acceptsScopedAcousticReplay(replay, invalid), false);
});
