import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSpeechRequestTracker } from "../src/voice/speechRequestTracker.ts";

const id = n => "00000000-0000-4000-8000-" + n.toString(16).padStart(12, "0");

test("a late old or untagged audio event cannot consume a new request after clear", () => {
  const track = createSpeechRequestTracker();
  assert.equal(track.add(id(1), 1), true);
  track.clear();
  assert.equal(track.add(id(2), 3), true);
  for (const old of [undefined, id(1), id(3)]) assert.equal(track.consume(old, 4), false);
  assert.equal(track.consume(id(2), 4), true);
  assert.equal(track.consume(id(2), 5), false);
});
test("request identities validate, expire, revoke, and fail closed at the pending bound", () => {
  const track = createSpeechRequestTracker();
  assert.equal(track.add("unbounded", 0), false);
  for (let n = 0; n < 32; n++) assert.equal(track.add(id(n), 0), true);
  assert.equal(track.add(id(32), 1), false);
  track.revoke(id(1));
  assert.equal(track.consume(id(1), 1), false);
  assert.equal(track.add(id(32), 2), true);
  assert.equal(track.consume(id(4), 120_000), false);
  assert.equal(track.consume(id(32), 120_000), true);
});
test("production browser includes the request ID before POST and checks it before decoding legacy/foreign results", () => {
  const source = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  assert.match(source, /speechRequests\.current\.add\(requestId, performance\.now\(\)\)[\s\S]*?\/api\/speech\/sessions\/speak"[\s\S]*?speech_request_id: requestId/);
  assert.match(source, /if \(result\?\.speech_request_id !== requestId \|\| \(earlyAdvance && result\.session_id !== id\)\) \{\s*revoke\(\)/);
  assert.match(source, /function revoke\(\) \{\s*revoked = true;\s*speechRequests\.current\.revoke\(requestId\);\s*speechSchedules\.current\.delete\(requestId\)/);
  assert.match(source, /const requestId = data\.speech_request_id;\s*if \(typeof requestId !== "string" \|\| !speechRequests\.current\.consume\(requestId, performance\.now\(\)\)\) return;[\s\S]*?decodeBase64\(encoded, mimeType\)/);
  assert.match(source, /playbackEpoch\.current \+= 1;\s*replyContextClaims\.current\.clear\(reason\);\s*speechRequests\.current\.clear\(\)/);
});
