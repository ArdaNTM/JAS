import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";

const jsxRuntime = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };

function fixture(chat, task) {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const ast = ts.createSourceFile("App.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Set(["invalidateVoiceInsertion", "setChatDraft", "setCommand", "insertVoiceReview", "undoVoiceInsertion"]);
  const sources = [];
  function find(node) {
    if (ts.isFunctionDeclaration(node) && names.has(node.name?.text)) sources.push(node.getText(ast));
    ts.forEachChild(node, find);
  }
  find(ast);
  assert.equal(sources.length, names.size);
  assert.match(app, /<VoiceInsertionUndo destination=\{composerMode\} blocked=\{blocked\} onUndo=\{\(\) => undoVoiceInsertion\(voiceInsertion\)\}/);
  const { outputText } = ts.transpileModule(sources.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
  const bind = new Function("chat", "task", "appendReviewedText", `
    let composerMode = "chat", command = task, chatDraft = chat, voiceReview = null, blocked = false, voiceTaskDraft = false, focused = 0;
    let visibleReceipt = null;
    const voiceInsertionRef = { current: null }, commandInputRef = { current: { focus() { focused++; } } };
    const setVoiceInsertion = value => { visibleReceipt = value; }, setVoiceTaskDraft = value => { voiceTaskDraft = value; };
    const clearVoiceReview = () => { voiceReview = null; }, setComposerMode = value => { composerMode = value; };
    const setChatDraftValue = value => { chatDraft = value; }, setCommandValue = value => { command = value; };
    ${outputText}
    return {
      get: () => ({ composerMode, command, chatDraft, voiceReview, blocked, voiceTaskDraft, visibleReceipt, focused }),
      stage: value => { voiceReview = value; }, block: value => { blocked = value; },
      insertVoiceReview, undoVoiceInsertion, setChatDraft, setCommand, setComposerMode,
    };
  `);
  const panelSource = readFileSync(new URL("../src/components/VoiceInsertionUndo.tsx", import.meta.url), "utf8");
  const compiled = ts.transpileModule(panelSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const panelModule = { exports: {} };
  new Function("require", "module", "exports", compiled)(name => {
    assert.equal(name, "react/jsx-runtime"); return jsxRuntime;
  }, panelModule, panelModule.exports);
  return { ...bind(chat, task, appendReviewedText), panel: panelModule.exports.default };
}

test("actual undo control restores only the exact prior unsent chat or task draft including whitespace", () => {
  const chat = "Merhaba\r\nİkinci satır\r\n  ", task = "Masa notu  \n";
  const f = fixture(chat, task);
  f.stage(stageVoiceReview(null, "Türkçe düzeltilen ses", "microphone"));
  assert.equal(f.insertVoiceReview("chat", "Türkçe düzeltilen metin"), true);
  let snapshot = f.get();
  assert.equal(snapshot.chatDraft, "Merhaba\r\nİkinci satır\nTürkçe düzeltilen metin");
  assert.equal(snapshot.command, task);
  assert.equal(snapshot.voiceReview, null);
  const oldChatReceipt = snapshot.visibleReceipt;
  const node = f.panel({ destination: "chat", blocked: false, onUndo: () => f.undoVoiceInsertion(oldChatReceipt) });
  const [notice, undo] = node.props.children;
  assert.equal(notice.props.role, "status");
  assert.match(notice.props.children.join(""), /sohbet taslağına eklendi.*Gönderilmedi/);
  assert.equal(undo.props.children, "Ses eklemesini geri al");
  undo.props.onClick();
  snapshot = f.get();
  assert.equal(snapshot.chatDraft, chat);
  assert.equal(snapshot.visibleReceipt, null);
  assert.equal(snapshot.command, task);

  const stillReviewed = stageVoiceReview(null, "Seçilen sözcükler dışında metin var.", "continuous");
  f.stage(stillReviewed);
  assert.equal(f.insertVoiceReview("task", "Seçilen sözcükler", true), true);
  snapshot = f.get();
  assert.equal(snapshot.voiceReview, stillReviewed);
  assert.equal(snapshot.voiceTaskDraft, true);
  assert.equal(snapshot.command, "Masa notu Seçilen sözcükler");
  const taskReceipt = snapshot.visibleReceipt;
  f.setChatDraft("Yeni sohbet, görevle ilgisiz.");
  f.setComposerMode("chat");
  f.undoVoiceInsertion(taskReceipt);
  assert.equal(f.get().command, snapshot.command, "a different composer cannot consume the task receipt");
  f.setComposerMode("task");
  f.block(true);
  assert.equal(f.panel({ destination: "task", blocked: true, onUndo: () => assert.fail() }).props.children[1].props.disabled, true);
  f.undoVoiceInsertion(taskReceipt);
  assert.equal(f.get().command, snapshot.command);
  f.block(false);
  f.undoVoiceInsertion(taskReceipt);
  assert.equal(f.get().command, task);
  assert.equal(f.get().chatDraft, "Yeni sohbet, görevle ilgisiz.");
  assert.equal(f.get().voiceTaskDraft, false);
  assert.equal(f.get().visibleReceipt, null);
  assert.equal(f.get().voiceReview, stillReviewed);
});

test("typed edits, submit-style clearing and superseding inserts cause stale undo to fail closed", () => {
  const f = fixture("Sohbet", "Görev");
  const draft = stageVoiceReview(null, "Önce bunu ekle.", "full-duplex");
  f.stage(draft);
  f.insertVoiceReview("task", "İlk ekleme", true);
  const old = f.get().visibleReceipt;
  f.setCommand("Elle değişiklik");
  f.setCommand(old.after);
  f.undoVoiceInsertion(old);
  assert.equal(f.get().command, old.after);
  assert.equal(f.get().visibleReceipt, null);
  f.insertVoiceReview("task", "İkinci ekleme", true);
  const replaced = f.get().visibleReceipt;
  f.insertVoiceReview("task", "Üçüncü ekleme", true);
  const current = f.get().visibleReceipt;
  f.undoVoiceInsertion(replaced);
  assert.equal(f.get().command, current.after);
  f.undoVoiceInsertion(current);
  assert.equal(f.get().command, current.before);
  f.insertVoiceReview("task", "Gönderilecek parça");
  const submitted = f.get().visibleReceipt;
  f.setCommand("");
  f.undoVoiceInsertion(submitted);
  assert.equal(f.get().command, "");
});
