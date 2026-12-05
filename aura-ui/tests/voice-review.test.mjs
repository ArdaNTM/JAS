import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appendReviewedText, COMPOSER_TEXT_LIMIT, stageVoiceReview, voiceHudShortcut, voiceRecognitionDisplay } from "../src/voice/reviewTranscript.ts";

test("local voice shortcuts match whole Turkish phrases only", () => {
  assert.equal(voiceHudShortcut(" AURA, SİSTEM DURUMUNU GÖSTER! "), "status");
  assert.equal(voiceHudShortcut("Yetenek merkezini ac\u0327."), "capabilities");
  assert.equal(voiceHudShortcut("Aura ana ekrana dön"), "hud");
  for (const candidate of ["Sistem durumunu gösterme", "AURA şunu yaz: sistem durumunu göster",
    "AURA sistem durumunu göster ve sonra dosyaları aç", "Ana ekrana dön. Başka iş yap.", "aurasistem durumunu göster"]) {
    assert.equal(voiceHudShortcut(candidate), null, candidate);
  }
});

test("capture cannot replace a transcript already shown for review", () => {
  assert.equal(stageVoiceReview(null, " \n  ", "microphone"), null);
  const first = stageVoiceReview(null, "  Bugün hava durumu nasıl? ", "continuous");
  assert.deepEqual(first, { text: "Bugün hava durumu nasıl?", source: "continuous" });
  assert.equal(stageVoiceReview(first, "Sonradan algılanan metin", "full-duplex"), first);
});

test("each capture source stages a review and shortcuts stay on the HUD", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  for (const source of ["microphone", "continuous", "full-duplex"]) {
    assert.match(app, new RegExp(`stageTranscript\\(directive, "${source}",`));
  }
  const callback = app.slice(app.indexOf("function applyVoiceHudShortcut"), app.indexOf("  const quick"));
  assert.match(callback, /setMainView\("capabilities"\)/);
  assert.doesNotMatch(callback, /executeDirective|fetch\(|runGovernedGoal|setCommand\(/);
});


test("voice handoff stages separate drafts; only the selected form submit can dispatch", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const section = app.slice(app.indexOf("function insertVoiceReview"), app.indexOf("function applyVoiceHudShortcut"));
  assert.match(section, /appendReviewedText\(destination === "chat" \? chatDraft : command, reviewed\)/);
  assert.match(section, /if \(next === null\) return/);
  assert.match(section, /setChatDraft\(next\)/);
  assert.match(section, /setCommand\(next\)/);
  assert.doesNotMatch(section, /executeDirective|sendConversation|setAssistantDirective/);
  const localChat = app.slice(app.indexOf("function sendConversation"), app.indexOf("function handleSubmit"));
  assert.match(localChat, /turn\.conversation/);
  assert.match(localChat, /setConversationOnly\(true\)/);
  assert.doesNotMatch(localChat, /executeDirective|generateTaskPlan|submitTask|setHologramTarget/);
});

test("continuous conversation can send only to local chat and does not erase typed drafts", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const callback = app.slice(app.indexOf("const fullDuplex = useFullDuplexAura"), app.indexOf("const handleVoiceStatus"));
  assert.match(callback, /!liveConversation \|\| !sendConversation\(directive, "live"\)/);
  assert.match(callback, /stageTranscript\(directive, "full-duplex", \{ kind: "aura-session" \}\)/);
  assert.doesNotMatch(callback, /executeDirective|postJson|runGovernedGoal/);
  assert.match(app, /if \(origin === "typed"\) setChatDraft\(""\)/);
});

test("reviewed Turkish text is appended only when the selected composer has space", () => {
  assert.equal(appendReviewedText("Yazdığım   ", "  mavi ışık  "), "Yazdığım mavi ışık");
  assert.equal(appendReviewedText("", "hızlı bir düzeltme"), "hızlı bir düzeltme");
  assert.equal(appendReviewedText("Silinmemeli", "  "), null);
  const draft = "a".repeat(COMPOSER_TEXT_LIMIT - 2);
  assert.equal(appendReviewedText(draft, "ğ"), draft + " ğ");
  assert.equal(appendReviewedText(draft, "ış"), null);
  assert.equal(appendReviewedText("", "ş".repeat(COMPOSER_TEXT_LIMIT + 1)), null);
});

test("HUD exposes editable recognition review and explicit corrected draft handoff", () => {
  const ui = readFileSync(new URL("../src/components/VoiceTranscriptReview.tsx", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(ui, /<textarea[^>]*value=\{reviewed\}/s);
  assert.match(ui, /setReviewed\(pending.text\)/);
  assert.match(ui, /onClick=\{\(\) => onChat\(handoff\)\}/);
  assert.match(ui, /onClick=\{\(\) => onTask\(handoff\)\}/);
  assert.match(ui, /!currentExcerpt && reviewed === pending.text \? voiceHudShortcut\(pending.text\) : null/);
  assert.match(app, /onTask=\{reviewed => insertVoiceReview\("task", reviewed\)\}/);
});

test("recognition labels distinguish local metadata from a browser fallback or an unspecified session engine", () => {
  const local = voiceRecognitionDisplay({ kind: "local-faster-whisper", reportedLanguage: " tr-TR " });
  assert.equal(local.label, "Yerel Faster-Whisper");
  assert.match(local.detail, /Türkçe.*doğruluk puanı değildir/);
  const localEnglish = voiceRecognitionDisplay({ kind: "local-faster-whisper", reportedLanguage: "en" });
  assert.match(localEnglish.detail, /Core dil etiketi: en\./);
  for (const invalid of ["a <script>tr", "\u0001TR", "", {}, undefined]) {
    assert.equal(voiceRecognitionDisplay({ kind: "local-faster-whisper", reportedLanguage: invalid }).detail,
      "Core kullanılabilir bir dil etiketi vermedi.");
  }
  assert.match(voiceRecognitionDisplay({ kind: "browser-recognition" }).detail, /doğrulanmadı/);
  assert.match(voiceRecognitionDisplay({ kind: "aura-session" }).detail, /belirtilmedi/);
});

test("capture path supplies its own evidence and a late capture cannot relabel a review", () => {
  const fallback = stageVoiceReview(null, "Önceki tanıma", "microphone", { kind: "browser-recognition" });
  assert.equal(fallback.recognition.label, "Tarayıcı ses tanıma");
  const evidence = { kind: "local-faster-whisper", reportedLanguage: "tr" };
  assert.equal(stageVoiceReview(fallback, "Yeni tanıma", "continuous", evidence), fallback);
  assert.equal(stageVoiceReview(null, "   ", "continuous", evidence), null);
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../src/voice/useAuraVoice.ts"), /onDirective\(normalizeDirective\(transcript\), \{ kind: "browser-recognition" \}\)/);
  assert.match(read("../src/voice/useAuraVoice.ts"), /onDirective\(normalizeDirective\(result.text\), \{ kind: "local-faster-whisper", reportedLanguage: result.language \}\)/);
  assert.match(read("../src/voice/useContinuousAuraVoice.ts"), /onDirectiveRef.current\(transcript, \{ kind: "local-faster-whisper", reportedLanguage: result.language \}\)/);
  assert.match(read("../src/components/VoiceTranscriptReview.tsx"), /Tanıma kaynağı: \{pending.recognition.label\}/);
});
