import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { microphoneErrorTr, transcriptionErrorTr } from "../src/voice/voiceMessagesTr.ts";

test("microphone and local speech fallback never echo unknown provider or browser language", () => {
  const unknown = Error("Peripheral audio device failed in a private folder.");
  assert.match(microphoneErrorTr(unknown), /Mikrofona erişilemedi/);
  assert.match(microphoneErrorTr(new DOMException("Permission denied", "NotAllowedError")), /Mikrofon izni verilmedi/);
  assert.match(microphoneErrorTr(new DOMException("Not found", "NotFoundError")), /mikrofon bulunamadı/);
  assert.match(transcriptionErrorTr(unknown), /Ses metne dönüştürülemedi/);
  assert.match(transcriptionErrorTr({code:"stt_model_load_failed", message:"Unexpected English"}), /Ses|ses tanıma modeli yüklenemedi/);
  assert.doesNotMatch([microphoneErrorTr(unknown), transcriptionErrorTr(unknown)].join(), /Peripheral|private folder/);
});

test("HUD's actual voice hook maps raw failures through Turkish messages; document stays tr-TR", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const source = read("../src/voice/useAuraVoice.ts");
  assert.match(source, /setMessage\(transcriptionErrorTr\(cause\)\)/);
  assert.match(source, /setMessage\(microphoneErrorTr\(cause\)\)/);
  assert.match(read("../index.html"), /<html lang="tr-TR">/);
  assert.match(read("../src/components/SystemDrawer.tsx"), /AURA \/\/ YÖNETİM PANELİ/);
});
