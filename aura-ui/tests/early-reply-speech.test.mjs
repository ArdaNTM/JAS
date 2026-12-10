import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createServer } from "vite";
import { finishVoiceAtLimit, witnessedAcousticListSpeech } from "../src/voice/replySpeechSelection.mjs";
import * as statuses from "../src/voice/liveVoiceStatus.ts";
import * as replacement from "../src/voice/replacementVoiceTurn.ts";
import { observeLiveReplyContext } from "../src/voice/replyContextClaims.ts";
import { acceptsScopedAcousticReplay } from "../src/voice/acousticAnswerReplay.ts";
import { observeReplyAudioBatch } from "../src/voice/replyAudioDelivery.ts";
import { observeConversationReply } from "../src/voice/conversationReplyTiming.ts";

const source = readFileSync(new URL("../src/AuraJarvisBridge.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const flush = () => new Promise(resolve => setImmediate(resolve));
const mockWindow = () => new EventTarget();

function mount(api, streamSpeech, presentation, win, props, recorder) {
  let cleanup;
  const modules = {
    react: { useRef: current => ({ current }), useEffect: fn => { cleanup = fn(); } },
    "./api/client": api,
    "./voice/liveVoiceStatus": statuses,
    "./voice/replacementVoiceTurn": replacement,
    "./voice/earlyReplySpeech": streamSpeech,
    "./voice/speechPresentation": presentation,
    "./voice/replySpeechSelection.mjs": { finishVoiceAtLimit, witnessedAcousticListSpeech },
    "./voice/conversationReplyTiming": { observeConversationReply },
    "./voice/replyAudioDelivery": { observeReplyAudioBatch },
    "./voice/replyContextClaims": { observeLiveReplyContext },
    "./voice/acousticAnswerReplay": { acceptsScopedAcousticReplay },
    "./voice/orderedAudioPlayback": {
      OrderedAudioPlayback: class {
        async enqueue(_audio, scheduled, _rate, options) {
          if (options.shouldStart()) { recorder.push("scheduled"); scheduled(); }
        }
        cancel() { recorder.push("cancelled"); }
        async close() {}
      },
    },
  };
  const mod = { exports: {} };
  new Function("require", "module", "exports", "window", outputText)(
    id => modules[id], mod, mod.exports, win,
  );
  mod.exports.default(props);
  return cleanup;
}

test("actual bridge streams bounded ordered live speech and never leaks queued audio after interruption", async (t) => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/api/client.ts");
  const early = await server.ssrLoadModule("/src/voice/earlyReplySpeech.ts");
  const presentation = await server.ssrLoadModule("/src/voice/speechPresentation.ts");
  assert.equal(early.firstStreamSpeech("Bak: Dr. "), null);
  assert.equal(early.firstStreamSpeech("Bu değer 3. "), null);
  assert.equal(early.firstStreamSpeech("**Bu bir başlık. "), null);
  assert.equal(early.firstStreamSpeech("Burada bir http://ornek.test. "), null);
  assert.equal(early.firstStreamSpeech("Merhaba!"), null);
  assert.equal(early.firstStreamSpeech("Evet. "), null);
  assert.deepEqual(early.firstStreamSpeech("Evet. ", true), { text: "Evet.", consumed: 6 });
  assert.deepEqual(early.firstStreamSpeech("HAYIR.  ", true), { text: "HAYIR.", consumed: 8 });
  for (const ambiguous of ["Evet.", "Hayır...", "Hayır... ", "S. ", "No. ", "Bu sayı: 3. ", "Evet.4", "**Evet. "]) {
    assert.equal(early.firstStreamSpeech(ambiguous, true), null, ambiguous);
  }
  assert.equal(presentation.normalizeSpeechText("Harika 👍🏻! 🇹🇷"), "Harika!");
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let ctrl, chatSignal, live = false;
  const encode = fragment => new TextEncoder().encode(JSON.stringify(fragment) + "\n");
  globalThis.fetch = async (url, opts) => {
    assert.match(url, /\/api\/assistant\/respond\/stream$/);
    assert.equal(JSON.parse(opts.body).live_voice ?? false, live);
    chatSignal = opts.signal;
    return new Response(new ReadableStream({ start(controller) { ctrl = controller; } }));
  };
  for (const mode of ["success", "legacy", "barge", "mute", "truncated", "provider failure"]) {
    live = mode !== "legacy";
    const win = mockWindow();
    const spoken = [], stopped = [], statuses = [], timing = [], recorder = [];
    let releaseFirst;
    let releaseSecond;
    const cleanup = mount(api, early, presentation, win, {
      directive: "Türkçe anlat", requestId: 1, conversationOnly: true, sessionActive: true,
      speechSessionId: "session-tested", enableSpeech: true,
      replyProbe: live ? { acceptedAt: 0, replyId: "reply-tested", sessionId: "session-tested" } : undefined,
      onReplyTiming: (_, row) => timing.push(row),
      stopSessionSpeech: async id => { stopped.push(id); },
      onStatus: state => statuses.push(state),
      speakThroughSession: (speech, dispatch, id, _schedule, delivered) => {
        assert.equal(id, "session-tested");
        spoken.push(speech);
        dispatch();
        const acknowledge = resolve => {
          if (mode !== "provider failure") delivered("scheduled");
          resolve(mode !== "provider failure");
        };
        if (spoken.length === 2 && mode === "success") {
          return new Promise(resolve => { releaseSecond = () => acknowledge(resolve); });
        }
        if (spoken.length > 1) return new Promise(acknowledge);
        return new Promise(resolve => { releaseFirst = () => acknowledge(resolve); });
      },
    }, recorder);
    await flush();
    ctrl.enqueue(encode({ delta: "Merhaba!" }));
    await flush();
    assert.deepEqual(spoken, []);
    ctrl.enqueue(encode({ delta: " AURA burada. Bugün birlikte çalışabiliriz. Dördüncü cümle de hazır. " }));
    await flush();
    assert.deepEqual(spoken, ["Merhaba!"], "Piper has only one active request");
    if (live) {
      assert.equal(timing.at(-1).completedTextMs, null);
      assert.ok(timing.at(-1).firstSpeechDispatchMs !== null);
    }
    if (mode === "barge") {
      win.dispatchEvent(new Event("aura:voice-barge-in"));
      assert.equal(chatSignal.aborted, true);
      assert.equal(timing.at(-1), null);
    }
    if (mode === "mute") win.dispatchEvent(new Event("aura:voice-mute"));
    if (mode === "truncated") {
      ctrl.close();
      await flush();
      assert.deepEqual(stopped, ["session-tested"]);
      assert.equal(statuses.at(-1), "error");
    }
    releaseFirst();
    await flush();
    if (mode === "success") {
      assert.deepEqual(spoken, ["Merhaba!", "AURA burada."]);
      assert.equal(timing.at(-1).completedTextMs, null, "second sentence dispatches before NDJSON completion");
      releaseSecond();
      await flush();
      assert.deepEqual(spoken, ["Merhaba!", "AURA burada.", "Bugün birlikte çalışabiliriz."], "speculation budget holds");
      assert.equal(timing.at(-1).completedTextMs, null);
    } else {
      assert.deepEqual(spoken, ["Merhaba!"], "legacy or retired pipeline cannot dispatch speculative followups");
    }
    if (!["barge", "truncated"].includes(mode)) {
      ctrl.enqueue(encode({ delta: "Nasıl yardımcı olayım? 😊" }));
      ctrl.enqueue(encode({ done: true }));
      ctrl.close();
      await flush();
    }
    if (mode === "success") {
      assert.deepEqual(spoken, ["Merhaba!", "AURA burada.", "Bugün birlikte çalışabiliriz.", "Dördüncü cümle de hazır. Nasıl yardımcı olayım?"]);
      assert.ok(timing.at(-1).completedTextMs >= timing.at(-1).firstSpeechDispatchMs);
    }
    if (mode === "legacy") {
      assert.deepEqual(spoken, ["Merhaba!", "AURA burada. Bugün birlikte çalışabiliriz. Dördüncü cümle de hazır. Nasıl yardımcı olayım?"]);
    }
    if (mode === "provider failure") assert.equal(statuses.at(-1), "error");
    cleanup();
  }
});

test("terminal length preserves verified sentences without turning a malformed stream into a success", async (t) => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/api/client.ts");
  const early = await server.ssrLoadModule("/src/voice/earlyReplySpeech.ts");
  const presentation = await server.ssrLoadModule("/src/voice/speechPresentation.ts");
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let controller, sent;
  globalThis.fetch = async (_, options) => {
    sent = JSON.parse(options.body);
    return new Response(new ReadableStream({ start(value) { controller = value; } }));
  };
  const emit = row => controller.enqueue(new TextEncoder().encode(JSON.stringify(row) + "\n"));
  const prompt = "Bana kısa bir şey anlat.";
  for (const mode of ["partial", "none", "broken", "forged", "late"]) {
    const win = mockWindow();
    const spoken = [], stopped = [], seen = [], limits = [], timing = [], recorder = [];
    const probe = { acceptedAt: 0, replyId: "scoped-reply", sessionId: "local-voice" };
    const cleanup = mount(api, early, presentation, win, {
      directive: prompt, requestId: 1, conversationOnly: true, sessionActive: true,
      replyProbe: probe, enableSpeech: true, speechSessionId: probe.sessionId,
      onStatus: (...args) => seen.push(args),
      onReplyTiming: (_, row) => timing.push(row),
      onVoiceLimit: (boundedProbe, completePrefix) => limits.push({boundedProbe, completePrefix}),
      stopSessionSpeech: async id => { stopped.push(id); },
      speakThroughSession: async (section, dispatch, id, schedule, delivered) => {
        assert.equal(id, probe.sessionId);
        dispatch();
        spoken.push(section);
        schedule?.();
        delivered("scheduled");
        return true;
      },
    }, recorder);
    await flush();
    assert.equal(sent.live_voice, true);
    if (mode === "none") {
      emit({delta:"Bir türlü tamamlanmayan cümle"});
    } else {
      emit({delta:"Hazırım. "});
      await flush();
      assert.deepEqual(spoken, ["Hazırım."]);
      if (mode === "partial") emit({delta:"İkinci cümle tamam. Yarım kalan ifade"});
      else emit({delta:"Söylenmemesi gereken yarım söz"});
    }
    if (mode === "forged") emit({done:"true", finish_reason:"length"});
    else if (mode !== "broken") emit({done:true, finish_reason:"length"});
    if (mode === "late") emit({delta:"Terminalden sonra gelen geçersiz metin."});
    try { controller.close(); } catch { /* Invalid protocol may already cancel the producer. */ }
    await flush();
    await flush();
    if (mode === "partial") {
      assert.deepEqual(spoken, ["Hazırım.", "İkinci cümle tamam."]);
      assert.deepEqual(stopped, []);
      assert.deepEqual(limits, [{boundedProbe: probe, completePrefix:"Hazırım. İkinci cümle tamam."}]);
      assert.match(seen.at(-1)[1], /Yanıt kısa kesildi/);
      assert.equal(seen.at(-1)[0], "partial");
      assert.equal(timing.at(-1).textLimited, true);
      assert.equal(timing.at(-1).completedTextMs, null);
    } else if (mode === "none") {
      assert.deepEqual(spoken, []);
      assert.deepEqual(stopped, []);
      assert.equal(limits[0].completePrefix, "");
      assert.match(seen.at(-1)[1], /tamamlanmış bir cümle yok/);
      assert.equal(seen.at(-1)[0], "partial");
    } else {
      assert.equal(seen.at(-1)[0], "error");
      assert.deepEqual(limits, []);
      assert.deepEqual(stopped, [probe.sessionId]);
    }
    cleanup();
  }

  const written = api.streamAssistantResponse(prompt, null, () => {}, undefined, [], true, false);
  assert.equal(sent.live_voice, undefined);
  emit({delta:"Bir yazılı yanıt."});
  emit({done:true, finish_reason:"length"});
  controller.close();
  await assert.rejects(written, /AURA_MAX_TOKENS/);
});

