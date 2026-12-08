import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasLocalTurnEnd, readLocalVoiceTurn } from "../src/voice/localVoiceTurnAcceptance.ts";

test("only the current recorder with monotonic detector timestamps can submit", () => {
  const recorder = {}, other = {};
  assert.equal(hasLocalTurnEnd(recorder, null), false);
  assert.equal(hasLocalTurnEnd(recorder, { recorder: other, lastVoiceAt: 10, stoppedAt: 900 }), false);
  assert.equal(hasLocalTurnEnd(recorder, { recorder, lastVoiceAt: 900, stoppedAt: 10 }), false);
  assert.equal(hasLocalTurnEnd(recorder, { recorder, lastVoiceAt: 0, stoppedAt: Infinity }), false);
  assert.equal(hasLocalTurnEnd(recorder, { recorder, lastVoiceAt: 10, stoppedAt: 900 }), true);
});

test("rejects ASR punctuation/noise and malformed payloads but retains Turkish and numeric replies", () => {
  for (const rejected of [null, {}, 5, "  ", "…?!", "🎵", "\u200b—", "〔♪〕"])
    assert.equal(readLocalVoiceTurn(rejected), "");
  for (const [value, expected] of [["  Şimdi aç. ", "Şimdi aç."], [" İki yüz °  ", "İki yüz °"], ["  3  ", "3"]])
    assert.equal(readLocalVoiceTurn(value), expected);
});

test("real full-duplex paths gate prior to recorder transfer, wake and chat; PCM late errors are fenced", () => {
  const source = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  assert.match(source, /if \(!hasLocalTurnEnd\(recorder, end\)\) \{[\s\S]*?return;\s*\}[\s\S]*?blob\.arrayBuffer/);
  assert.match(source, /if \(sessionIdRef\.current !== id\) return null;\s*if \(autoConversation.*conversationQuietUntil\.current\)\) return null;\s*const audioBase64/);
  const review = source.slice(source.indexOf("let value = readLocalVoiceTurn(result.transcript);"),
    source.indexOf("onTranscriptRef.current(value, conversationRef.current);"));
  assert.match(review, /^let value = readLocalVoiceTurn\(result\.transcript\);[\s\S]*voiceComposerShortcut\([\s\S]*if \(transcriptWakeEnabled && value\)/);
  assert.match(review, /setTranscript\(""\);\s*setMessage\(openAddressed\(\).*\);\s*return;/);
  assert.match(source, /value = readLocalVoiceTurn\(decision\.draft\)/);
  assert.match(source, /if \(frame\.end\) \{\s*const reviewed = wakeAccepted \? readLocalVoiceTurn\(result\.transcript\) : "";[\s\S]*?onTranscriptRef\.current\(reviewed, false\)/);
  assert.match(source, /const retire = \(message = "[^"]+"\) => \{\s*if \(!currentCapture\(\)\) return;\s*pcmRetired = true;/);
  assert.match(source, /const belongsToCapture = \(\) => currentCapture\(\)[\s\S]*?checkedPcmBatch\([\s\S]*?if \(!belongsToCapture\(\)\) return;[\s\S]*?await deliverFrame/);
  assert.match(source, /controller\.signal\.addEventListener\("abort", transport\.cancel, \{ once: true \}\)/);
  const transport = readFileSync(new URL("../src/voice/acousticPcmTransport.ts", import.meta.url), "utf8");
  assert.match(transport, /await options\.send\(batch, isFresh\);\s*\} catch \{\s*if \(options\.isCurrent\(\)\) fault\(\);/);
});
