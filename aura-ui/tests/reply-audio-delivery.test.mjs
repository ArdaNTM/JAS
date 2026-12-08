import test from "node:test";
import assert from "node:assert/strict";
import { createReplyAudioDelivery, observeReplyAudioBatch } from "../src/voice/replyAudioDelivery.ts";

function fixture() {
  const timers = new Map(), stale = new Map(), updates = [];
  let next = 0;
  const delivery = createReplyAudioDelivery({
    start(fn, ms) { const id = ++next; timers.set(id, {fn, ms}); stale.set(id, fn); return id; },
    cancel(id) { timers.delete(id); },
  });
  const add = id => delivery.add(id, result => updates.push([id,result]));
  const expire = id => { timers.delete(id); stale.get(id)?.(); };
  return { delivery, timers, updates, add, expire };
}

test("HTTP acknowledgement does not settle scheduling; no-event expiry revokes one ticket", () => {
  const { delivery, updates, timers, add, expire } = fixture();
  const missing = [];
  assert.equal(add("t1"), true);
  assert.equal(add("t2"), true);
  delivery.acknowledge("t1", () => missing.push("t1"));
  delivery.acknowledge("t1", () => assert.fail("duplicate ack"));
  delivery.acknowledge("t2", () => assert.fail("arrived"));
  assert.equal(timers.size, 2);
  assert.equal(timers.get(1).ms, 4000);
  assert.deepEqual(updates, []);
  delivery.queued("t2");
  expire(2); // callback escaping cancellation still cannot change its ticket
  expire(1);
  assert.deepEqual(missing, ["t1"]);
  assert.deepEqual(updates, [["t1","unavailable"]]);
  assert.equal(delivery.settle("t1", "scheduled"), false);
  assert.equal(delivery.settle("t2", "scheduled"), true);
  assert.deepEqual(updates, [["t1","unavailable"],["t2","scheduled"]]);
});

test("queued audio may schedule later without timing out; ready-before-ACK is valid", () => {
  const { delivery, timers, updates, add } = fixture();
  add("q"); add("r");
  delivery.queued("q");
  delivery.acknowledge("q", () => assert.fail("queue has audio data"));
  delivery.queued("r");
  delivery.settle("r", "scheduled");
  delivery.acknowledge("r", () => assert.fail("already scheduled"));
  assert.equal(timers.size, 0);
  assert.deepEqual(updates, [["r","scheduled"]]);
  delivery.settle("q", "unavailable");
  assert.deepEqual(updates, [["r","scheduled"],["q","unavailable"]]);
});

test("bounded registry settles when the exact current session is cleared, without reviving stale timers", () => {
  const { delivery, timers, updates, add, expire } = fixture();
  for (let i=0;i<32;i++) assert.equal(add(String(i)),true);
  assert.equal(add("overflow"),false);
  assert.equal(add("0"),false);
  delivery.acknowledge("0", () => assert.fail("stale"));
  delivery.clear();
  assert.equal(timers.size,0);
  assert.equal(updates.length,32);
  assert.ok(updates.every(row=>row[1]==="interrupted"));
  add("0");
  expire(1);
  assert.equal(updates.length,32);
  assert.equal(delivery.settle("0","scheduled"),true);
});

test("a missing section cannot be hidden by another successful section", async () => {
  const batch = observeReplyAudioBatch(new AbortController().signal);
  const a = batch.reserve(), b = batch.reserve(), c = batch.reserve();
  b("scheduled");
  a("unavailable");
  b("interrupted"); // immutable per section
  let published = false;
  const outcome = batch.complete().then(value => { published = true; return value; });
  await Promise.resolve();
  assert.equal(published,false);
  c("scheduled");
  assert.equal(await outcome,"partial");
});

test("explicit interruption releases outstanding observations without an error or duration", async () => {
  const cancel = new AbortController();
  const batch = observeReplyAudioBatch(cancel.signal);
  const after = batch.reserve();
  const outcome = batch.complete();
  cancel.abort();
  assert.equal(await outcome,"interrupted");
  after("unavailable");
  const next = observeReplyAudioBatch(new AbortController().signal);
  const section = next.reserve();
  section("scheduled");
  assert.equal(await next.complete(),"scheduled");
});

test("when no section can start, report absence rather than partial sound", async () => {
  const batch = observeReplyAudioBatch(new AbortController().signal);
  const a = batch.reserve(), b = batch.reserve();
  a("unavailable"); b("unavailable");
  assert.equal(await batch.complete(),"unavailable");
});