test("length-limited prefix never advances past a pending construct, number, or suffix", () => {
  assert.deepEqual(finishVoiceAtLimit("Hazırım."), {completePrefix:"Hazırım.", segments:["Hazırım."]});
  assert.deepEqual(finishVoiceAtLimit("Hazırım. İkinci cümle! Yarım", 9),
    {completePrefix:"Hazırım. İkinci cümle!", segments:["İkinci cümle!"]});
  for (const actual of ["**Biçim yarım. ", "Bu sayı 3.", "Bunu Dr.", "Örnek http://ornek.test.", "Kısa biçimde ama", ""]) {
    assert.deepEqual(finishVoiceAtLimit(actual), {completePrefix:"", segments:[]}, actual);
  }
  assert.equal(finishVoiceAtLimit("Bir cümle! ".repeat(20)).segments.length, 12);
});


test("bridge publishes status and text with its own reply identity, and qualifies only natural playback", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/api/client.ts");
  const early = await server.ssrLoadModule("/src/voice/earlyReplySpeech.ts");
  const presentation = await server.ssrLoadModule("/src/voice/speechPresentation.ts");
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(
    '{"delta":"Evet."}\n{"done":true,"finish_reason":"stop","model":"fixture","voice_terminal":1}\n',
  );

  for (const decision of ["ended", "cut", "unavailable"]) {
    const owner = "owned-" + decision;
    const probe = { replyId: owner, sessionId: "exact-voice", acceptedAt: 0 };
    const seen = [], ended = [];
    let playbackOutcome;
    const win = mockWindow();
    const cleanup = mount(api, early, presentation, win, {
      directive: "Kısa yanıt ver.", requestId: 1, replyIdentity: owner,
      conversationOnly: true, sessionActive: true, speechSessionId:"exact-voice", enableSpeech:true,
      replyProbe: probe,
      onStatus: (status, _message, _degraded, id) => seen.push([status,id]),
      onDelta: (delta,id) => seen.push([delta,id]),
      onVoiceContextReady: (value, spoken) => ended.push(["ready",value,spoken]),
      onVoiceIncomplete: (value, reason) => ended.push([reason,value]),
      speakThroughSession: async (_text, dispatch, id, _scheduled, delivered, settle) => {
        assert.equal(id,"exact-voice");
        dispatch();
        delivered("scheduled");
        playbackOutcome = settle;
        return true;
      },
    }, []);
    try {
      for (let i=0;i<5;i++) await flush();
      assert.deepEqual(seen,[["processing",owner],["Evet.",owner],["ready",owner]]);
      assert.deepEqual(ended,[], "scheduling and model completion are not playback completion");
      assert.equal(typeof playbackOutcome,"function");
      // A completion sent for a different session cannot retire this reply.
      win.dispatchEvent(new CustomEvent("aura:voice-barge-in",{detail:{sessionId:"another-voice"}}));
      assert.deepEqual(ended,[]);
      playbackOutcome(decision);
      playbackOutcome("ended");
      assert.deepEqual(ended,decision==="ended" ? [["ready",probe,"Evet."]] : [[decision,probe]]);
    } finally { cleanup(); }
  }
});

