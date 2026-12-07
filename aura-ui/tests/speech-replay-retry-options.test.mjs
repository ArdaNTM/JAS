import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as plan from "../src/voice/speechReplaySegments.ts";
import * as pipeline from "../src/voice/replayPipeline.ts";
import * as preparation from "../src/voice/replayAudioPreparation.ts";
import * as deadline from "../src/voice/replaySynthesisDeadline.ts";

const raw = ["Önceki gizli not bu bölümde.", "İkinci bölümün yerel ölçüsü.", "Üçüncü bölümün küçük rafı.", "Son bölüm Türkçe."]
  .map(line => (line + " ").repeat(12).trim()).join("\n\n");
const all = plan.speechReplaySegments(raw);
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

function load(path, imports, bindings = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const result = { exports: {} };
  new Function("require", "module", "exports", ...Object.keys(bindings), outputText)
    (name => { assert.ok(Object.hasOwn(imports, name), name); return imports[name]; },
      result, result.exports, ...Object.values(bindings));
  return result.exports;
}
function fixture() {
  const values = [], requested = [], spoken = [];
  let i;
  const react = {
    useCallback: fn => fn,
    useEffect() {}, // Tests intentionally exercise stale handlers before effects clean up.
    useState(initial) { const j = i++; if (!(j in values)) values[j] = initial; return [values[j], next => { values[j] = next; }]; },
    useRef(initial) { const j = i++; return values[j] ??= { current: initial }; },
  };
  let fail = all[2];
  const hook = load("../src/voice/useSpeechReplay.ts", {
    react, "./speechReplaySegments": plan, "./replayPipeline": pipeline,
    "./replayAudioPreparation": preparation, "./replaySynthesisDeadline": deadline,
    "../api/client": { async synthesizeLocalSpeech(text, signal) {
      signal.throwIfAborted();
      requested.push(text);
      if (text === fail) throw new Error("Synthetic provider failure");
      return { mime_type: "audio/wav", audio_base64: btoa(String.fromCharCode(all.indexOf(text))) };
    } },
    "./orderedAudioPlayback": {
      BrowserAudioInterrupted: class extends Error {},
      ReplayAudioEndDeadline: class extends Error {},
      OrderedAudioPlayback: class {
        async prepare() {}
        async close() {}
        async enqueue(audio, scheduled) {
          scheduled();
          spoken.push(all[new Uint8Array(await audio.arrayBuffer())[0]]);
        }
      },
    },
  }).useSpeechReplay;
  const jsx = (type, props) => ({ type, props });
  const panel = load("../src/components/SpeechReplayRetryOptions.tsx", { "react/jsx-runtime": { jsx, jsxs: jsx } }).default;
  const reply = {};
  return { render(allowed = true, source = reply) { i = 0; return hook(allowed, source); },
    panel, requested, spoken, clearFailure() { fail = null; } };
}
function find(tree, text) {
  return tree.props.children.flat(Infinity).find(node => node?.props?.children === text);
}

test("actual replay can retry only the failed chapter, then explicitly continue the unplayed suffix", async () => {
  assert.equal(all.length, 4);
  const f = fixture();
  f.render().play(raw, 1, 1, "remaining");
  await nextTurn();
  let replay = f.render();
  assert.equal(replay.state, "error");
  assert.deepEqual(replay.retryPreview, { number: 3, text: all[2], paused: false, hasFollowing: true });
  assert.deepEqual(f.requested, [all[1], all[2]]);
  assert.deepEqual(f.spoken, [all[1]]);
  const panel = view => f.panel({ preview: view.retryPreview, continuing: view.retryContinues, disabled: false,
    onRetry: () => view.retry(1), onRetryOne: () => view.retry(1, true), onDiscard: view.stop });
  const failed = panel(replay);
  assert.equal(failed.props.children[1].props.children, all[2]);
  f.clearFailure();
  find(failed, "Yalnız bu bölümü yeniden dene").props.onClick();
  await nextTurn();
  replay = f.render();
  assert.equal(replay.state, "idle");
  assert.match(replay.message, /Bölüm 3 tamamlandı. Sonraki bölümler bekliyor/);
  assert.deepEqual(replay.retryPreview, { number: 4, text: all[3], paused: true, hasFollowing: false });
  assert.deepEqual(f.requested, [all[1], all[2], all[2]], "following answer content must not be sent for synthesis");
  assert.deepEqual(f.spoken, [all[1], all[2]]);
  assert.equal(find(panel(replay), "Yalnız bu bölümü yeniden dene"), undefined);
  find(panel(replay), "Sonraki bölümden devam et").props.onClick();
  await nextTurn();
  assert.deepEqual(f.requested, [all[1], all[2], all[2], all[3]]);
  assert.deepEqual(f.spoken, [all[1], all[2], all[3]]);
  assert.equal(f.render().retryPreview, null);
});

test("one-section scope never widens; old retry handlers cannot speak after mute or a new answer", async () => {
  for (const replaceReply of [false, true]) {
    const f = fixture();
    f.render().play(raw, 1, 2, "one");
    await nextTurn();
    const stale = f.render();
    assert.deepEqual(stale.retryPreview, { number: 3, text: all[2], paused: false, hasFollowing: false });
    f.clearFailure();
    stale.retry(1, true);
    await nextTurn();
    assert.deepEqual(f.requested, [all[2]], "one-at-a-time option never changes an already single plan");
    const now = replaceReply ? f.render(true, {}) : f.render(false);
    assert.equal(now.retryPreview, null);
    stale.retry(1);
    await nextTurn();
    assert.deepEqual(f.requested, [all[2]]);
    assert.deepEqual(f.spoken, []);
  }
});

test("changing the reply during browser preparation cancels the exact old start before synthesis", async () => {
  const f = fixture();
  f.render().play(raw, 1, 0, "remaining");
  const next = {};
  assert.equal(f.render(true, next).state, "preparing");
  await nextTurn();
  assert.deepEqual(f.requested, []);
  assert.equal(f.render(true, next).state, "idle");
  assert.equal(f.render(true, next).retryPreview, null);
});
