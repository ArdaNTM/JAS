import test from "node:test";
import assert from "node:assert/strict";
import { createReplyContextClaims, createVoiceContextFence, pruneIncompleteVoicePair, observeLiveReplyContext, pairedConversationHistory } from "../src/voice/replyContextClaims.ts";

test("playback claims survive scheduling, close naturally and retire only once", () => {
  const claims = createReplyContextClaims();
  const outcome = [];
  assert.equal(claims.add("finished", why => outcome.push(["finished",why])),true);
  assert.equal(claims.add("cut", why => outcome.push(["cut",why])),true);
  assert.equal(claims.add("missing", why => outcome.push(["missing",why])),true);
  assert.equal(claims.add("cut", assert.fail),false);
  claims.playbackEnded("finished");
  claims.retire("finished","cut");
  claims.retire("cut","cut");
  claims.retire("cut","unavailable");
  claims.clear("unavailable");
  claims.clear("cut");
  assert.deepEqual(outcome,[["finished","ended"],["cut","cut"],["missing","unavailable"]]);
});

test("early progress needs both the exact HTTP acknowledgement and a natural end for context", () => {
  const claims = createReplyContextClaims();
  const outcome = [];
  for (const id of ["ended-first", "ack-first", "no-ack", "cut-while-waiting"]) {
    assert.equal(claims.add(id, result => outcome.push([id, result]), true), true);
  }
  claims.playbackEnded("ended-first");
  claims.playbackEnded("ended-first");
  claims.acknowledge("ack-first");
  claims.playbackEnded("no-ack");
  claims.playbackEnded("cut-while-waiting");
  claims.acknowledge("wrong-ticket");
  assert.deepEqual(outcome, []);
  claims.acknowledge("ended-first");
  claims.playbackEnded("ack-first");
  claims.retire("no-ack", "unavailable");
  claims.retire("cut-while-waiting", "cut");
  claims.acknowledge("no-ack");
  claims.acknowledge("cut-while-waiting");
  assert.deepEqual(outcome, [
    ["ended-first", "ended"], ["ack-first", "ended"],
    ["no-ack", "unavailable"], ["cut-while-waiting", "cut"],
  ]);
});


test("bounded tickets refuse a new claim rather than untracking in-flight speech", () => {
  const claims = createReplyContextClaims();
  let called = 0;
  for (let id=0; id<32; id++) assert.equal(claims.add(String(id), () => called++),true);
  assert.equal(claims.add("overflow", assert.fail), false);
  claims.playbackEnded("4");
  assert.equal(claims.add("overflow", () => called++),true);
  claims.clear("cut");
  assert.equal(called,33);
});

test("an immediate next request cannot see a retired user's words or unsaid assistant reply", () => {
  const fence = createVoiceContextFence();
  const turns = [
    { id:"earlier-user", role:"user", content:"bu kalsın", conversationReplyId:"earlier" },
    { id:"earlier", role:"assistant", content:"tamamlandı", conversationReplyId:"earlier" },
    { id:"directed", role:"user", content:"sesli özel", conversationReplyId:"cut", acousticSessionId:"xyz" },
    { id:"cut", role:"assistant", content:"söylenmemiş ayrıntı", conversationReplyId:"cut", acousticSessionId:"xyz" },
    { id:"another", role:"assistant", content:"sonraki tur", conversationReplyId:"another", acousticSessionId:"xyz" },
    { id:"legacy-user", role:"user", content:"görünür kalabilir", conversationReplyId:"legacy" },
    { id:"legacy", role:"assistant", content:"henüz ulaşmayan", conversationReplyId:"legacy" },
  ];
  assert.equal(fence.retire("cut"),true);
  assert.equal(fence.retire("cut"),false);
  assert.equal(fence.retire("legacy"),true);
  assert.deepEqual(turns.filter(fence.accepts).map(row=>row.content), ["bu kalsın", "tamamlandı", "sonraki tur"]);
  const updated = pruneIncompleteVoicePair(pruneIncompleteVoicePair(turns, "cut", "özel kalır"), "legacy", "Sesli yanıt kesildi.");
  assert.equal(updated.some(row => row.conversationReplyId === "cut"), false);
  assert.equal(updated.find(row => row.id === "legacy").content, "Sesli yanıt kesildi.");
  assert.equal(updated.find(row => row.id === "legacy-user").content, "görünür kalabilir");
  for (let index=0;index<81;index++) fence.retire("next"+index);
  assert.deepEqual(updated.filter(fence.accepts).map(row=>row.content), ["bu kalsın", "tamamlandı", "sonraki tur"]);
});


