import { test } from "node:test";
import assert from "node:assert/strict";
import { voiceComposerShortcut } from "../src/voice/voiceComposerShortcut.ts";
import { flush, mountVoice } from "./local-voice-hook-fixture.mjs";

test("only addressed complete Turkish commands match without opening from quotation or ambient speech", () => {
  for (const phrase of ["Hey AURA, sohbeti aç", "HEY AURA: Yazı panelini aç!", "Hey Aura sohbet panelini aç…"]) {
    assert.equal(voiceComposerShortcut(phrase, false), true, phrase);
  }
  for (const phrase of ["Sohbeti aç", "Abim Hey AURA sohbeti aç dedi", "AURA sohbeti aç", "Hey AURA: sohbeti aç ve gönder",
    "“Hey AURA sohbeti aç”", "Hey AURA\nsohbeti aç", "Hey AURA\tsohbeti aç", "Hey AURA sohbeti aç\u202e"]) {
    assert.equal(voiceComposerShortcut(phrase, false), false, phrase);
  }
  assert.equal(voiceComposerShortcut("Sohbeti aç", true), true);
  assert.equal(voiceComposerShortcut("Sohbeti aç dedim", true), false);
  assert.equal(voiceComposerShortcut("Hey AURA, sohbeti açar mısın?", false), true);
  assert.equal(voiceComposerShortcut("Lütfen yazı panelini aç.", true), true);
  assert.equal(voiceComposerShortcut("Sohbet panelini açabilir misin?", true), true);
  for (const phrase of [
    "Sohbeti açma", "‘Sohbeti açar mısın’ dedim", "Sohbeti açar mısın ve linki gönder",
    "Sohbeti açabilir misin diye sordum", "Yazı panelini açmadan cevap ver",
  ]) assert.equal(voiceComposerShortcut(phrase, true), false, phrase);
});

async function captures(mode, phrases, openAddressedComposer, onTranscript) {
  let now = 0;
  let ui = mountVoice({ clock: { now: () => now }, localConversation: true, echoCancellation: true,
    openAddressedComposer, onTranscript });
  try {
    ui.stream.onopen();
    await ui.render().start(mode === "wake" ? "transcript" : false, mode !== "wake", mode === "headset");
    for (const recognized of phrases) {
      const result = ui.holdRecognition();
      now += 45;
      ui.microphoneFrame(.12);
      ui.recorders.at(-1).ondataavailable({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])]) });
      for (let i = 0; i < (mode === "headset" ? 11 : 18); i++) {
        now += 50; ui.microphoneFrame(0);
      }
      await flush(); result.resolve(recognized); await flush();
    }
    return ui.render().message;
  } finally { ui.dispose(); }
}

test("actual headset hook consumes the local action before chat and rejects quoted speech", async () => {
  let openings = 0;
  const result = await captures("headset", ["Abim Hey AURA sohbeti aç dedi", "Hey AURA, sohbeti aç"],
    () => { openings++; return true; }, () => assert.fail("No conversation or draft"));
  assert.equal(openings, 1);
  assert.equal(result, "Yazı paneli açıldı.");
});

test("consented text wake window consumes the command, and a busy panel never causes sending", async () => {
  let openings = 0;
  const result = await captures("wake", ["Sohbeti aç", "Hey AURA", "Yazı panelini aç"],
    () => { openings++; return false; }, () => assert.fail("No fallback model turn or draft"));
  assert.equal(openings, 1);
  assert.equal(result, "Yazı paneli şimdi açılamıyor.");
});

test("ordinary continuous conversation does not acquire a new local interaction permission", async () => {
  const calls = [];
  await captures("ordinary", ["Hey AURA, sohbeti aç"], () => assert.fail("No action without wake mode"),
    (...args) => calls.push(args));
  assert.deepEqual(calls, [["Hey AURA, sohbeti aç", true]]);
});
