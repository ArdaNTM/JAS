import test from "node:test";
import assert from "node:assert/strict";
import { checkedPcmBatch, checkedSinglePcm, orderedAcousticPcmTransport, pcmWireFrame, watchAcousticInput } from "../src/voice/acousticPcmTransport.ts";

const frame = (receivedAt, end = false, epoch = 0, index = receivedAt) => ({
  frames: new Float32Array(1600).buffer, end, receivedAt, epoch, index, possiblePlaybackEcho: false,
});
const tick = () => new Promise(resolve => setImmediate(resolve));

test("idle PCM is sent immediately; only queued same-epoch frames are coalesced up to a final", async () => {
  const turns = [], release = [];
  let now = 0;
  const queue = orderedAcousticPcmTransport({ maxBatch: 3, isCurrent: () => true, now: () => now,
    onFault: assert.fail, send: rows => new Promise(resolve => { turns.push(rows.map(x => x.index)); release.push(resolve); }),
  });
  for (const [end, epoch] of [[false, 0], [false, 0], [true, 0], [false, 0], [false, 1], [true, 1]]) {
    now += 100;
    queue.push(frame(now, end, epoch));
  }
  assert.deepEqual(turns, [[100]]);
  for (let i = 0; i < 4; i++) { release.shift()(); await tick(); }
  assert.deepEqual(turns, [[100], [200, 300], [400], [500, 600]]);
});

test("requires all exact-boundary results from same session before delivering any row", () => {
  const sent = [frame(0), frame(100, true)];
  const valid = [{ complete: false, wake_detected: true, listening: true, transcript: "" },
    { complete: true, wake_detected: false, listening: true, transcript: "Evet." }];
  assert.deepEqual(checkedPcmBatch({ session_id: "local", frames: valid }, "local", sent), valid);
  for (const rows of [[valid[1], valid[0]], [valid[0]], [{ ...valid[0], transcript: "gizli ara metin" }, valid[1]]]) {
    assert.equal(checkedPcmBatch({ session_id: "local", frames: rows }, "local", sent), null);
  }
  assert.equal(checkedPcmBatch({ session_id: "foreign", frames: valid }, "local", sent), null);
  assert.equal(Buffer.from(pcmWireFrame(sent[0]).pcm_base64, "base64").length, 6400);
});

test("virtual delay A/B: 36 100ms frames with 170ms fixed return, batching drains every frame: serial retires", async () => {
  async function simulate(maxBatch) {
    let now = 0, active = true;
    const queued = [], sent = [], received = [];
    const queue = orderedAcousticPcmTransport({ maxBatch, now: () => now, isCurrent: () => active,
      onFault() { active = false; }, send: batch => new Promise(resolve => {
        sent.push(batch.map(row => row.index));
        queued.push({ at: now + 170, finish: () => { received.push(...batch.map(row => row.index)); resolve(); } });
      }),
    });
    for (; now < 6000; now += 10) {
      if (now % 100 === 0 && now < 3600 && active) queue.push(frame(now, now === 3500, 0, now / 100));
      if (queued[0]?.at <= now) { queued.shift().finish(); await Promise.resolve(); }
    }
    return { active, sent, received };
  }
  const offered = await simulate(3);
  assert.equal(offered.active, true);
  assert.deepEqual(offered.received, Array.from({ length: 36 }, (_, i) => i));
  assert.ok(offered.sent.length < 25);
  const old = await simulate(1);
  assert.equal(old.active, false);
  assert.ok(old.received.length < 36);
});