test("two clips and a text terminal are required in either settlement order", () => {
  for (const beforeTerminal of [true,false]) {
    const outcomes = [];
    const scope = observeLiveReplyContext(spoken => outcomes.push(spoken), reason => outcomes.push(reason));
    const a = scope.reserve("İlk bölüm."), b = scope.reserve("Son bölüm.");
    a("ended");
    assert.deepEqual(outcomes, []);
    if (beforeTerminal) b("ended");
    assert.deepEqual(outcomes, []);
    scope.completeText();
    if (!beforeTerminal) {
      assert.deepEqual(outcomes, []);
      b("ended");
    }
    scope.abandon("cut");
    b("ended");
    assert.deepEqual(outcomes, ["İlk bölüm. Son bölüm."]);
  }
});

test("incomplete or empty sound never admits the text even after a valid terminal", () => {
  for (const reason of ["cut","unavailable"]) {
    const outcomes = [];
    const scope = observeLiveReplyContext(() => assert.fail("must not admit"), result => outcomes.push(result));
    const first = scope.reserve("İlk bölüm."), second = scope.reserve("Son bölüm.");
    scope.completeText();
    first(reason);
    second("ended");
    first("ended");
    assert.deepEqual(outcomes, [reason]);
  }
  const muted = observeLiveReplyContext(() => assert.fail("empty playback"), result => assert.equal(result,"unavailable"));
  muted.completeText();
});

test("a live pair is initially ineligible but can stream into its private draft", () => {
  const fence = createVoiceContextFence();
  const turn = { id:"x", role:"assistant", content:"sesli taslak", conversationReplyId:"x", voiceContext:"pending" };
  assert.equal(fence.acceptsDelta(turn), true);
  assert.equal(fence.accepts(turn), false);
  assert.equal(fence.admit("x","Okunmuş."), true);
  assert.equal(fence.accepts(turn), true);
  assert.equal(fence.retire("x"), true);
  assert.equal(fence.admit("x","Okunmuş."), false);
  assert.equal(fence.acceptsDelta(turn), false);
  assert.equal(fence.accepts(turn), false);
});


function pair(key, session, user="soru "+key, assistant="yanıt "+key) {
  return [
    { id:key+"-user", role:"user", content:user, conversation:true, conversationReplyId:key, acousticSessionId:session },
    { id:key, role:"assistant", content:assistant, conversation:true, conversationReplyId:key, acousticSessionId:session },
  ];
}
test("history window admits only complete, in-order pairs from the exact selected session", () => {
  const native = Array.from({length:6}, (_, i) => pair("s"+i,"here")).flat();
  const out = pairedConversationHistory([
    pair("old","here")[1], ...pair("written"), ...native, ...pair("other","away"),
    ...pair("blank","here","son kullanıcı cümlesi",""), pair("dangling","here")[0],
  ], "here", () => true);
  assert.deepEqual(out.map(row=>row.content), native.slice(-8).map(row=>row.content));
  assert.deepEqual(out.map(row=>row.role), ["user","assistant","user","assistant","user","assistant","user","assistant"]);
  assert.deepEqual(out.flatMap(Object.keys), out.flatMap(() => ["role","content"]));
});