test("bridge retires open inference only for its confirmed first acoustic clip before mute or cancellation", async () => {
  for (const mode of ["confirmed", "remote cut", "generic error", "mute", "cut", "ordinary", "late"]) {
    const win = mockWindow();
    const seen = [], stopped = [], spoken = [];
    let signal, finish, confirmFailure;
    const cleanup = mount({
      AuraApiError: class extends Error {},
      streamAssistantResponse(_text, _research, delta, requestSignal) {
        signal = requestSignal;
        return new Promise((resolve, reject) => {
          finish = () => resolve({model: "fixture", finish_reason: "stop"});
          signal.addEventListener("abort", () => reject(signal.reason), {once: true});
          delta("Evet. ");
        });
      },
    }, {
      firstStreamSpeech(reply) { return reply ? {text: reply.trim(), consumed: reply.length} : null; },
    }, {speechChunks() { return []; }}, win, {
      directive: "Hazır mısın?", requestId: 1, conversationOnly: true, sessionActive: true,
      replyIdentity: "reply-1", speechSessionId: "session-1", enableSpeech: true,
      replyProbe: {acceptedAt: 0, sessionId: "session-1", replyId: "reply-1", acousticCapture: mode !== "ordinary"},
      speakThroughSession(text, dispatch, id, _scheduled, _delivery, _playback, _ack, scope, failure) {
        spoken.push(text);
        dispatch();
        assert.equal(id, "session-1");
        assert.equal(scope, mode === "ordinary" ? undefined : "reply-1");
        confirmFailure = failure;
        if (mode === "generic error") return Promise.reject(Error("transport unavailable"));
        if (mode === "late") return Promise.resolve(true);
        return new Promise(() => {});
      },
      onStatus: (...row) => seen.push(row),
      stopSessionSpeech: async id => { stopped.push(id); },
    }, []);
    assert.deepEqual(spoken, ["Evet."]);
    assert.equal(typeof confirmFailure, mode === "ordinary" ? "undefined" : "function");
    if (mode === "mute") win.dispatchEvent(new Event("aura:voice-mute"));
    if (mode === "cut") win.dispatchEvent(new Event("aura:voice-barge-in"));
    if (mode === "late") { finish(); await flush(); }
    if (mode !== "generic error") confirmFailure?.(mode === "remote cut" ? "interrupted" : "unavailable");
    await flush();
    assert.equal(signal.aborted, ["confirmed", "cut", "remote cut"].includes(mode), mode);
    const expected = mode === "confirmed" ? "error" : ["cut", "remote cut"].includes(mode) ? "interrupted" : "processing";
    assert.equal(seen.at(-1)[0], expected, mode);
    if (mode === "confirmed") assert.deepEqual(seen.at(-1), ["error", "İlk yanıt sesi oynatılamadı.", false, "reply-1"]);
    assert.deepEqual(stopped, [], mode + " must not issue an unscoped session stop");
    cleanup();
  }
});


