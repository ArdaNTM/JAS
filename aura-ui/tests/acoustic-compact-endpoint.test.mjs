import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { acousticEndpointTiming, observeConversationReply } from "../src/voice/conversationReplyTiming.ts";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

const source = readFileSync(new URL("../public/aura-pcm-worklet.js", import.meta.url), "utf8");

function worklet(compact) {
  const events = [];
  let Processor;
  const scope = {
    currentFrame: 0, sampleRate: 16_000,
    AudioWorkletProcessor: class {
      constructor() {
        this.port = { postMessage: (event, transfers) => {
          assert.equal(event.frames?.byteLength, event.captureFault ? undefined : 6400);
          if (!event.captureFault) assert.equal(transfers[0], event.frames);
          events.push(event);
        } };
      }
    },
    registerProcessor(name, target) { if (name === "aura-pcm-processor") Processor = target; },
  };
  runInNewContext(source, scope);
  const instance = new Processor({ processorOptions: compact ? { acousticEndpoint: "compact" } : {} });
  function feed(ms, amplitude, blockSize = 128) {
    for (let remaining = ms * 16; remaining > 0;) {
      const size = Math.min(remaining, blockSize);
      const data = Float32Array.from({ length: size }, (_, i) =>
        typeof amplitude === "function" ? amplitude(scope.currentFrame + i) : amplitude);
      const output = new Float32Array(size).fill(.25);
      assert.equal(instance.process([[data]], [[output]]), true);
      assert.ok(output.every(sample => sample === 0));  // never emits fixture audio
      remaining -= size;
      scope.currentFrame += size;
    }
  }
  return {
    feed, events, arm: value => instance.port.onmessage?.({ data: {
      type: "acoustic-endpoint-arm", armed: value,
    } }),
    markInvalid: () => instance.process([[Float32Array.of(Number.NaN)]], [[new Float32Array(1)]]),
    get finals() { return events.flatMap((e, i) => e.end ? [{ at: (i+1)*100, tail: e.quietTailMs, policy: e.endpointPolicy }] : []); },
  };
}

test("production worklet: idle and standard never shorten, a clear post-wake command gains 100 ms", () => {
  for (const [option, armed, expected] of [
    [false, false, { at: 1100, tail: 500, policy: undefined }],
    [false, true, { at: 1100, tail: 500, policy: undefined }], // unauthorized arm ignored
    [true, false, { at: 1100, tail: 500, policy: undefined }],
    [true, true, { at: 1000, tail: 400, policy: "compact" }],
  ]) {
    const pcm = worklet(option);
    pcm.arm(armed);
    pcm.feed(600, .1);
    pcm.feed(600, 0);
    assert.deepEqual(pcm.finals, [expected]);
    // No implicit re-use of the per-wake selection for a new phrase.
    pcm.feed(600, .1);
    pcm.feed(600, 0);
    assert.deepEqual(pcm.finals.at(-1), { at: 2300, tail: 500, policy: undefined });
  }
});

test("intra-block endpoint separates partial sample timing without moving the serialized final", () => {
  const pcm = worklet(true);
  pcm.arm(true);
  pcm.feed(620, .1);
  pcm.feed(580, 0);
  assert.deepEqual(pcm.finals, [{ at: 1000, tail: 380, policy: "compact" }]);
  assert.equal(pcm.events.length, 12);
});

test("soft syllable tails, mid-clause hesitations, and longer speech always use the longer hold", () => {
  const soft = worklet(true);
  soft.arm(true);
  soft.feed(600, .1);
  soft.feed(120, .014); // below default block RMS, still plausible speech
  soft.feed(620, 0);
  assert.deepEqual(soft.finals, [{ at: 1300, tail: 580, policy: "compact" }]);

  const pause = worklet(true);
  pause.arm(true);
  pause.feed(260, .1);
  pause.feed(180, 0);
  assert.deepEqual(pause.finals, []);
  pause.feed(260, .1);
  pause.feed(600, 0);
  assert.deepEqual(pause.finals, [{ at: 1200, tail: 500, policy: "compact" }]);

  const long = worklet(true);
  long.arm(true);
  long.feed(2000, .1);
  long.feed(690, 0);
  assert.deepEqual(long.finals, []);
  long.feed(110, 0);
  assert.deepEqual(long.finals, [{ at: 2700, tail: 700, policy: "compact" }]);
});

