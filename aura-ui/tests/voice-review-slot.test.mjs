import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as reviewed from "../src/voice/reviewTranscript.ts";
import { reviewedWordEdits, restoreReviewedEdit } from "../src/voice/reviewedWordEdits.ts";

const jsx = (type, props) => ({ type, props });
const jsxRuntime = { jsx, jsxs: jsx, Fragment: Symbol("Fragment") };
function component(name, dependencies = {}) {
  const values = [];
  let i;
  const react = {
    useState(initial) { const j = i++; if (!(j in values)) values[j] = initial; return [values[j], next => { values[j] = next; }]; },
    useRef() { return { current: null }; },
  };
  const path = new URL(`../src/components/${name}.tsx`, import.meta.url);
  const compiled = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} };
  const deps = { react, "react/jsx-runtime": jsxRuntime, ...dependencies };
  new Function("require", "module", "exports", compiled)(id => {
    assert.ok(Object.hasOwn(deps, id), id); return deps[id];
  }, module, module.exports);
  return props => { i = 0; return module.exports.default(props); };
}
function find(node, condition) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = find(child, condition);
      if (match) return match;
    }
  } else if (node?.props) {
    if (condition(node)) return node;
    return find(node.props.children, condition);
  }
  return null;
}
const stub = { default: () => null };
const parts = {
  "./VoiceSelectionHandoff": stub, "./ReviewedVoiceEdits": stub, "./TranscriptTaskReview": stub,
  "../voice/reviewedWordEdits": {}, "../spatial/deskShelfCommand": {}, "../spatial/primitiveVoicePlan": {},
  "../voice/reviewTranscript": reviewed,
};

test("a late utterance only publishes a Turkish notice; the existing edit and revision remain exact", () => {
  const base = {};
  const scope = draft => ({ ...draft, base });
  const first = reviewed.addToVoiceReviewSlot(reviewed.emptyVoiceReviewSlot(), "Masayı alta al", "microphone", scope);
  let slot = first;
  const captures = [];
  const renderReview = component("VoiceTranscriptReview", parts);
  const render = () => renderReview({
    pending: slot.pending, skippedUtterance: slot.skippedUtterance,
    chatDraft: "Merhaba", taskDraft: "", blocked: false,
    onTask(text) { captures.push(text); }, onDiscard() { slot = reviewed.emptyVoiceReviewSlot(); },
  });
  const editor = () => find(render(), node => node.type === "textarea").props;
  editor().onChange({ currentTarget: { value: "Masayı sola al" } });
  assert.equal(editor().value, "Masayı sola al");
  assert.equal(reviewed.addToVoiceReviewSlot(slot, "   ", "continuous", scope), slot);
  slot = reviewed.addToVoiceReviewSlot(slot, "YENI_GIZLI_TASLAK", "continuous", () => assert.fail("collision must not stage new content"));
  assert.equal(slot.pending, first.pending);
  assert.equal(slot.pending.base, base);
  assert.equal(slot.skippedUtterance, true);
  assert.equal(reviewed.addToVoiceReviewSlot(slot, "Another utterance", "full-duplex", scope), slot);
  assert.doesNotMatch(JSON.stringify(slot), /YENI_GIZLI_TASLAK/);
  assert.match(JSON.stringify(render()), /İncelediğin metin değişmedi; yeni metin taslağa alınmadı/);
  assert.equal(editor().value, "Masayı sola al");
  assert.deepEqual(captures, []);
  find(render(), node => node.type === "button" && node.props.children === "Görev taslağına ekle").props.onClick();
  assert.deepEqual(captures, ["Masayı sola al"]);
  find(render(), node => node.type === "button" && node.props.children === "Ses metnini bırak").props.onClick();
  assert.deepEqual(slot, { pending: null, skippedUtterance: false });
  slot = reviewed.addToVoiceReviewSlot(slot, "Yeni inceleme", "full-duplex", scope);
  assert.equal(slot.pending.text, "Yeni inceleme");
  assert.equal(slot.skippedUtterance, false);
});