test("local acoustic reread uses only ordered native audio, and never opens inference for a stale or cut replay", async () => {
  for (const mode of ["success", "wrong reply", "wrong session", "no capture", "inactive", "muted", "cut", "bad audio"]) {
    const win = mockWindow();
    const recorder = [], statuses = [], spoken = [];
    const forbidden = () => assert.fail(`unexpected model, text or metric in ${mode}`);
    const scope = { sessionId: mode === "wrong session" ? "other" : "local",
      replyId: mode === "wrong reply" ? "other" : "repeat",
      segments: ["Günaydın", "Devam edebiliriz."] };
    let releaseFirst;
    const cleanup = mount({
      AuraApiError: class extends Error {}, streamAssistantResponse: forbidden, respondAsAssistant: forbidden, synthesizeLocalSpeech: forbidden,
    }, {}, {}, win, {
      directive: "Hey AURA, son yanıtını tekrar et", requestId: 1, conversationOnly: true, replyIdentity: "repeat",
      sessionActive: mode !== "inactive", speechSessionId: "local", enableSpeech: mode !== "muted",
      replyProbe: { replyId: "repeat", sessionId: "local", acceptedAt: 0,
        ...(mode === "no capture" ? {} : { acousticCapture: { quietTailMs: 500 } }) },
      localAcousticReplay: scope, onReplyTiming: forbidden, onDelta: forbidden, onVoiceContextReady: forbidden,
      onVoiceIncomplete: forbidden, onVoiceLimit: forbidden,
      onStatus: (status, _message, _degraded, id) => {
        assert.equal(id, "repeat");
        statuses.push(status);
      },
      speakThroughSession: (text, _dispatch, session, _schedule, delivery, playback, ack, acousticReplyScope) => {
        assert.equal(session, "local");
        assert.equal(acousticReplyScope, "repeat");
        assert.equal(playback, undefined, "a repeat cannot insert or replace a normal history pair");
        spoken.push(text);
        if (spoken.length > 1) { delivery("scheduled"); return Promise.resolve(true); }
        return new Promise(resolve => {
          releaseFirst = () => {
            if (mode !== "bad audio") { delivery("scheduled"); ack(); }
            resolve(mode !== "bad audio");
          };
        });
      },
    }, recorder);
    await flush();
    if (["success", "cut", "bad audio"].includes(mode)) {
      assert.deepEqual(spoken, ["Günaydın"], "serial synthesis while first clip is outstanding");
      if (mode === "cut") win.dispatchEvent(new Event("aura:voice-barge-in"));
      releaseFirst();
      await flush();
    }
    const expected = mode === "success" ? ["Günaydın", "Devam edebiliriz."]
      : ["cut", "bad audio"].includes(mode) ? ["Günaydın"] : [];
    assert.deepEqual(spoken, expected, mode);
    assert.deepEqual(statuses, ["processing", mode === "success" ? "ready" : mode === "cut" ? "interrupted" : "error"], mode);
    cleanup();
  }
});


