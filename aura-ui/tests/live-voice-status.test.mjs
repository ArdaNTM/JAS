import { createSilentVoiceRetirement } from "../src/voice/replacementVoiceTurn.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import {
  acceptsReplacementVoiceTurn, replaceWaitingVoiceTurn, REPLACE_WAITING_VOICE_TURN,
} from "../src/voice/replacementVoiceTurn.ts";
import { describeLocalPiperContinuity, isLiveVoiceFailure, liveVoiceFailureMessages, localVoiceStageReceipt, readLiveVoiceDiagnostics } from "../src/voice/liveVoiceStatus.ts";

test("only exactly the same unfinished/unspoken voice reply can acknowledge replacement", () => {
  const active = { sessionId: "acoustic-a", replyId: "reply-1", userId: "user-1" };
  const target = new EventTarget();
  let state = { cancelled: false, speechDispatched: false, finished: false };
  target.addEventListener(REPLACE_WAITING_VOICE_TURN, event => {
    if (acceptsReplacementVoiceTurn(event, active, state)) {
      event.preventDefault();
      state = { ...state, cancelled: true };
    }
  });
  assert.equal(replaceWaitingVoiceTurn({ ...active, sessionId: "acoustic-b" }, target), false);
  assert.equal(replaceWaitingVoiceTurn({ ...active, replyId: "reply-2" }, target), false);
  assert.equal(target.dispatchEvent(new CustomEvent(REPLACE_WAITING_VOICE_TURN, { detail: active })), true);
  assert.equal(target.dispatchEvent(new CustomEvent(REPLACE_WAITING_VOICE_TURN, { detail: {}, cancelable: true })), true);
  assert.equal(replaceWaitingVoiceTurn(active, target), true);
  assert.equal(replaceWaitingVoiceTurn(active, target), false);
  state = { cancelled: false, speechDispatched: true, finished: false };
  assert.equal(replaceWaitingVoiceTurn(active, target), false);
  state = { cancelled: false, speechDispatched: false, finished: true };
  assert.equal(replaceWaitingVoiceTurn(active, target), false);
});

test("stock live browser consumes bounded Turkish error categories and cancels abandoned response", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/api/client.ts");
  const fetchBefore = globalThis.fetch;
  t.after(() => { globalThis.fetch = fetchBefore; });
  let canceled;
  for (const [code, label] of Object.entries(liveVoiceFailureMessages)) {
    canceled = 0;
    globalThis.fetch = async (target, options) => {
      assert.equal(target, "/api/assistant/respond/stream");
      assert.equal(JSON.parse(options.body).live_voice, true);
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify({
            error: code, message: "/secret/file prompt leaked by provider", request_id: "private",
          }) + "\n"));
        },
        cancel() { canceled++; },
      }));
    };
    await assert.rejects(api.streamAssistantResponse("Merhaba", null, assert.fail, undefined, [], true, true),
      error => error instanceof api.AuraApiError && error.code === code && error.message === label
        && error.status === ({ live_voice_busy: 429, live_voice_model_unverified: 409 }[code] ?? 504));
    assert.equal(canceled, 1, "an error before EOF cancels the real ReadableStream");
  }
  assert.equal(isLiveVoiceFailure("__proto__"), false);
  assert.equal(isLiveVoiceFailure("toString"), false);
});

test("local worker readiness is neither audible proof nor permission to start any audio", () => {
  const snapshot = (state, read = "observed", recovery_enabled = true) => ({ state, read, recovery_enabled });
  for (const [state, expected] of [
    ["cold", "henüz hazır değil"], ["ready", "Oynatma doğrulanmadı"],
    ["restarting", "yeniden hazırlanıyor"], ["timeout", "yeniden hazırlanması zaman aşımına uğradı"],
    ["unconfirmed", "durumu doğrulanamadı"],
  ]) assert.ok(describeLocalPiperContinuity(snapshot(state)).includes(expected));
  assert.match(describeLocalPiperContinuity(snapshot("unconfirmed", "read_timeout", null)), /durum bilgisi zamanında alınamadı/);
  assert.match(describeLocalPiperContinuity(snapshot("unconfirmed", "provider_busy", null)), /meşgul olduğu için/);
  assert.match(describeLocalPiperContinuity(snapshot("__proto__")), /doğrulanamadı/);
});

