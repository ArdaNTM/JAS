import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createServer } from "vite";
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
    "./voice/earlyReplySpeech": streamSpeech,
    "./voice/speechPresentation": presentation,
    "./voice/conversationReplyTiming": { observeConversationReply },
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

test("actual bridge dispatches one speech prefix before the real NDJSON reader is allowed to finish", async (t) => {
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
  assert.equal(presentation.normalizeSpeechText("Harika 👍🏻! 🇹🇷"), "Harika!");
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let ctrl, chatSignal, wrapped = false;
  const encode = fragment => new TextEncoder().encode(JSON.stringify(fragment) + "\n");
  globalThis.fetch = async (url, opts) => {
    assert.match(url, /\/api\/assistant\/respond\/stream$/);
    assert.equal(JSON.parse(opts.body).live_voice, true);
    chatSignal = opts.signal;
    return new Response(new ReadableStream({ start(controller) { ctrl = controller; } }));
  };
  for (const mode of ["success", "barge", "truncated"]) {
    const win = mockWindow();
    const spoken = [], stopped = [], statuses = [], timing = [], recorder = [];
    let releaseFirst;
    const cleanup = mount(api, early, presentation, win, {
      directive: "Türkçe anlat", requestId: 1, conversationOnly: true, sessionActive: true,
      speechSessionId: "session-tested", enableSpeech: true,
      replyProbe: { acceptedAt: 0, replyId: "reply-tested", sessionId: "session-tested" },
      onReplyTiming: (_, row) => timing.push(row),
      stopSessionSpeech: async id => { stopped.push(id); },
      onStatus: state => statuses.push(state),
      speakThroughSession: (speech, dispatch, id) => {
        assert.equal(id, "session-tested");
        spoken.push(speech);
        dispatch();
        if (spoken.length > 1) return Promise.resolve(true);
        return new Promise(resolve => { releaseFirst = () => resolve(true); });
      },
    }, recorder);
    await flush();
    ctrl.enqueue(encode({ delta: "Merhaba!" }));
    await flush();
    assert.deepEqual(spoken, []);
    ctrl.enqueue(encode({ delta: " AURA burada. " }));
    await flush();
    assert.deepEqual(spoken, ["Merhaba!"]);
    assert.equal(timing.at(-1).completedTextMs, null);
    assert.ok(timing.at(-1).firstSpeechDispatchMs !== null);
    if (mode === "barge") {
      win.dispatchEvent(new Event("aura:voice-barge-in"));
      assert.equal(chatSignal.aborted, true);
      assert.equal(timing.at(-1), null);
    }
    if (mode !== "truncated") {
      try {
        ctrl.enqueue(encode({ delta: "Nasıl yardımcı olayım? 😊" }));
        ctrl.enqueue(encode({ done: true }));
      } catch { wrapped = true; }
    }
    if (!wrapped) ctrl.close();
    wrapped = false;
    await flush();
    if (mode === "success") {
      assert.deepEqual(spoken, ["Merhaba!"], "never overlap pending Piper requests");
      assert.ok(timing.at(-1).completedTextMs >= timing.at(-1).firstSpeechDispatchMs);
    }
    releaseFirst();
    await flush();
    if (mode === "success") assert.deepEqual(spoken, ["Merhaba!", "AURA burada. Nasıl yardımcı olayım?"]);
    if (mode === "truncated") {
      assert.deepEqual(stopped, ["session-tested"]);
      assert.equal(statuses.at(-1), "error");
    }
    if (mode !== "success") assert.deepEqual(spoken, ["Merhaba!"]);
    cleanup();
  }
});
