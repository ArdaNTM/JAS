import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { appendReviewedText, COMPOSER_TEXT_LIMIT, readReviewedSelection } from "../src/voice/reviewTranscript.ts";

function choose(snapshot, start, end, value = snapshot.replace(/\r\n?/gu, "\n")) {
  return readReviewedSelection({ value, selectionStart: start, selectionEnd: end }, snapshot);
}

test("corrected selection preserves Turkish letters and visible paragraph breaks, and rejects stale or partial graphemes", () => {
  const snapshot = "İlk bölüm.\r\nÇığ 🌧️ düştü.\r\nSon bölüm.";
  const visible = snapshot.replace(/\r\n/gu, "\n");
  const part = "Çığ 🌧️ düştü.\nSon bölüm.";
  const selection = choose(snapshot, visible.indexOf(part), visible.length);
  assert.deepEqual(selection, { snapshot, part });
  assert.equal(appendReviewedText("Yazılmış metin", selection.part), "Yazılmış metin\n" + part);
  assert.equal(choose(snapshot, 0, visible.length, visible.replace("Çığ", "Çiğ")), null);
  const mark = "a\u0302da";
  assert.equal(choose(mark, 1, mark.length), null);
  assert.equal(choose(mark, 0, 1), null);
  assert.equal(choose("🎧ses", 1, 5), null);
  assert.equal(choose("ses", 0, 0), null);
  assert.equal(choose("!? …", 0, 4), null);
  assert.equal(choose("ses", -1, 3), null);
});

test("production selected handoff dispatches only an explicit slice, fails closed when stale, full or blocked", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Handoff } = await vite.ssrLoadModule("/src/components/VoiceSelectionHandoff.tsx");
    const { default: Review } = await vite.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const chatPart = "Ankara’ya döndüğümü yaz.";
    const taskPart = "Cuma günkü raporu taslakta bırak.";
    const reviewed = chatPart + "\n" + taskPart;
    const selection = choose(reviewed, 0, chatPart.length);
    const taskSelection = choose(reviewed, reviewed.indexOf(taskPart), reviewed.length);
    const drafts = { chat: "Giriş", task: "Önceki görev" }, actions = [];
    const props = { reviewed, selection, chatDraft: drafts.chat, taskDraft: drafts.task, blocked: false,
      onInsert: (destination, part) => {
        actions.push([destination, part]);
        drafts[destination] = appendReviewedText(drafts[destination], part);
      } };
    const actionsOf = extra => Handoff({ ...props, ...extra }).props.children[2].props.children.map(child => child.props);
    assert.deepEqual(actions, []);
    actionsOf({})[0].onClick();
    actionsOf({ selection: taskSelection, chatDraft: drafts.chat })[1].onClick();
    assert.deepEqual(actions, [["chat", chatPart], ["task", taskPart]]);
    assert.deepEqual(drafts, { chat: "Giriş " + chatPart, task: "Önceki görev " + taskPart });
    assert.equal(taskSelection.snapshot, selection.snapshot);
    for (const extra of [{ reviewed: "Metin değişti." }, { blocked: true }, { chatDraft: "a".repeat(COMPOSER_TEXT_LIMIT), taskDraft: "a".repeat(COMPOSER_TEXT_LIMIT) }]) {
      for (const button of actionsOf(extra)) {
        assert.equal(button.disabled, true);
        button.onClick();
      }
    }
    assert.equal(actions.length, 2);
    const html = renderToStaticMarkup(createElement(Review, { pending: { text: reviewed, source: "microphone" },
      blocked: false, chatDraft: "", taskDraft: "", onChat: () => assert.fail(), onTask: () => assert.fail(),
      onDiscard: () => assert.fail(), onShortcut: () => assert.fail(), onSelection: () => assert.fail() }));
    assert.match(html, /disabled="">Seçili bölümü sohbete ekle/);
    assert.match(html, /disabled="">Seçili bölümü görev taslağına ekle/);
    assert.doesNotMatch(html, /type="submit"/);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /onSelection=\{\(destination, part\) => insertVoiceReview\(destination, part, true\)\}/);
    const insert = app.slice(app.indexOf("  function insertVoiceReview"), app.indexOf("  function navigateHudShortcut"));
    assert.match(insert, /if \(!keepReview\) \{\s*setVoiceReview\(null\)/);
    assert.doesNotMatch(insert, /execute|fetch|submit|sendConversation/);
  } finally { await vite.close(); }
});