test("production capture controls stop current work even when review blocks new starts", () => {
  const events = [];
  const start = () => { events.push("start"); };
  const stop = () => { events.push("stop"); };
  const cancelStarting = () => { events.push("cancel"); };
  const oneWay = component("OneWayRecordControl");
  const continuous = component("ContinuousListenControl");
  const once = state => oneWay({ blocked: true, voice: { available: true, state, start, stop, cancelStarting },
    idleLabel: "Mikrofon", stopLabel: "Durdur" }).props;
  assert.equal(once("idle").disabled, true);
  assert.equal(once("starting").disabled, false);
  once("starting").onClick();
  assert.equal(once("recording").disabled, false);
  once("recording").onClick();
  const listen = (active, starting) => continuous({ blocked: true, voice: { active, starting, start, stop }, idleLabel: "Sürekli dinle" }).props;
  assert.equal(listen(false, false).disabled, true);
  listen(false, false).onClick();
  assert.equal(listen(true, false).disabled, false);
  listen(true, false).onClick();
  assert.equal(listen(false, true).disabled, false);
  listen(false, true).onClick();
  assert.deepEqual(events, ["cancel", "stop", "stop", "stop"]);
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /addToVoiceReviewSlot\(slot, value, source,/);
  assert.match(app, /skippedUtterance=\{skippedUtterance\}/);
  assert.match(app, /<OneWayRecordControl[^>]+blocked=\{blocked \|\| Boolean\(voiceReview\)/);
  assert.match(app, /<ContinuousListenControl[^>]+blocked=\{blocked \|\| Boolean\(voiceReview\)/);
  assert.match(app, /conversationStartBlocked=\{blocked \|\| Boolean\(voiceReview\)/);
});

test("the production review recovers a fitting Turkish excerpt from an overlong voice transcript", () => {
  const opening = "Önceki açıklama. ".repeat(310);
  const oldPart = "Çarşamba için not bırak.";
  const selected = "Perşembe için not bırak.\nÇağrı özeti taslakta kalsın.";
  const pending = { source: "continuous", text: opening + oldPart };
  const draft = { chat: "Dolu ".repeat(800), task: "Önceki görev" };
  const insertions = [];
  const renderReview = component("VoiceTranscriptReview", parts);
  const handoff = component("VoiceSelectionHandoff", { "../voice/reviewTranscript": reviewed });
  const render = () => renderReview({
    pending, chatDraft: draft.chat, taskDraft: draft.task, blocked: false,
    onChat() { assert.fail("overlong review must not go into chat"); },
    onTask() { assert.fail("overlong review must not go into tasks"); },
    onSelection(destination, text) {
      insertions.push([destination, text]);
      draft[destination] = reviewed.appendReviewedText(draft[destination], text);
      return true;
    },
  });
  const editor = () => find(render(), node => node.type === "textarea").props;
  const buttons = label => find(render(), node => node.type === "button" && node.props.children === label).props;
  const partButtons = label => {
    const control = find(render(), node => node.type === stub.default && "selection" in node.props);
    return find(handoff(control.props), node => node.type === "button" && node.props.children === label).props;
  };
  const correction = opening + selected;
  editor().onChange({ currentTarget: { value: correction } });
  assert.equal(buttons("Sohbete ekle").disabled, true);
  assert.equal(buttons("Görev taslağına ekle").disabled, true);
  assert.match(JSON.stringify(render()), /Sığan bir bölüm seçebilir/);
  const select = (selectionStart, selectionEnd) =>
    editor().onSelect({ currentTarget: { value: correction, selectionStart, selectionEnd } });
  select(0, correction.length);
  assert.equal(partButtons("Seçili bölümü görev taslağına ekle").disabled, true);
  select(opening.length, correction.length);
  assert.equal(partButtons("Seçili bölümü sohbete ekle").disabled, true);
  const task = partButtons("Seçili bölümü görev taslağına ekle");
  assert.equal(task.disabled, false);
  assert.deepEqual(insertions, []);
  task.onClick();
  assert.deepEqual(insertions, [["task", selected]]);
  assert.equal(draft.task, "Önceki görev\n" + selected);
  assert.equal(editor().value, correction);
  assert.equal(partButtons("Seçili bölümü görev taslağına ekle").disabled, true);
  assert.match(JSON.stringify(render()), /Seçili bölüm görev taslağına eklendi.*Gönderilmedi/);
});

test("the actual Turkish correction list reaches and restores the thirteenth edit without disturbing the first twelve", () => {
  const segments = Array.from({ length: 13 }, (_, index) => [`önce${index}`, `sonra${index}`, `ayraç${index}.`]);
  const original = segments.map(([word, , separator]) => word + " " + separator).join(" ");
  let draft = segments.map(([, word, separator]) => word + " " + separator).join(" ");
  const allEdited = draft;
  const focused = [];
  const wordEdits = { reviewedWordEdits, restoreReviewedEdit };
  const Corrections = component("ReviewedVoiceEdits", { "../voice/reviewedWordEdits": wordEdits });
  const render = () => Corrections({ original, draft, onRestore(change) { draft = change(draft); },
    onFocusEdit(snapshot, edit) { focused.push([snapshot, edit.edited]); } });
  const button = name => find(render(), node => node.type === "button" &&
    (node.props["aria-label"] === name || node.props.children === name))?.props;
  assert.equal(button("Bu düzeltmeyi geri al (13. parça)"), undefined);
  assert.equal(button("Önceki düzeltmeler").disabled, true);
  button("Sonraki düzeltmeler").onClick();
  assert.equal(find(render(), node => node.type === "ol").props.start, 13);
  assert.equal(button("Sonraki düzeltmeler").disabled, true);
  button("Düzeltme yerine git (13. parça)").onClick();
  assert.deepEqual(focused, [[allEdited, "sonra12"]]);
  assert.equal(draft, allEdited);
  const restore = button("Bu düzeltmeyi geri al (13. parça)").onClick;
  draft += " Yeni.";
  restore();
  assert.equal(draft, allEdited + " Yeni.", "old page undo must not change a newer draft");
  draft = allEdited;
  restore();
  assert.equal(draft, allEdited.replace("sonra12", "önce12"));
  assert.equal(find(render(), node => node.type === "ol").props.start, 1);
  assert.equal(button("Sonraki düzeltmeler"), undefined);
  assert.ok(button("Bu düzeltmeyi geri al (12. parça)"));
});