test("only a scoped, exact committed voice terminal can finish ahead of EOF", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/api/client.ts");
  const fetchBefore = globalThis.fetch;
  t.after(() => { globalThis.fetch = fetchBefore; });
  const encoder = new TextEncoder();
  const delta = JSON.stringify({ delta: "Evet." }) + "\n";
  const terminal = { done: true, finish_reason: "stop", model: "fixture", voice_terminal: 1 };
  const makeReply = (row, tail = "\n") => delta + JSON.stringify(row) + tail;
  let readCount = 0;
  let cancels = 0;
  let advertised;
  function respond(raw, eof = false) {
    globalThis.fetch = async (_, options) => {
      advertised = options.headers["X-AURA-Voice-Terminal"];
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(raw));
          if (eof) controller.close();
        },
        pull() { readCount++; },
        cancel() { cancels++; },
      }));
    };
  }
  const collected = [];
  respond(makeReply(terminal));
  const signal = AbortSignal.timeout(1500);
  // Race independently of the mocked fetch: a missing cancel must fail the test,
  // not leave a pending ReadableStream that prevents the assertion from running.
  const got = await Promise.race([
    api.streamAssistantResponse("Merhaba", null, text => collected.push(text), signal, [], true, true),
    new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })),
  ]);
  assert.equal(advertised, "1");
  assert.deepEqual(got, { model: "fixture", finish_reason: "stop" });
  assert.deepEqual(collected, ["Evet."]);
  assert.equal(cancels, 1);

  respond(makeReply({ ...terminal, finish_reason: "length" }));
  assert.equal((await api.streamAssistantResponse("Merhaba", null, () => {}, undefined, [], true, true)).finish_reason, "length");

  const malformed = [
    makeReply(terminal, "\n{\"delta\":\"fazladan\"}\n"),
    makeReply(terminal, "\n{\"half"),
    makeReply({ ...terminal, voice_terminal: "1" }),
    makeReply({ ...terminal, voice_terminal: 2 }),
    makeReply({ ...terminal, done: "true" }),
    makeReply({ ...terminal, finish_reason: "load" }),
    makeReply({ ...terminal, model: "" }),
    makeReply({ ...terminal, delta: "Karışık." }),
    makeReply({ ...terminal, unexpected: 1 }),
    makeReply(terminal, ""),
    JSON.stringify(terminal) + "\n",
  ];
  for (const raw of malformed) {
    respond(raw, true);
    await assert.rejects(api.streamAssistantResponse("Merhaba", null, () => {}, undefined, [], true, true), /sesli model akışı geçersiz/);
  }
  for (const [conversationOnly, live, suffix] of [[true, true, undefined], [true, false, undefined], [false, false, undefined]]) {
    let finish;
    globalThis.fetch = async (_, options) => {
      assert.equal(options.headers["X-AURA-Voice-Terminal"], conversationOnly && live ? "1" : suffix);
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(makeReply({ done: true, finish_reason: "stop", model: "legacy" })));
          finish = () => controller.close();
        },
      }));
    };
    let settled = false;
    const pending = api.streamAssistantResponse("Merhaba", null, () => {}, undefined, [], conversationOnly, live)
      .then(reply => { settled = true; return reply; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false, "legacy/written contract still waits for EOF");
    finish();
    assert.equal((await pending).model, "legacy");
  }
  assert.ok(readCount > 0);
});

