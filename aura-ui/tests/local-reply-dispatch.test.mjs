import assert from "node:assert/strict";
import test from "node:test";

import { awaitLocalReplyAcknowledgement } from "../src/voice/localReplyDispatch.ts";

test("failure of one confirmed local clip aborts only its own pending HTTP acknowledgement", async () => {
  const session = new AbortController();
  const rejectedClip = new AbortController(), freshClip = new AbortController();
  const oldReply = Promise.withResolvers(), newReply = Promise.withResolvers();
  let oldSignal, newSignal;
  const retired = [];
  const rejected = awaitLocalReplyAcknowledgement(session.signal, signal => {
    oldSignal = signal;
    return oldReply.promise;
  }, () => retired.push("old"), rejectedClip.signal);
  const fresh = awaitLocalReplyAcknowledgement(session.signal, signal => {
    newSignal = signal;
    return newReply.promise;
  }, () => retired.push("fresh"), freshClip.signal);
  const reason = new Error("Yerel yanıt sesi oynatılamadı.");
  rejectedClip.abort(reason);
  await assert.rejects(rejected, error => error === reason);
  assert.equal(oldSignal.aborted, true);
  assert.equal(newSignal.aborted, false);
  assert.equal(session.signal.aborted, false);
  assert.deepEqual(retired, ["old"]);
  oldReply.resolve("stale success");
  newReply.resolve("fresh acknowledged");
  assert.equal(await fresh, "fresh acknowledged");
  freshClip.abort(new Error("Late complaint after exact acknowledged speech"));
  assert.equal(newSignal.aborted, false, "retire the clip listener after its ACK rather than affect later playback");
  assert.deepEqual(retired, ["old"]);
});

test("session cancellation may still retire an independently pending clip", async () => {
  const session = new AbortController(), scope = new AbortController();
  let revoked = 0;
  const request = awaitLocalReplyAcknowledgement(session.signal,
    () => new Promise(() => {}), () => { revoked++; }, scope.signal);
  session.abort();
  await assert.rejects(request, { name: "AbortError" });
  assert.equal(scope.signal.aborted, false);
  assert.equal(revoked, 1);
});
