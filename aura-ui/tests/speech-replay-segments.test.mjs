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

test("late Turkish answer sections are available explicitly, with bounded local synthesis and a single speech copy", async () => {
  const beginning = "İlk sesli bölümün özeti. ".repeat(230);
  const hidden = "\n\n```text\n" + "Okunmaması gereken kod. ".repeat(250) + "\n```\n\n";
  const middle = "İkinci kısımda yerel örneği konuşuyoruz. ".repeat(180);
  const tail = "En sondaki özel Türkçe bölüm: Gökçe’nin ölçüsü üç yüz milimetre.";
  const longReply = beginning + hidden + middle + "\n\n" + tail + "\nhttps://example.test/okunmasin";
  assert.ok(longReply.indexOf(hidden) < 6000 && longReply.indexOf(middle) > 6000);
  assert.ok(longReply.length < 24000);
  const chapters = speechReplaySegments(longReply);
  const index = chapters.findIndex(chunk => chunk.includes("Gökçe’nin"));
  assert.ok(index > 14);
  assert.doesNotMatch(chapters.join(" "), /gereken kod|example\.test|okunmasin/);
  const initial = speechReplayPlan(longReply);
  assert.equal(initial.bounded, true);
  assert.ok(initial.chunks.join(" ").length <= 6000);
  assert.deepEqual(initial.chunks, chapters.slice(0, initial.chunks.length));
  assert.doesNotMatch(initial.chunks.join(" "), /Gökçe/);
  const shifted = speechReplayPlan(longReply, initial.chunks.length, "remaining");
  assert.ok(shifted.chunks.join(" ").length <= 6000);
  assert.equal(shifted.chunks[0], chapters[initial.chunks.length]);
  assert.ok(chapters.every(chunk => chunk.length <= 420));
  const selected = speechReplayPlan(longReply, index);
  const synthesized = [], scheduled = [];
  await playLocalReplay(selected.chunks, async chunk => { synthesized.push(chunk); return chunk; },
    async (chunk, onScheduled) => { onScheduled(); scheduled.push(chunk); }, () => true);
  assert.deepEqual(synthesized, [chapters[index]]);
  assert.deepEqual(scheduled, synthesized);
  assert.match(scheduled[0], /Gökçe’nin ölçüsü üç yüz milimetre/);
  assert.doesNotMatch(scheduled[0], /İlk sesli bölüm/);
  assert.equal(speechReplayPlan(longReply, index, "wrong"), null);
  const clipped = speechReplaySegments("a".repeat(23999) + "🌧️ Sınır dışında.");
  assert.equal(clipped.join(" ").replaceAll(" ", "").length, 23999);
  assert.doesNotMatch(clipped.join(" "), /[\ud800-\udfff]|Sınır dışında/u);
});

test("production section picker previews and plays a late selection only explicitly and forgets it on reply change", async () => {
  const { readFile } = await import("node:fs/promises");
  const { createRequire } = await import("node:module");
  const { default: ts } = await import("typescript");
  const moduleRequire = createRequire(import.meta.url);
  const component = await readFile(new URL("../src/components/SpeechReplaySegments.tsx", import.meta.url), "utf8");
  const output = ts.transpileModule(component, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  let chosen = null;
  const planModule = await import("../src/voice/speechReplaySegments.ts");
  new Function("require", "exports", output)(name => {
    if (name === "react") return { useMemo: compute => compute(), useState: () => [chosen, value => { chosen = value; }] };
    if (name === "../voice/speechReplaySegments") return planModule;
    return moduleRequire(name);
  }, exports);
  const full = "İlk bölümde bu rafın ölçüsünü kontrol ediyoruz. ".repeat(180) + "\n\nÖzel son bölüm: İstanbul.";
  const actions = [];
  const render = (text = full, disabled = false) => exports.default({ raw: text, disabled,
    onPlay: (index, scope) => actions.push([index, scope]) });
  function collect(node, type) {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(item => collect(item, type));
    return (node.type === type ? [node] : []).concat(collect(node.props?.children, type));
  }
  const options = speechReplaySegments(full);
  const late = options.length - 1;
  assert.ok(late > 14);
  collect(render(), "select")[0].props.onChange({ currentTarget: { value: String(late) } });
  assert.equal(actions.length, 0);
  assert.ok(collect(render(), "p").some(node => node.props.children === options[late]));
  collect(render(), "button")[0].props.onClick();
  assert.deepEqual(actions, [[late, "one"]]);
  for (const extra of [render(full, true), render(full + " Farklı sürüm.")]) {
    const buttons = collect(extra, "button");
    assert.ok(buttons.every(button => button.props.disabled));
    buttons.forEach(button => button.props.onClick());
  }
  assert.equal(actions.length, 1);
});