test("local diagnostic parsing exposes only bounded measurements and known categories", () => {
  const unknown = { samples: 0, median_ms: null, p95_ms: null };
  const observed = { samples: 2, median_ms: 5, p95_ms: 18 };
  const turns = {
    active: false, waiting: false, sample_limit: 32, outcomes: { complete: 2, token_limit: 1 },
    admission: observed, provider_to_visible_text: observed, completed_provider_to_cleanup: observed,
    ollama_reported: { load: unknown, prompt: observed, generation: observed },
    model_catalog_check: { accepted: observed, refused: unknown }, private: "inceleme dışında",
  };
  const current = { prewarm: "acknowledged", local_model_profile: "verify_each_turn", turns };
  const parsed = readLiveVoiceDiagnostics(current);
  assert.deepEqual(parsed.turns.model_catalog_check, { accepted: observed, refused: unknown });
  assert.equal(parsed.turns.outcomes.token_limit, 1);
  assert.equal(parsed.turns.outcomes.model_unverified, 0);
  assert.ok(!JSON.stringify(parsed).includes("inceleme dışında"));
  assert.deepEqual(readLiveVoiceDiagnostics({ prewarm: "disabled", turns: null }), { prewarm: "disabled", turns: null });

  for (const invalid of [
    { ...turns, active: 0 },
    { ...turns, waiting: "hayır" },
    { ...turns, sample_limit: 200_000 },
    { ...turns, outcomes: { complete: -1 } },
    { ...turns, admission: { ...observed, samples: 33 } },
    { ...turns, admission: { ...observed, p95_ms: 1 } },
    { ...turns, completed_provider_to_cleanup: { ...unknown, median_ms: 0 } },
    { ...turns, ollama_reported: { ...turns.ollama_reported, prompt: { ...observed, p95_ms: Infinity } } },
  ]) assert.throws(() => readLiveVoiceDiagnostics({ ...current, turns: invalid }), /ölçümü geçersiz/);
  assert.throws(() => readLiveVoiceDiagnostics({ ...current, prewarm: "constructor" }), /ölçümü geçersiz/);

  const old = { ...turns };
  delete old.model_catalog_check;
  assert.ok(!Object.hasOwn(readLiveVoiceDiagnostics({ ...current, turns: old }).turns, "model_catalog_check"));
  const brokenOptional = { ...turns, model_catalog_check: { accepted: observed, refused: { ...unknown, samples: -1 } } };
  assert.ok(!Object.hasOwn(readLiveVoiceDiagnostics({ ...current, turns: brokenOptional }).turns, "model_catalog_check"));
});

test("voice diagnostics request is read-only and refuses redirects or malformed measurements", async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  t.after(() => server.close());
  const api = await server.ssrLoadModule("/src/api/client.ts");
  const fetchBefore = globalThis.fetch;
  t.after(() => { globalThis.fetch = fetchBefore; });
  globalThis.fetch = async (target, options) => {
    assert.equal(target, "/api/speech/live-diagnostics");
    assert.equal(options.method, undefined);
    assert.equal(options.redirect, "error");
    assert.equal(options.body, undefined);
    return Response.json({ prewarm: "disabled", turns: [] });
  };
  await assert.rejects(api.getLiveVoiceDiagnostics(), /Yerel ses ölçümü geçersiz/);
});

test("local writer time/export loss stays separate from provider and physical playback",()=>{
  const none={samples:0,median_ms:null,p95_ms:null};
  const text={samples:2,median_ms:190,p95_ms:690};
  const local={samples:1,median_ms:60,p95_ms:60};
  const turns={
    active:false,waiting:false,sample_limit:32,outcomes:{complete:1,stalled:4,total_timeout:2},
    admission:none,provider_to_visible_text:text,completed_provider_to_cleanup:none,
    ollama_reported:{load:none,prompt:none,generation:none},
  };
  const deadlines={first_text_timeout:0,stalled:3,total_timeout:1};
  const local_stream_delivery={first_interim_write:local,deadlines,raw_text:"must not be printed",
    streaming_inference_seconds:37};
  const read=(add)=>readLiveVoiceDiagnostics({prewarm:"disabled",turns:{...turns,...add}}).turns;
  assert.ok(!Object.hasOwn(read({}),"local_stream_delivery"));
  const value=read({local_stream_delivery});
  assert.deepEqual(value.provider_to_visible_text,text);
  assert.deepEqual(value.outcomes.stalled,4);
  assert.deepEqual(value.local_stream_delivery,{first_interim_write:local,deadlines});
  assert.ok(!JSON.stringify(value).includes("must not be printed"));
  for (const bad of [
    {...local_stream_delivery,first_interim_write:{...local,median_ms:-5}},
    {...local_stream_delivery,first_interim_write:{...local,samples:33}},
    {...local_stream_delivery,deadlines:{...deadlines,stalled:5}},  // cannot exceed corresponding outcome subtotal
    {...local_stream_delivery,deadlines:{...deadlines,first_text_timeout:1}},
    {...local_stream_delivery,deadlines:{...deadlines,total_timeout:"1"}},
    {...local_stream_delivery,deadlines:{first_text_timeout:0,stalled:1}},
  ]) {
    const current=read({local_stream_delivery:bad});
    assert.ok(!Object.hasOwn(current,"local_stream_delivery"));
    assert.deepEqual(current.provider_to_visible_text,text);
  }
});


