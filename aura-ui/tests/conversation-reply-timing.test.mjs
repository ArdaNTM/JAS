import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { observeConversationReply } from "../src/voice/conversationReplyTiming.ts";

test("nonempty first text and real dispatch are each recorded once for one turn", () => {
  let now = 100;
  const report = [];
  const track = observeConversationReply(100, () => now, row => report.push(row));
  track.delta("   ");
  track.dispatch();
  now = 90;
  track.delta("Eski saat");
  assert.deepEqual(report, []);
  now = 350;
  track.delta(" Merhaba");
  track.delta(" dünya ");
  now = 340;
  track.dispatch();
  assert.deepEqual(report, [{ firstTextMs: 250, firstSpeechDispatchMs: null }]);
  now = 530;
  track.dispatch();
  now = 600;
  track.dispatch();
  track.cancel();
  track.delta("Geç yanıt");
  track.dispatch();
  assert.deepEqual(report, [{ firstTextMs: 250, firstSpeechDispatchMs: null }, { firstTextMs: 250, firstSpeechDispatchMs: 430 }, null]);
});

test("production NDJSON receives heartbeat and partial text; production panel labels dispatch honestly", async () => {
  const { createServer } = await import("vite");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  const originalFetch = globalThis.fetch;
  try {
    const { streamAssistantResponse } = await server.ssrLoadModule("/src/api/client.ts");
    const { default: Panel } = await server.ssrLoadModule("/src/FullDuplexPanel.tsx");
    let requests = 0;
    globalThis.fetch = async (url, options) => {
      requests++;
      assert.match(url, /\/api\/assistant\/respond\/stream$/);
      assert.equal(JSON.parse(options.body).conversation_only, true);
      return new Response('{"status":"waiting"}\n{"delta":"   "}\n{"delta":"Merhaba"}\n{"delta":" Abdullah"}\n{"done":true}\n');
    };
    let now = 500;
    let record = null;
    const track = observeConversationReply(100, () => now, row => { record = row; });
    await streamAssistantResponse("Merhaba", null, track.delta, new AbortController().signal, [], true);
    assert.deepEqual(record, { firstTextMs: 400, firstSpeechDispatchMs: null });
    assert.equal(requests, 1);
    const render = (active, conversationActive) => renderToStaticMarkup(createElement(Panel, {
      goal: "", replyTiming: record, voice: { active, conversationActive, notices: [], message: "Mikrofon dinliyor." },
    }));
    assert.match(render(true, true), /Tanıma sonrası ilk yanıt metni<\/dt><dd>400 ms/);
    assert.doesNotMatch(render(true, true), /ilk seslendirme isteği/);
    now = 900;
    track.dispatch();
    assert.match(render(true, true), /Tanıma sonrası ilk seslendirme isteği<\/dt><dd>800 ms/);
    assert.match(render(true, true), /İlk sesin duyulduğu anı ölçmez/);
    assert.doesNotMatch(render(true, false), /ilk yanıt metni/);
    assert.doesNotMatch(render(false, true), /ilk yanıt metni/);
  } finally { globalThis.fetch = originalFetch; await server.close(); }
});

test("live conversation and current session fence the existing one-request streaming and TTS paths", () => {
  const source = file => readFileSync(new URL(file, import.meta.url), "utf8");
  const app = source("../src/App.tsx"), bridge = source("../src/AuraJarvisBridge.tsx"), voice = source("../src/voice/useFullDuplexAura.ts");
  assert.match(app, /origin === "live" && fullDuplex.sessionId/);
  assert.match(app, /visibleReplyProbeRef\.current !== probe/);
  assert.match(bridge, /streamAssistantResponse[\s\S]+if \(cancelled\) return;\s*reply \+= delta;\s*replyTiming\?\.delta\(delta\)/);
  assert.match(bridge, /replyTiming\?\.cancel\(\);\s*abort\.abort\(\)/);
  assert.match(voice, /if \(!id \|\| !text.trim\(\) \|\| \(expectedSessionId && id !== expectedSessionId\)\) return false/);
  assert.match(voice, /const dispatch = postJson\("\/api\/speech\/sessions\/speak"[\s\S]*?onDispatch\?\.\(\);\s*await dispatch/);
});
