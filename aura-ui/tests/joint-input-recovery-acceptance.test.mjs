import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSceneInputOwnership } from "../src/spatial/sceneInputOwnership.ts";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createHologramDrawSample } from "../src/components/hologramDrawSample.ts";
import { appendReviewedText, readReviewedSelection } from "../src/voice/reviewTranscript.ts";
import { createSpeechRequestTracker } from "../src/voice/speechRequestTracker.ts";

test("the joint candidate drops a superseded hand frame while preserving separate reviewed speech drafts", () => {
  const turns = [], captures = [];
  const pointer = createSceneInputOwnership();
  const draws = createHologramDrawSample(0, () => 0);
  const motion = createSceneGestureMotion(change => turns.push(change), () => draws.discardHand());
  const track = createSpeechRequestTracker();
  const gesture = { yaw: 0.13, pitch: 0, selection: null, lost: false };
  const recognition = "Ankara’ya döndüğümü yaz.\nCuma raporunu taslakta bırak.";
  const cut = recognition.indexOf("\n");
  const selection = (from, to) => readReviewedSelection({
    value: recognition, selectionStart: from, selectionEnd: to,
  }, recognition);
  const event = id => ({ pointerId: id, clientX: 12, clientY: 22, isPrimary: true, button: 0 });
  const replyId = "00000000-0000-4000-8000-000000000001";
  track.add(replyId, 10);
  assert.ok(motion.observe(gesture, 20)); draws.acceptHand(20);
  assert.ok(pointer.begin(event(3), id => captures.push(id)));
  motion.reset();
  assert.equal(pointer.acceptsHand(), false);
  assert.equal(pointer.end(event(6), true), null);
  const chat = appendReviewedText("Not:", selection(0, cut).part);
  motion.advance(35); draws.drawHand(35);
  assert.deepEqual(turns, []);
  assert.deepEqual(pointer.end(event(3), false), { pick: false });
  assert.equal(pointer.acceptsHand(), true);
  assert.ok(motion.observe(gesture, 40)); draws.acceptHand(40);
  motion.advance(60); draws.drawHand(60);
  assert.equal(turns.length, 1);
  assert.deepEqual(captures, [3]);
  assert.deepEqual(draws.finish(10_000).gestureToDraw, { count: 1, p95Ms: 20 });
  const task = appendReviewedText("", selection(cut + 1, recognition.length).part);
  assert.equal(chat, "Not: Ankara’ya döndüğümü yaz.");
  assert.equal(task, "Cuma raporunu taslakta bırak.");
  assert.equal(track.consume(replyId, 61), true);
  assert.equal(track.consume(replyId, 62), false);

  const read = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  assert.match(read("components/DynamicHologram3D.tsx"), /input\.begin\(event, id => canvas\.setPointerCapture\(id\)\)\) return;\s*resetLiveHand\.current\(\)/);
  assert.match(read("components/DynamicHologram3D.tsx"), /canvas\.addEventListener\("lostpointercapture", up\)/);
  assert.match(read("components/DynamicHologram3D.tsx"), /zoomLiveHand\.current = delta => \{\s*if \(handMayMove\(\)\)/);
  assert.match(read("App.tsx"), /onSelection=\{\(destination, part\) => insertVoiceReview\(destination, part, true\)\}/);
});
