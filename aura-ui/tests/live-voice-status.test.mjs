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
        && error.status === (code === "live_voice_busy" ? 429 : 504));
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