test("a verified limited acoustic turn keeps only an exact complete first yes or no",()=>{
  for(const raw of ["Evet.","Hayır.","EVET.","HAYIR."]) {
    assert.deepEqual(finishVoiceAtLimit(raw),{completePrefix:"",segments:[]},raw);
    assert.deepEqual(finishVoiceAtLimit(raw,0,true),{completePrefix:raw,segments:[raw]},raw);
    for(const delimiter of [" ","\t","\r\n"]){
      assert.deepEqual(finishVoiceAtLimit(raw+delimiter+"İkinci yanıt yarım",0,true),
        {completePrefix:raw,segments:[raw]},raw+delimiter);
    }
  }
  for(const raw of ["Evet","Hayır","Evet.com","Hayır.!","**Evet.**","- Hayır.","1. Hayır.","Evet.İkinci",
                    "Evet.\u00a0İkinci","Evet.\u200dİkinci","Evetlik.","Henüz Evet"]){
    assert.deepEqual(finishVoiceAtLimit(raw,0,true),finishVoiceAtLimit(raw),raw);
  }
  const first="Bu yanıt tamamlandı. ";
  assert.deepEqual(finishVoiceAtLimit(first+"Hayır.",first.length,true),
    {completePrefix:first.trimEnd(),segments:[]});
});