test("stage receipt exports content-free local delivery evidence, fail-closes on older or inconsistent counters",()=>{
  const none={samples:0,median_ms:null,p95_ms:null};
  const text={samples:2,median_ms:190,p95_ms:690};
  const local={samples:1,median_ms:60,p95_ms:60};
  const raw={prewarm:"disabled",turns:{
    active:false,waiting:false,sample_limit:32,outcomes:{stalled:2,total_timeout:1},
    provider_to_visible_text:text,admission:none,completed_provider_to_cleanup:none,
    ollama_reported:{load:none,prompt:none,generation:none},
    local_stream_delivery:{
      first_interim_write:local,deadlines:{first_text_timeout:0,stalled:2,total_timeout:1},
      raw:"a truly private probe prompt /fixture/paths",
    },
  }};
  const report=JSON.parse(localVoiceStageReceipt(readLiveVoiceDiagnostics(raw)));
  assert.deepEqual(report,{
    bicim:"aura.yerel-yanit-adimlari.v1",kapsam:"yerel-cekirdek-metin-aktarimi",
    cihaz_olcumu:false,ornek_siniri:32,
    model_baslangicindan_ilk_metine:{ornek:2,ortanca_ms:190,yuzde95_ms:690},
    ilk_ara_metni_yerel_baglantiya_gonderme:{ornek:1,ortanca_ms:60,yuzde95_ms:60},
    basarili_model_isteginde_kapanisa_kadar:{ornek:0,ortanca_ms:null,yuzde95_ms:null},
    gonderim_suresi_dolanlar:{ilk_metin:0,ara_metin:2,toplam:1},
  });
  assert.equal(localVoiceStageReceipt(readLiveVoiceDiagnostics({prewarm:"disabled",turns:null})),null);
  const old={...raw.turns};
  delete old.local_stream_delivery;
  assert.equal(localVoiceStageReceipt(readLiveVoiceDiagnostics({...raw,turns:old})),null);
  assert.equal(localVoiceStageReceipt(readLiveVoiceDiagnostics({...raw,turns:{
    ...raw.turns,outcomes:{stalled:0,total_timeout:0},
  }})),null);
});

test("an acknowledged clip is not a playback boundary; preflight every exact clip before cutting", ()=>{
  const retired=[];
  const silent=createSilentVoiceRetirement();
  let crossedPlayback=false;
  silent.add({canRetire:()=>true,retire:cut=>retired.push(["one",cut])});
  silent.add({canRetire:()=>!crossedPlayback,retire:cut=>retired.push(["two",cut])});
  crossedPlayback=true;
  assert.equal(silent.retire(),false);
  assert.deepEqual(retired,[]);
  crossedPlayback=false;
  assert.equal(silent.retire(),true);
  assert.deepEqual(retired,[["one",false],["two",true]]);
  assert.equal(silent.retire(),false);
  silent.add({canRetire:()=>true,retire:()=>assert.fail("old scope reopened")});
  assert.equal(silent.hasClips(),false);
});

test("scoped retirement is disabled rather than dropping older proof on overflow", ()=>{
  const silent=createSilentVoiceRetirement();
  for(let i=0;i<33;i++) silent.add({canRetire:()=>true,retire:()=>assert.fail("partial coverage")});
  assert.equal(silent.hasClips(),false);
  assert.equal(silent.retire(),false);
});
