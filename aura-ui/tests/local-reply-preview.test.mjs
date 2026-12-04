import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildDemoReply, DEMO_MESSAGES, DEMO_REPLY_MODES, getDemoMessage, MAX_REPLY_LENGTH } from "../src/mail/localReplyPreview.ts";

test("the local summary cites exact lines of built-in fictional messages", () => {
  for (const { id, label } of DEMO_MESSAGES) {
    const sample = getDemoMessage(id);
    assert.equal(sample.subject, label);
    assert.equal(sample.highlights.length, 2);
    for (const item of sample.highlights) assert.equal(item.text, sample.lines[item.line - 1]);
    sample.lines[1] = "edited by caller";
    assert.notEqual(getDemoMessage(id).lines[1], sample.lines[1]);
  }
});

test("each allowed response stays an unsent local draft without addressing or a specific commitment", () => {
  for (const { id, label } of DEMO_MESSAGES) {
    const bodies = new Set();
    for (const { id: mode } of DEMO_REPLY_MODES) {
      const draft = buildDemoReply(id, mode);
      assert.deepEqual(Object.keys(draft).sort(), ["body", "status", "subject"]);
      assert.equal(draft.status, "preview-only");
      assert.equal(draft.subject, "Ynt: " + label);
      assert.ok(draft.body.length <= MAX_REPLY_LENGTH);
      assert.doesNotMatch(draft.body, /https?:|@|14\.00|cuma|katılacağım/);
      bodies.add(draft.body);
    }
    assert.equal(bodies.size, 3);
  }
  for (const invalid of ["custom", "__proto__", "", "constructor"]) {
    assert.throws(() => buildDemoReply("meeting", invalid));
    assert.throws(() => getDemoMessage(invalid));
  }
});

test("HUD exposes explicit preview and clearing, with no email, permission, or storage side effects", () => {
  const ui = readFileSync(new URL("../src/components/LocalReplyPreview.tsx", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/mail/localReplyPreview.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<LocalReplyPreview \/>/);
  assert.match(ui, /onClick=\{\(\) => setDraft\(buildDemoReply\(selected, mode\)\)\}/);
  assert.match(ui, /maxLength=\{MAX_REPLY_LENGTH\}/);
  assert.match(ui, /Taslağı temizle/);
  assert.doesNotMatch(ui + source, /fetch\(|localStorage|indexedDB|mailto:|navigator\.clipboard|ipcRenderer|type="submit"|<form\b|<a[ >]/);
});