test("incomplete or duplicated evidence cannot loan either half to a different prompt", () => {
  const healthy = pair("old",undefined,"kalsın","tamam");
  const retired = pair("retired",undefined);
  retired[1].excludedFromContext = true;
  const duplicate = pair("duplicate",undefined);
  const fraction = pair("moved",undefined);
  fraction.reverse();
  const fence = createVoiceContextFence();
  assert.deepEqual(pairedConversationHistory([
    ...fraction, ...healthy, ...duplicate, {...duplicate[0]}, ...retired, ...pair("foreign","another"),
  ], null, fence.accepts), healthy.map(({role,content})=>({role,content})));
});

test("a legacy visible voice pair is provisional even when both chat rows already contain text", () => {
  const pairRows = pair("voice",undefined).map(row=>({...row,voiceContext:"pending"}));
  const fence = createVoiceContextFence();
  assert.deepEqual(pairedConversationHistory(pairRows,null,fence.accepts), []);
  fence.admit("voice","Okunmuş cümle.");
  assert.deepEqual(pairedConversationHistory(pairRows,null,fence.accepts), pairRows.map(({role,content})=>({role,content})));
  fence.retire("voice");
  assert.deepEqual(pairedConversationHistory(pairRows,null,fence.accepts), []);
});


test("verified context uses only what was selected for speech, including during the React commit fence", () => {
  const fence = createVoiceContextFence();
  const source = pair("voice","this-session","Nasılsın?","İyiyim. ✨ [sunucu ayrıntısı](https://ornek.test)").map(row => ({
    ...row, voiceContext: "pending",
  }));
  assert.deepEqual(pairedConversationHistory(source,"this-session",fence.accepts,fence.contextText), []);
  fence.admit("voice","İyiyim.");
  assert.deepEqual(pairedConversationHistory(source,"this-session",fence.accepts,fence.contextText), [
    {role:"user",content:"Nasılsın?"},{role:"assistant",content:"İyiyim."},
  ]);
  assert.match(source[1].content,/sunucu ayrıntısı/, "display is not rewritten as a side effect");
});


test("projection cache is transient across a rendered commit or retired voice session", () => {
  const fence = createVoiceContextFence();
  const assistant = { role:"assistant", id:"voice", conversationReplyId:"voice", voiceContext:"pending", content:"ham" };
  fence.admit("voice","Okunan.");
  assert.equal(fence.contextText(assistant),"Okunan.");
  const rendered = { ...assistant, voiceContext:"ready", voiceContextText:"Okunan." };
  fence.releaseRenderedAdmissions([rendered]);
  assert.equal(fence.contextText(assistant),"");
  assert.equal(fence.contextText(rendered),"Okunan.");
  fence.admit("other","Özel.");
  fence.clearAdmissionPreviews();
  assert.equal(fence.contextText({ ...assistant, id:"other", conversationReplyId:"other" }),"");
});

test("completed playback claims export exact clips, not model text and never a capped prefix for replay", () => {
  for (const [parts, replayable] of [
    [["Günaydın", "Sana kısa bir örnek verebilirim."], true],
    [[...Array(10).fill("a".repeat(400))], false],
    [[...Array(13).fill("Kısa.")], false],
    [["a".repeat(421)], false],
    [[" Sondaki boşluk ayrı. "], false],
  ]) {
    const accepted = [];
    const scope = observeLiveReplyContext((spoken, clips) => accepted.push({ spoken, clips }), assert.fail);
    const claims = parts.map(segment => scope.reserve(segment));
    scope.completeText();
    for (const claim of claims.slice(1).reverse()) claim("ended");
    assert.deepEqual(accepted, []);
    claims[0]("ended");
    assert.equal(accepted.length, 1);
    assert.deepEqual(accepted[0].clips, replayable ? parts : null);
    assert.ok(accepted[0].spoken.length <= 4000);
    if (replayable) assert.ok(Object.isFrozen(accepted[0].clips));
  }
});