test("single and batched acknowledgments enforce the same session and complete transcript boundary", () => {
  const ordinary = {session_id:"local", wake_detected:true, listening:true, transcript:"", complete:false};
  const {session_id: _, ...result} = ordinary;
  assert.deepEqual(checkedSinglePcm(ordinary,"local",frame(0)),result);
  assert.deepEqual(checkedSinglePcm({...ordinary,complete:true,transcript:"Yeni bir komut."},"local",frame(0,true)),
    {...result,complete:true,transcript:"Yeni bir komut."});
  for (const invalid of [null, [], result, {...ordinary,session_id:"stale"}, {...ordinary,complete:true},
    {...ordinary,transcript:"İzin bekleyen ara metin"}, {...ordinary,wake_detected:1}, {...ordinary,listening:0},
    {...ordinary,transcript: undefined}]) {
    assert.equal(checkedSinglePcm(invalid,"local",frame(0)),null);
  }
  assert.equal(checkedSinglePcm({...ordinary,complete:true,transcript:"ç".repeat(8001)},"local",frame(0,true)),null);
});

function clockFixture() {
  let now = 0, index = 0;
  const timers = new Map();
  return {
    now: () => now,
    set: (value, expire) => {
      now = value;
      if (expire) for (const [id, timer] of timers) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.callback();
      }
    },
    clock: {
      arm(callback, delay) { const id = ++index; timers.set(id,{callback,at:now+delay}); return id; },
      clear(id) { timers.delete(id); },
    },
    pending: () => timers.size,
  };
}

test("single acoustic final blocked without more worklet frames retires the transport exactly at the budget", async () => {
  const time = clockFixture(), offered = [], delivered = [], holds = [];
  let faults = 0;
  const queue = orderedAcousticPcmTransport({ maxBatch:3, now:time.now, clock:time.clock, isCurrent:() => true,
    onFault() { faults++; },
    async send(rows, fresh) {
      offered.push(rows.map(x => x.index));
      const release = Promise.withResolvers();
      holds.push(release);
      await release.promise;
      if (fresh()) delivered.push(...rows.map(r => r.index));
    },
  });
  queue.push(frame(0,true));
  assert.equal(time.pending(),1);
  time.set(1299,true);
  assert.equal(faults,0);
  time.set(1300,true);
  assert.equal(faults,1);
  assert.equal(time.pending(),0);
  queue.push(frame(1300));
  holds[0].resolve();
  await tick();
  assert.deepEqual(offered,[[0]]);
  assert.deepEqual(delivered,[]);
});

test("resumed document processes late HTTP before its timer without authorizing the result", async () => {
  const time = clockFixture(), release = Promise.withResolvers();
  let checked, faults = 0;
  const queue = orderedAcousticPcmTransport({maxBatch:1,now:time.now,clock:time.clock,isCurrent:()=>true,
    onFault() { faults++; },
    async send(_rows,fresh) { await release.promise; checked = fresh(); },
  });
  queue.push(frame(0,true));
  time.set(1301,false); // resume schedules HTTP continuation before timer dispatch
  release.resolve();
  await tick();
  assert.equal(checked,false);
  assert.equal(faults,1);
  assert.equal(time.pending(),0);
});

test("explicit retirement clears the running lease and old completions do not fault the next transport", async () => {
  const time = clockFixture(), waits = [], audits = [];
  const make = name => orderedAcousticPcmTransport({maxBatch:3,now:time.now,clock:time.clock,isCurrent:()=>true,
    onFault() { audits.push([name,"fault"]); },
    async send(rows,fresh) {
      const hold = Promise.withResolvers();
      waits.push(hold);
      await hold.promise;
      if (fresh()) audits.push([name,rows.map(r=>r.index)]);
    },
  });
  const old = make("old");
  old.push(frame(0));
  old.cancel();
  assert.equal(time.pending(),0);
  time.set(1280,true);
  const next = make("next");
  next.push(frame(1280));
  time.set(1300,true);
  waits[0].resolve();
  await tick();
  assert.equal(time.pending(),1,"old completion cannot clear the new lease");
  waits[1].resolve();
  await tick();
  assert.deepEqual(audits,[["next",[1280]]]);
  assert.equal(time.pending(),0);
});

