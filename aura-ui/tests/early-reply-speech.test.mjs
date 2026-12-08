import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createServer } from "vite";
import * as statuses from "../src/voice/liveVoiceStatus.ts";
import * as replacement from "../src/voice/replacementVoiceTurn.ts";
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
    "./voice/conversationReplyTiming": { observeConversationReply },
    "./voice/replyAudioDelivery": { observeReplyAudioBatch },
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