test("acoustic list consumes only witnessed Turkish items and keeps exact LF or CRLF offsets", () => {
  for (const [newline, indent, punctuation] of [["\n", "", "."], ["\r\n", "   ", ")"]]) {
    const messages = Array.from({length:11}, (_, i) => `Numaralı bölümü sesli aktarıyoruz ${"ş".repeat(i+2)}.`);
    const labels = messages.map((message, i) => `${indent}${i+1}${punctuation} **${message}**`);
    const raw = labels.join(newline) + newline + `${indent}12${punctuation} **Bitmemiş`;
    let cursor = null, consumed = 0;
    for (let i=0; i<messages.length; i++) {
      const sealed = witnessedAcousticListSpeech(raw.slice(consumed), cursor);
      assert.equal(sealed?.text, messages[i]);
      assert.equal(sealed?.consumed, labels[i].length + newline.length);
      consumed += sealed.consumed;
      cursor = sealed.next;
      assert.deepEqual(cursor,{prefix:`${indent}${i+2}${punctuation}`});
    }
    assert.equal(witnessedAcousticListSpeech(raw.slice(consumed),cursor), null);
  }
});

test("numbered inheritance rejects an unproved start or a changed, nested or unfinished peer", () => {
  const text = "İkinci güvenli madde.";
  const row = `2. **${text}**\n`;
  assert.equal(witnessedAcousticListSpeech(row+"3. **Devam",null), null);
  const witness = witnessedAcousticListSpeech("1. **Birinci güvenli madde.**\n"+ row+"3. **Devam");
  assert.deepEqual(witness.next,{prefix:"2."});
  for (const bad of [row+"4. **Eksik",row+"3) **Uymuyor",row+"  3. **İç içe",row+"3.",
    "\n"+row+"3. **Yeniden",row+"3.\nYeni paragraf","2. **Henüz bitmedi\n3. **Devam",
    "2. **Bir cümle. Bir başkası.**\n3. **Devam"]) {
    assert.equal(witnessedAcousticListSpeech(bad,witness.next),null,bad);
  }
  assert.equal(witnessedAcousticListSpeech(row+"3. **Devam",witness.next)?.text,text);
});

test("length-limited numbered continuation preserves witnessed prefix without a peer fragment", () => {
  const first="1. **Birinci güvenli madde.**\n";
  const second="2. **İkinci güvenli madde.**\n";
  const third="3. **Tamamlanmamış bölüm";
  const witness=witnessedAcousticListSpeech(first+second+third);
  assert.deepEqual(finishVoiceAtLimit(first+second+third,first.length,true,witness.next), {
    completePrefix:(first+second).trimEnd(),segments:["İkinci güvenli madde."],
  });
  assert.deepEqual(finishVoiceAtLimit(first+second+third,first.length,true), {
    completePrefix:first.trimEnd(),segments:[],
  });
});
