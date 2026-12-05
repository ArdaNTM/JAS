import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { previewTranscriptTasks } from "../src/notes/localTaskPreview.ts";

test("speaker can mark tasks with plain Turkish or explicit Markdown, retaining exact source and text", () => {
  const result = previewTranscriptTasks([
    "Yarın rapor var.",
    "AURA, görev ekle: özetini yaz.",
    "YAPILACAK: Notları Yönet",
    "  - [ ] Son taslağı hazırla",
    "not alma: bu satır görev değil",
    "Görev ekleme ihtiyacımız var.",
    "Görev eklemedim.",
    "AURA, görev ekle \"dedi\".",
    "> Görev ekle: alıntı",
    "Sistem durumunu göster.",
    "not al - Görüşme kartını güncelle",
    "Yapılacak bir şey yok.",
    "Not al demedim.",
    "Görev ekle bana mı dedin?",
  ].join("\r\n"));
  assert.deepEqual(result.tasks.map(task => [task.line, task.text]), [
    [2, "özetini yaz."], [3, "Notları Yönet"], [4, "Son taslağı hazırla"], [11, "Görüşme kartını güncelle"],
  ]);
});

test("excludes fenced and commented markers, and bounds review without altering source positions", () => {
  const result = previewTranscriptTasks([
    "~~~text", "görev ekle: örnek", "~~~", "<!--", "görev ekle: gizli", "-->",
    "görev ekle: " + "🙂".repeat(261),
  ].join("\n"));
  assert.equal(result.tasks[0].line, 7);
  assert.equal(result.tasks[0].shortened, true);
  assert.equal(Array.from(result.tasks[0].text).length, 260);
  assert.throws(() => previewTranscriptTasks("x\n".repeat(501)));
});

test("voice review uses only the pending transcript and explicit local task action", () => {
  const voice = readFileSync(new URL("../src/components/VoiceTranscriptReview.tsx", import.meta.url), "utf8");
  const task = readFileSync(new URL("../src/components/TranscriptTaskReview.tsx", import.meta.url), "utf8");
  const note = readFileSync(new URL("../src/components/LocalTaskPreview.tsx", import.meta.url), "utf8");
  assert.match(voice, /!blocked && <details>[\s\S]*?<TranscriptTaskReview key=\{revision\} text=\{reviewed\}/);
  assert.match(note, /key=\{revision\} text=\{note\}/);
  assert.match(task, /onClick=\{review\}/);
  assert.match(task, /readOnly value=\{draft\}/);
  assert.doesNotMatch(task, /fetch\(|localStorage|navigator\.clipboard|speechSynthesis|executeDirective/);
});
