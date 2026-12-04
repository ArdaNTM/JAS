import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { stageVoiceReview, voiceHudShortcut } from "../src/voice/reviewTranscript.ts";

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
    assert.match(app, new RegExp(`stageTranscript\\(directive, "${source}"\\)`));
  }
  const callback = app.slice(app.indexOf("function applyVoiceHudShortcut"), app.indexOf("  const quick"));
  assert.match(callback, /setMainView\("capabilities"\)/);
  assert.doesNotMatch(callback, /executeDirective|fetch\(|runGovernedGoal|setCommand\(/);
});


test("voice handoff stages separate drafts; only the selected form submit can dispatch", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const section = app.slice(app.indexOf("function insertVoiceReview"), app.indexOf("function applyVoiceHudShortcut"));
  assert.match(section, /setChatDraft\(append\)/);
  assert.match(section, /setCommand\(append\)/);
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
  assert.match(callback, /stageTranscript\(directive, "full-duplex"\)/);
  assert.doesNotMatch(callback, /executeDirective|postJson|runGovernedGoal/);
  assert.match(app, /if \(origin === "typed"\) setChatDraft\(""\)/);
});
