import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localEventChime } from "../src/voice/localEventChime.ts";

test("fixed PCM chimes are short and distinct without embedding any event payload or key", async () => {
  const tone = localEventChime("terminal:secret-one"), approval = localEventChime("approval:secret-two");
  assert.equal(tone.type, "audio/wav");
  assert.deepEqual(await tone.arrayBuffer(), await localEventChime("research:secret-three").arrayBuffer());
  assert.deepEqual(await approval.arrayBuffer(), await localEventChime("approval:other-id").arrayBuffer());
  assert.notDeepEqual(await tone.arrayBuffer(), await approval.arrayBuffer());
  for (const [clip, ms] of [[tone, 88], [approval, 212]]) {
    const bytes = await clip.arrayBuffer(), view = new DataView(bytes);
    assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), "RIFF");
    assert.equal(view.getUint32(24, true), 16_000);
    assert.equal(view.getUint32(40, true), ms * 16 * 2);
    assert.equal(view.getInt16(44, true), 0);
    assert.equal(view.getInt16(view.byteLength - 2, true), 0);
    const sample = Array.from({ length: (view.byteLength - 44) / 2 }, (_, i) => Math.abs(view.getInt16(44 + i * 2, true)));
    assert.ok(Math.max(...sample) <= 4600 && Math.max(...sample) > 4000);
  }
});

test("HUD chime choice reuses opt-in playback, quiet hours, dedup and cancel rather than TTS", () => {
  const hook = readFileSync(new URL("../src/voice/useEventAnnouncements.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(hook, /if \(run.style === "chime"\) \{\s*if \(!valid\(\)\) return;\s*clip = localEventChime\(notice.key\);\s*\} else \{\s*const audio = await synthesizeLocalSpeech/);
  assert.match(hook, /run\.seen\.has\(item\.key\)/);
  assert.match(hook, /aura:voice-mute/);
  assert.match(hook, /&& !isVoiceQuietHour\(new Date\(\)\.getHours\(\)\)/);
  assert.match(app, /disabled=\{announcements.enabled \|\| !speechEnabled\}[\s\S]+?value="chime"/);
});
