import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { playLocalReplay } from "../src/voice/replayPipeline.ts";
import { speechReplayPlan, speechReplaySegments } from "../src/voice/speechReplaySegments.ts";

const first = ("İlk bölümde İzmir’deki yerel örneği inceliyoruz. ").repeat(8).trim();
const second = ("İkinci bölümde küçük rafın ölçülerini kontrol ediyoruz. ").repeat(8).trim();
const raw = first + "\n\n" + second + "\nhttps://example.test/gizli";

test("the selected bounded speech copy dispatches one explicit section only", () => {
  const all = speechReplaySegments(raw);
  assert.ok(all.length >= 2);
  assert.match(all[1], /İkinci bölümde/);
  assert.deepEqual(speechReplayPlan(raw, 1), { chunks: [all[1]], bounded: false });
  assert.deepEqual(speechReplayPlan(raw), { chunks: all, bounded: false });
  assert.doesNotMatch(all.join(" "), /example|gizli/);
  assert.match(raw, /https:\/\/example/);
  for (const index of [-1, 0.5, Number.NaN, all.length]) assert.equal(speechReplayPlan(raw, index), null);
  const longer = "AURA. ".repeat(1100) + "Bu son bölüm alınmaz.";
  const bounded = speechReplayPlan(longer);
  assert.equal(bounded.bounded, true);
  assert.ok(bounded.chunks.every(chunk => chunk.length <= 420));
  assert.doesNotMatch(bounded.chunks.join(" "), /alınmaz/);
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const hook = readFileSync(new URL("../src/voice/useSpeechReplay.ts", import.meta.url), "utf8");
  assert.match(app, /key=\{latestReply\.id\}[\s\S]*?onPlay=\{\(index, scope\) => replay\.play\(latestReply\.content, replayRate, index, scope\)\}/);
  assert.match(hook, /const \{ chunks, bounded \} = plan;[\s\S]+?playLocalReplay\(chunks,[\s\S]+?synthesizeLocalSpeech\(chunk, signal\);\s*\},\s*session\.abort\.signal/);
});

test("production Turkish segment control is opt-in and hidden for a short response", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Segments } = await server.ssrLoadModule("/src/components/SpeechReplaySegments.tsx");
    const render = (text, disabled = false) => renderToStaticMarkup(createElement(Segments, {
      raw: text, disabled, onPlay: () => assert.fail("render dispatched speech"),
    }));
    assert.equal(render("Kısa yanıt."), "");
    const html = render(raw);
    assert.match(html, /Yanıtın bölümlerini dinle/);
    assert.match(html, /Bölüm seç/);
    assert.match(html, /Bölüm 2 \/ [0-9]+/);
    assert.match(html, /disabled="">Seçilen bölümü seslendir/);
    assert.match(html, /disabled="">Seçilen bölümden itibaren dinle/);
    assert.doesNotMatch(html, /example\.test|İlk bölümde/);
    assert.match(render(raw, true), /<select[^>]+disabled=""/);
  } finally { await server.close(); }
});

test("explicit retry remains scoped to the current reply; stopping or losing consent discards it", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const hook = readFileSync(new URL("../src/voice/useSpeechReplay.ts", import.meta.url), "utf8");
  assert.match(app, /useSpeechReplay\(canReplay, latestReply\)/);
  assert.match(app, /disabled=\{announcements.playing\}\s+onRetry=\{\(\) => replay.retry\(replayRate\)\}/);
  assert.match(readFileSync(new URL("../src/components/SpeechReplayRetryOptions.tsx", import.meta.url), "utf8"), /Kaldığı bölümden yeniden dene/);
  assert.match(hook, /failedPosition.reply === reply/);
  assert.match(hook, /!allowed \|\| \(ref.current && ref.current.reply !== reply\)[\s\S]+?stop\(\)/);
  assert.match(hook, /clearFailure\(\);[\s\S]+?release\(\)/);
  assert.match(hook, /position.chunks.slice\(position.next\)/);
  assert.match(hook, /next = position.next \+ count/);
  assert.match(hook, /addEventListener\("aura:voice-mute", stop\)/);
});

test("listen from selected section: no preceding synthesis and retry stays within the bounded suffix", async () => {
  const long = ["Önceki gizli not bu bölümde.", "İkinci bölümün yerel ölçüsü.", "Üçüncü bölümün küçük rafı.", "Son bölüm Türkçe."]
    .map(sentence => (sentence + " ").repeat(12).trim()).join("\n\n");
  const all = speechReplaySegments(long);
  assert.equal(all.length, 4);
  const scope = speechReplayPlan(long, 1, "remaining");
  assert.deepEqual(scope.chunks, all.slice(1));
  assert.deepEqual(speechReplayPlan(long, 1), { chunks: [all[1]], bounded: false });
  assert.equal(speechReplayPlan(long, undefined, "remaining"), null);
  const bounded = speechReplayPlan(long.repeat(12) + "\nALINMAYACAK", 1, "remaining");
  assert.equal(bounded.bounded, true);
  assert.doesNotMatch(bounded.chunks.join(" "), /ALINMAYACAK/);
  assert.equal(speechReplayPlan(long, all.length, "remaining"), null);
  let progress = 0, fail = true;
  const requested = [], spoken = [];
  const synth = async text => {
    requested.push(text);
    if (text === all[2] && fail) throw Error("Yerel ses geçici olarak hazır değil");
    return text;
  };
  const play = async (text, start) => { start(); spoken.push(text); };
  await assert.rejects(playLocalReplay(scope.chunks, synth, play, () => true, count => { progress = count; }), /geçici/);
  assert.equal(progress, 1);
  assert.deepEqual(spoken, [all[1]]);
  fail = false;
  await playLocalReplay(scope.chunks.slice(progress), synth, play, () => true);
  assert.deepEqual(requested, [all[1], all[2], all[2], all[3]]);
  assert.deepEqual(spoken, scope.chunks);
  const hook = readFileSync(new URL("../src/voice/useSpeechReplay.ts", import.meta.url), "utf8");
  assert.match(hook, /start: segment \?\? 0/);
  assert.match(hook, /Bölüm \$\{start \+ next \+ 1\} seslendiriliyor/);
});
