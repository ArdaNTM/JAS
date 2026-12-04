import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXAMPLE_TASK_NOTE, NOTE_INPUT_LIMIT, previewNoteTasks } from "../src/notes/localTaskPreview.ts";

test("extracts only explicit unchecked list items with their original CRLF line numbers", () => {
  const note = [
    "# Plan", "Bir görev daha düşün.", "- [ ] Örneği oku", "- [X] Tamamlandı",
    "  * [ ]  Raporu incele", "> - [ ] Alıntı", "    - [ ] Kod", "8) [ ] Dosyayı not et",
    "normal [ ] metin", "- [ ] ", "- [x] kapalı",
  ].join("\r\n");
  assert.deepEqual(previewNoteTasks(note), {total: 3, tasks: [
    {line: 3, text:"Örneği oku", shortened:false},
    {line: 5, text:"Raporu incele", shortened:false},
    {line: 8, text:"Dosyayı not et", shortened:false},
  ]});
  assert.equal(previewNoteTasks(EXAMPLE_TASK_NOTE).total, 2);
});

test("excludes frontmatter, comments and fenced examples even with mismatched or short closers", () => {
  const lines = [
    "---", "- [ ] metadata", "...", "<!--", "- [ ] commented", "-->", "````md",
    "- [ ] fenced", "- ````", "~~~", "```", "- [ ] still fenced", "````", "- [ ] visible",
    "~~~text", "- [ ] Still fenced at EOF",
  ];
  assert.deepEqual(previewNoteTasks(lines.join("\n")), {total:1,tasks:[{line:14,text:"visible",shortened:false}]});
});

test("shows inert labels, enforces input budgets and caps the displayed count without guessing", () => {
  const markup = "<img src=ignored>";
  assert.equal(previewNoteTasks("- [ ] " + markup).tasks[0].text, markup);
  assert.throws(() => previewNoteTasks("x".repeat(NOTE_INPUT_LIMIT + 1)));
  assert.throws(() => previewNoteTasks("x\n".repeat(501)));
  const many = previewNoteTasks(Array.from({ length: 60 }, (_, i) => "- [ ] İş " + i).join("\n"));
  assert.equal(many.total, 60);
  assert.equal(many.tasks.length, 40);
  const label = previewNoteTasks("- [ ] " + "🙂".repeat(261)).tasks[0];
  assert.equal(Array.from(label.text).length, 260);
  assert.equal(label.shortened, true);
});

test("HUD has a separate preview click and does not render active content or use storage", () => {
  const ui = readFileSync(new URL("../src/components/LocalTaskPreview.tsx", import.meta.url), "utf8");
  const engine = readFileSync(new URL("../src/notes/localTaskPreview.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<LocalTaskPreview \/>/);
  assert.match(ui, /onClick=\{inspect\}/);
  assert.match(ui, /maxLength=\{NOTE_INPUT_LIMIT\}/);
  assert.doesNotMatch(ui + engine, /fetch\(|localStorage|indexedDB|clipboard|ipcRenderer|dangerouslySetInnerHTML|<a[ >]/);
});
