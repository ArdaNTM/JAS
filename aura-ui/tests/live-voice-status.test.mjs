import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import {
  acceptsReplacementVoiceTurn, replaceWaitingVoiceTurn, REPLACE_WAITING_VOICE_TURN,
} from "../src/voice/replacementVoiceTurn.ts";
import { describeLocalPiperContinuity, isLiveVoiceFailure, liveVoiceFailureMessages } from "../src/voice/liveVoiceStatus.ts";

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