test("uncertain ambient floor converges conservatively; initial click, late arm and expiry do not create an early final", () => {
  const floor = worklet(true);
  floor.arm(true);
  floor.feed(600, .1);
  floor.feed(1200, .008);
  assert.deepEqual(floor.finals, [{ at: 1200, tail: 500, policy: "compact" }]);

  const intermittent = worklet(true);
  intermittent.arm(true);
  intermittent.feed(600, .1);
  for (let i = 0; i < 16; i++) {
    intermittent.feed(20, .008);
    intermittent.feed(20, 0);
  }
  intermittent.feed(200, 0);
  assert.deepEqual(intermittent.finals, [{ at: 1300, tail: 520, policy: "compact" }]);

  const click = worklet(true);
  click.arm(true);
  click.feed(20, .04);
  click.feed(700, 0);
  assert.deepEqual(click.finals, []);
  assert.equal(click.markInvalid(), false);
  assert.equal(click.events.at(-1).captureFault, true);

  for (const armedOn of ["after-onset", "expired", "revoked"]) {
    const pcm = worklet(true);
    if (armedOn === "after-onset") {
      pcm.feed(70, .1);
      pcm.arm(true);
      pcm.feed(530, .1);
    } else {
      pcm.arm(true);
      if (armedOn === "expired") pcm.feed(10100, 0);
      else pcm.arm(false);
      pcm.feed(600, .1);
    }
    pcm.feed(600, 0);
    assert.equal(pcm.finals[0].policy, undefined);
    assert.equal(pcm.finals[0].tail, 500);
  }
});

test("timing stores only sample-clock supported evidence, not a physical audible result", () => {
  assert.deepEqual(acousticEndpointTiming(500, undefined, false), { quietTailMs: 500 });
  assert.equal(acousticEndpointTiming(380, undefined, true), null);
  assert.equal(acousticEndpointTiming(380, "compact", false), null);
  assert.equal(acousticEndpointTiming(319, "compact", true), null);
  assert.equal(acousticEndpointTiming(399, "compact", true), null);
  assert.equal(acousticEndpointTiming(820, "compact", true), null);
  assert.equal(acousticEndpointTiming(Infinity, "compact", true), null);
  const samples = [];
  let now = 220;
  const timeline = observeConversationReply(210, () => now, row => samples.push(row), {
    quietTailMs: 380, endpointPolicy: "compact", endFrameReceivedAt: 160, finalPcmReceivedAt: 209,
  });
  timeline.delta("Evet.");
  now = 230; timeline.dispatch();
  now = 250; timeline.browserScheduled();
  assert.equal(samples.at(-1).acoustic.endpointPolicy, "compact");
  assert.equal(samples.at(-1).acoustic.estimatedTailToScheduleMs, 470);
});

test("actual hook arms the optional worklet only after a safe wake-only final, and does not send its policy to Core", async () => {
  for (const compact of [false, true]) {
    const observed = [];
    const ui = mountVoice({ sherpa: true, acousticConversation: true, echoCancellation: true,
      onTranscript: (...args) => { observed.push(args); return true; } });
    try {
      ui.stream.onopen();
      await ui.render().startAcousticConversation(compact);
      const node = ui.worklets.at(-1);
      const start = ui.requests.find(r => r.path.endsWith("/sessions"));
      assert.deepEqual(start.body, { session_id: ui.render().sessionId, acoustic_chat: true, confirmed: true });
      assert.equal(node.options.processorOptions.acousticEndpoint, compact ? "compact" : undefined);
      async function send(result, end = false, sample) {
        const response = ui.holdPcm();
        node.port.onmessage({ data: { frames: new Float32Array(1600).buffer, end,
          ...sample,
        } });
        await flush();
        response.resolve(result);
        await flush();
      }
      await send({ wake_detected: true, listening: true, transcript: "" });
      assert.deepEqual(node.messages, []);
      await send({ listening: true, transcript: "" }, true, { quietTailMs: 500 });
      assert.deepEqual(node.messages, compact ? [{ type: "acoustic-endpoint-arm", armed: true }] : []);
      assert.deepEqual(observed, []);
      await send({ listening: false, transcript: "Nasılsın?" }, true,
        compact ? { quietTailMs: 380, endpointPolicy: "compact" } : { quietTailMs: 500 });
      assert.equal(observed[0][0], "Nasılsın?");
      assert.equal(observed[0][3].endpointPolicy, compact ? "compact" : undefined);
      assert.equal(node.messages.at(-1)?.armed, compact ? false : undefined);
      assert.ok(ui.requests.every(request => JSON.stringify(request.body ?? "").includes("compact") === false));
    } finally { ui.dispose(); }
  }
});