test("a coalesced batch inherits the oldest frame's budget, not the latest end marker", async () => {
  const time = clockFixture(), holds = [], sent = [], delivered = [];
  let faults = 0;
  const queue = orderedAcousticPcmTransport({maxBatch:3,now:time.now,clock:time.clock,isCurrent:()=>true,
    onFault() { faults++; },
    async send(rows,fresh) {
      sent.push(rows.map(r=>r.receivedAt));
      const hold = Promise.withResolvers();
      holds.push(hold);
      await hold.promise;
      if (fresh()) delivered.push(...rows.map(r=>r.receivedAt));
    },
  });
  queue.push(frame(0));
  time.set(100,true);
  queue.push(frame(100));
  time.set(200,true);
  queue.push(frame(200,true));
  holds[0].resolve();
  await tick();
  assert.deepEqual(sent,[[0],[100,200]]);
  time.set(1400,true);
  assert.equal(faults,1);
  holds[1].resolve();
  await tick();
  assert.deepEqual(delivered,[0]);
});

test("time already spent between worklet and DOM reduces the remaining delivery budget", async () => {
  const time = clockFixture(), release = Promise.withResolvers();
  let checked, faults=0;
  const queue = orderedAcousticPcmTransport({maxBatch:3, now:time.now, clock:time.clock, isCurrent:()=>true,
    onFault() { faults++; },
    async send(_rows,fresh) { await release.promise; checked=fresh(); },
  });
  time.set(1000,false);
  queue.push({...frame(1000,true),workletDeliveryMs:500});
  time.set(1799,true);
  assert.equal(faults,0);
  time.set(1800,true);
  assert.equal(faults,1);
  release.resolve();
  await tick();
  assert.equal(checked,false);
});

test("transport does not send an already expired frame, even when no work is in flight", () => {
  const time = clockFixture();
  let faults=0;
  const queue=orderedAcousticPcmTransport({maxBatch:1,now:time.now,clock:time.clock,isCurrent:()=>true,
    send() { assert.fail("stale PCM must not leave the browser"); },
    onFault(){faults++;},
  });
  time.set(5000,false);
  queue.push({...frame(5000),workletDeliveryMs:1300});
  assert.equal(faults,1);
  assert.equal(time.pending(),0);
});

test("acoustic input watchdog retires a silent processor start without requiring one callback", () => {
  const time=clockFixture();
  let active=true, losses=0;
  const watch=watchAcousticInput({now:time.now,clock:time.clock,isCurrent:()=>active,onLoss(){active=false;losses++;}});
  assert.equal(watch.frame(),false);
  watch.begin();
  watch.begin();
  assert.equal(time.pending(),1);
  time.set(2399,true);
  assert.equal(losses,0);
  time.set(2400,true);
  assert.equal(losses,1);
  assert.equal(time.pending(),0);
  watch.begin();
  assert.equal(watch.frame(),false);
});

test("good frames extend the input heartbeat with one outstanding timer, and resumed late input is not usable", () => {
  const time=clockFixture();
  let losses=0;
  const watch=watchAcousticInput({now:time.now,clock:time.clock,isCurrent:()=>true,onLoss(){losses++;}});
  watch.begin();
  for(let t=100;t<=3000;t+=100){
    time.set(t,true);
    assert.equal(watch.frame(),true);
    assert.equal(time.pending(),1);
  }
  time.set(4300,false);
  assert.equal(watch.frame(),false);
  assert.equal(time.pending(),0);
  assert.equal(losses,1);
});

test("disposing a prior input watchdog cannot close a new session", () => {
  const time=clockFixture();
  let active="old";
  const losses=[];
  function start(token){
    const source=watchAcousticInput({now:time.now,clock:time.clock,isCurrent:()=>active===token,
      onLoss(){losses.push(token);}});
    source.begin();
    return source;
  }
  const old=start("old");
  time.set(1200,true);
  old.cancel();
  active="new";
  const current=start("new");
  time.set(2400,true);
  assert.equal(old.frame(),false);
  assert.equal(current.frame(),true);
  assert.equal(time.pending(),1);
  assert.deepEqual(losses,[]);
  current.cancel();
  time.set(9999,true);
  assert.equal(time.pending(),0);
  assert.deepEqual(losses,[]);
});

