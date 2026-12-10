import test from "node:test";
import assert from "node:assert/strict";
import { createReplyTicketLifecycle } from "../src/voice/replyTicketLifecycle.ts";

const clip = number => `12345678-9abc-4def-b012-${number.toString(16).padStart(12, "0")}`;
const issue = (lane, number, now=10, session="session") => {
  const request = lane.reserve(session, clip(number), now);
  assert.ok(request);
  assert.equal(lane.issue(request, now), true);
  return request;
};

test("a draft is not eligible until dispatch, and a duplicate Ready cannot decode or start", () => {
  const lane = createReplyTicketLifecycle();
  const part = lane.reserve("session", clip(1), 0);
  assert.ok(part);
  assert.equal(lane.target("session", 1), null);
  assert.equal(lane.accept("session", clip(1), 1), null);
  assert.equal(lane.configure(part, { index: 0 }), true);
  assert.equal(lane.issue(part, 2), true);
  assert.equal(lane.issue(part, 2), false);
  assert.equal(lane.configure(part, { index: 1 }), false);
  assert.equal(lane.accept("wrong-session", clip(1), 2), null);
  const event = lane.accept("session", clip(1), 2);
  assert.equal(event.ticket, part);
  assert.deepEqual(event.details, { index: 0 });
  assert.equal(event.playback.signal.aborted, false);
  assert.equal(lane.accept("session", clip(1), 3), null);
  assert.equal(lane.schedule({ ...part }), false, "renderer must hold exact origin identity");
  assert.equal(lane.schedule(part), true);
  assert.equal(lane.schedule(part), false);
  assert.equal(lane.playing("wrong-session"), null);
  assert.equal(lane.playing("session"), clip(1));
  assert.equal(lane.release(part), true);
  assert.equal(lane.release(part), false);
  assert.equal(lane.playing("session"), null);
  assert.equal(lane.target("session", 4), null);
});

test("in-order cut authority follows actual dispatch, not reservation, timestamp or playback order", () => {
  const lane = createReplyTicketLifecycle();
  const a = lane.reserve("session", clip(1), 10);
  const b = issue(lane, 2, 10);
  assert.equal(lane.issue(a, 10), true);
  assert.equal(lane.target("session", 10), a.requestId);
  assert.equal(lane.stop("wrong", a.requestId), null);
  assert.equal(lane.target("session", 10), a.requestId);
  assert.deepEqual(lane.stop("session", a.requestId), { details: undefined, wasPlaying:false });
  assert.equal(lane.target("session", 10), b.requestId);
});

test("exact stop revokes event/playback before synchronous listeners, preserving older issued work", () => {
  const lane = createReplyTicketLifecycle();
  const a = issue(lane, 1);
  const b = issue(lane, 2);
  const c = issue(lane, 3);
  const aArrival = lane.accept("session", a.requestId, 20);
  assert.equal(lane.schedule(a), true);
  const bArrival = lane.accept("session", b.requestId, 20);
  let reentered = false;
  bArrival.playback.signal.addEventListener("abort", () => {
    reentered = true;
    assert.equal(lane.stop("session", b.requestId), null);
    assert.equal(lane.accept("session", b.requestId, 20), null);
    assert.equal(lane.schedule(b), false);
    assert.equal(lane.target("session", 20), a.requestId);
  });
  assert.equal(lane.stop("session", c.requestId).wasPlaying, false);
  assert.equal(lane.stop("session", b.requestId).wasPlaying, false);
  assert.ok(reentered);
  assert.equal(lane.playing("session"), a.requestId);
  assert.equal(aArrival.playback.signal.aborted, false);
  assert.equal(lane.stop("session", a.requestId).wasPlaying, true);
  assert.equal(aArrival.playback.signal.aborted, true);
  assert.equal(lane.target("session", 20), null);
});

for (const negotiated of [false, true]) {
  test(`bad ACK after Ready obeys only its own eligibility; negotiated=${negotiated}`, () => {
    const lane = createReplyTicketLifecycle();
    const active = issue(lane, 1);
    const queued = issue(lane, 2);
    const pending = issue(lane, 3);
    const a = lane.accept("session", active.requestId, 40);
    const b = lane.accept("session", queued.requestId, 40);
    assert.equal(lane.schedule(active), true);
    assert.equal(lane.refuseTransport(active, negotiated), false, "late ACK cannot act as audio stop");
    assert.equal(lane.refuseTransport(pending, negotiated), true);
    assert.equal(lane.accept("session", pending.requestId, 40), null);
    assert.equal(lane.refuseTransport(queued, negotiated), negotiated);
    assert.equal(b.playback.signal.aborted, negotiated);
    assert.equal(a.playback.signal.aborted, false);
    assert.equal(lane.target("session", 42), negotiated ? active.requestId : queued.requestId);
    assert.equal(lane.playing("session"), active.requestId);
  });
}

test("bound, expiry, expired Ready, unknown evidence and request reuse are fail-closed", () => {
  const lane = createReplyTicketLifecycle();
  assert.equal(lane.reserve("", clip(1), 0), null);
  assert.equal(lane.reserve("session", "local string", 0), null);
  assert.equal(lane.reserve("session", clip(1) + "\n", 0), null);
  assert.equal(lane.reserve("session", clip(1), NaN), null);
  const first = issue(lane, 1, 0);
  const arrival = lane.accept("session", first.requestId, 31);
  assert.equal(lane.schedule(first), true);
  for (let i=2;i<=32;i++) issue(lane, i, 31);
  assert.equal(lane.reserve("session", clip(33), 31), null);
  assert.equal(lane.reserve("session", clip(1), 31), null);
  assert.equal(lane.accept("session", clip(31), 120_031), null);
  assert.equal(lane.target("session", 120_031), first.requestId, "an accepted source does not expire as an undelivered event");
  const reused = issue(lane, 31, 120_031);
  assert.equal(lane.refuseTransport({ ...reused }, true), false);
  assert.equal(lane.target("session", 120_031), reused.requestId);
  lane.clear();
  assert.equal(arrival.playback.signal.aborted, true);
  assert.equal(lane.target("session", 120_032), null);
  const newPart = issue(lane, 31, 120_033, "new-session");
  assert.equal(lane.release(reused), false);
  assert.equal(lane.accept("session", reused.requestId, 120_033), null);
  assert.equal(lane.accept("new-session", newPart.requestId, 120_033).ticket, newPart);
});

test("session clear privately drops all targets ahead of any synchronous browser stop", () => {
  const lane = createReplyTicketLifecycle();
  const a = issue(lane, 1);
  const b = issue(lane, 2);
  const aArrival = lane.accept("session", a.requestId, 20);
  const bArrival = lane.accept("session", b.requestId, 20);
  lane.schedule(a);
  for (const { playback, ticket } of [aArrival, bArrival]) {
    playback.signal.addEventListener("abort", () => {
      assert.equal(lane.target("session", 20), null);
      assert.equal(lane.playing("session"), null);
      assert.equal(lane.release(ticket), false);
    });
  }
  lane.clear();
  assert.equal(aArrival.playback.signal.aborted, true);
  assert.equal(bArrival.playback.signal.aborted, true);
});