test("batched final can never renew an earlier frame's sample-clock deadline", async () => {
  const time=clockFixture(), first=Promise.withResolvers(), offered=[];
  let faults=0;
  const queue=orderedAcousticPcmTransport({maxBatch:3,now:time.now,clock:time.clock,isCurrent:()=>true,
    async send(rows){
      offered.push(rows.map(row=>row.receivedAt));
      if(offered.length===1)await first.promise;
    },
    onFault(){faults++;},
  });
  queue.push(frame(0));
  time.set(100,false);
  queue.push(frame(100));
  time.set(200,false);
  queue.push({...frame(200,true),workletDeliveryMs:1200});
  time.set(300,false);
  first.resolve();
  await tick();
  assert.equal(faults,1);
  assert.deepEqual(offered,[[0]]);
  assert.equal(time.pending(),0);
});

test("PCM payload carries only audio and boundary, never estimated age or playback identity",()=> {
  const part={...frame(123,true,99), quietTailMs:500, workletDeliveryMs:250,
    possiblePlaybackEcho:true, playingReplyAtReceipt:"never send the reply identity"};
  const result=pcmWireFrame(part);
  assert.deepEqual(Object.keys(result).sort(),["end","pcm_base64"]);
  assert.equal(result.end,true);
  assert.deepEqual(Buffer.from(result.pcm_base64,"base64"),Buffer.from(part.frames));
});

test("wire encoding is byte-exact and canonical for padding, full frames, and opaque float bits", () => {
  for (const length of [0, 1, 2, 3, 4, 5, 6, 255, 256, 257, 4095, 4096, 4097, 6400, 6401, 6402]) {
    const bytes = Uint8Array.from({ length }, (_, i) => (253 * i + length) & 255);
    const end = length % 2 === 0;
    const wire = pcmWireFrame({ ...frame(0, end), frames: bytes.buffer });
    assert.deepEqual(wire, { pcm_base64: Buffer.from(bytes).toString("base64"), end });
    assert.deepEqual(Buffer.from(wire.pcm_base64, "base64"), Buffer.from(bytes));
  }
  const floats = Float32Array.of(0, -0, -1.25, 1.25, Math.fround(0.001), Number.NaN, Number.POSITIVE_INFINITY);
  assert.equal(pcmWireFrame({ ...frame(0), frames: floats.buffer }).pcm_base64, Buffer.from(floats.buffer).toString("base64"));
});

test("a held return and packed final preserve chronological acoustic bytes and only the old wire keys", async () => {
  const release = [], sent = [];
  let now = 0;
  const samples = [-1.25, -0, 0.125, 1.25].map(value => new Float32Array(1600).fill(value).buffer);
  const queue = orderedAcousticPcmTransport({ maxBatch:3, isCurrent:() => true, now:() => now,
    onFault:assert.fail, send:rows => new Promise(resolve => {
      sent.push(rows.map(pcmWireFrame));
      release.push(resolve);
    }),
  });
  for (let i = 0; i < samples.length; i++) {
    now = i * 100;
    queue.push({ ...frame(now, i === samples.length - 1), frames:samples[i] });
  }
  assert.deepEqual(sent.map(rows => rows.length), [1]);
  release.shift()();
  await tick();
  assert.deepEqual(sent.map(rows => rows.length), [1, 3]);
  assert.deepEqual(sent.flat(), samples.map((buf, i) => ({
    pcm_base64:Buffer.from(buf).toString("base64"), end:i === samples.length - 1,
  })));
  release.shift()();
  await tick();
});
