import test from "node:test";
import assert from "node:assert/strict";
import { observeAcousticTurnTrace } from "../src/voice/acousticTurnTrace.ts";
import { acousticFirstGraphWait, exportAcousticTurnTrace } from "../src/voice/acousticTraceReceipt.ts";
import { parseCoreFirstVoicePhase } from "../src/voice/coreFirstVoicePhase.ts";

const CAPTURE = {
  quietTailMs:500, endFrameReceivedAt:650, finalPcmReceivedAt:725,
  finalPcmDispatchedAt:660, workletDeliveryMs:6,
};
const ACCEPTED = 727;
const phaseV1 = { v:1, admission_ms:79, model_check_ms:8, provider_to_first_text_ms:880 };
const timeline = ({ capture = CAPTURE }={}) => {
  let now = ACCEPTED;
  const reports = [];
  const collector = observeAcousticTurnTrace(capture, ACCEPTED, () => now, trace => reports.push(trace));
  return { collector, reports, at:value => { now = ACCEPTED + value; } };
};

test("capture and completed Core/renderer phases remain separately normalized without retained content", () => {
  const { collector, reports, at } = timeline();
  assert.equal(collector.observeCore(parseCoreFirstVoicePhase(phaseV1)),false,"not admissible before first text");
  const stages = [
    ["model-request",2], ["first-text",962], ["tts-request",1027],
    ["audio-event",1070], ["audio-graph",1072], ["model-terminal",1100],
    ["first-end",1272], ["tts-ack",1310],
  ];
  for (const [stage, ms] of stages) {
    at(ms);
    assert.ok(collector.mark(stage));
    assert.deepEqual(reports, [], "no per-token update or eager success");
    if (stage === "first-text") {
      assert.equal(collector.observeCore(parseCoreFirstVoicePhase(phaseV1)),true);
      assert.equal(collector.observeCore(parseCoreFirstVoicePhase({ ...phaseV1, admission_ms:901 })),false);
    }
  }
  at(1500);
  assert.equal(collector.finish("complete"), true);
  assert.equal(collector.finish("cut"), false);
  assert.equal(collector.mark("first-end"), false);
  const [result] = reports;
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.points) && result.points.every(Object.isFrozen));
  assert.equal(result.finalFrameToTranscriptMs,75);
  assert.equal(result.finalPcmToAcceptedMs,2);
  assert.equal(result.estimatedWorkletDeliveryMs,6);
  assert.deepEqual(result.points.map(({stage,ms}) => [stage,ms]),stages);
  const wait = acousticFirstGraphWait(result);
  assert.equal(wait.reachedGraph,true);
  assert.deepEqual(wait.largest,{ step:"read-model",elapsedMs:960 });
  assert.deepEqual(wait.rows.map(item => item.elapsedMs),[75,2,2,960,65,43,2]);
  assert.equal(wait.rows.reduce((a,b) => a+b.elapsedMs,0),75+2+1072);
  assert.deepEqual(exportAcousticTurnTrace(result).yerel_cekirdek, {
    kabulden_modele:79, model_katalog_kontrolu:8, model_baslangicindan_ilk_metne:880,
  });
  assert.equal(exportAcousticTurnTrace(result).cihaz_olcumu,false);
});

test("qualified failure reports only its reached stages; final remainder is unassigned", () => {
  const { collector, reports, at } = timeline();
  assert.equal(collector.mark("audio-event"),false);
  assert.equal(collector.mark("model-terminal"),false);
  at(40); assert.equal(collector.mark("model-request"),true);
  at(100); assert.equal(collector.mark("first-text"),true);
  at(101); assert.equal(collector.mark("model-request"),false);
  at(99); assert.equal(collector.mark("tts-request"),false);
  at(105); assert.equal(collector.mark("tts-request"),true);
  at(109); assert.equal(collector.mark("first-end"),false);
  at(125); assert.equal(collector.mark("audio-event"),true);
  at(440); assert.equal(collector.finish("audio-error"),true);
  const [trace] = reports;
  assert.deepEqual(trace.points.map(point => point.stage),["model-request","first-text","tts-request","audio-event"]);
  const wait = acousticFirstGraphWait(trace);
  assert.equal(wait.reachedGraph,false);
  assert.deepEqual(wait.largest,{ step:"unresolved-at-stop",elapsedMs:315 });
  assert.deepEqual(wait.rows.map(row => row.elapsedMs),[75,2,40,60,5,20,315]);
  assert.equal(exportAcousticTurnTrace(trace).yerel_cekirdek,undefined);
  assert.equal(collector.observeCore(parseCoreFirstVoicePhase(phaseV1)),false);
});

test("a timeout before first text and a cut after graph have different incomplete intervals", () => {
  const before = timeline();
  before.at(15); before.collector.mark("model-request");
  before.at(300); assert.equal(before.collector.finish("model-error"),true);
  assert.deepEqual(acousticFirstGraphWait(before.reports[0]).largest,{ step:"unresolved-at-stop",elapsedMs:285 });

  const after = timeline();
  for (const [stage, time] of [["model-request",1],["first-text",12],["tts-request",20],["audio-event",40],["audio-graph",52]]) {
    after.at(time);
    after.collector.mark(stage);
  }
  after.at(210); assert.equal(after.collector.finish("cut"),true);
  const wait = acousticFirstGraphWait(after.reports[0]);
  assert.equal(wait.reachedGraph,true);
  assert.equal(wait.rows.reduce((a,b) => a+b.elapsedMs,0),75+2+52,"does not double count later cut");
  assert.ok(!wait.rows.some(item => item.step === "unresolved-at-stop"));
});

for (const missing of ["tts-ack","first-end","model-terminal"]) {
  test("normal success cannot be forged when missing " + missing, () => {
    const { collector, reports, at } = timeline();
    for (const [stage,time] of [["model-request",3],["first-text",12],["model-terminal",20],
      ["tts-request",23],["tts-ack",28],["audio-event",32],["audio-graph",34],["first-end",55]]) {
      at(time); if (stage !== missing) collector.mark(stage);
    }
    at(63); assert.equal(collector.finish("complete"),false);
    assert.deepEqual(reports,[]);
  });
}

test("invalid capture is not exported and retired work cannot reopen the report", () => {
  for (const capture of [{ ...CAPTURE, endFrameReceivedAt:726 }, { ...CAPTURE, finalPcmReceivedAt:728 },
    { ...CAPTURE, quietTailMs:400 }, { ...CAPTURE, endFrameReceivedAt:Infinity }]) {
    const { collector, reports } = timeline({capture});
    assert.equal(collector.mark("model-request"),false);
    assert.equal(collector.finish("model-error"),false);
    assert.deepEqual(reports,[]);
  }
  const { collector, reports, at } = timeline({ capture:{ ...CAPTURE, workletDeliveryMs:6_000 } });
  at(12);
  assert.ok(collector.mark("model-request"));
  collector.discard();
  at(20);
  assert.equal(collector.mark("first-text"),false);
  assert.equal(collector.finish("cut"),false);
  assert.deepEqual(reports,[]);

  const other = timeline({ capture:{ ...CAPTURE, workletDeliveryMs:6_000 } });
  other.at(120); assert.ok(other.collector.finish("model-error"));
  assert.equal(exportAcousticTurnTrace(other.reports[0]).son_paket_aktarimi_tahmin,undefined);
});

test("Core metadata is a unique strict fixed shape with optional exact catalog duration", () => {
  const { model_check_ms, ...minimal } = phaseV1;
  assert.deepEqual(parseCoreFirstVoicePhase(minimal),{ admissionMs:79,providerToFirstTextMs:880 });
  assert.deepEqual(parseCoreFirstVoicePhase({v:1,admission_ms:0,model_check_ms:0,provider_to_first_text_ms:0}),
    { admissionMs:0,modelCheckMs:0,providerToFirstTextMs:0 });
  for (const malformed of [null, [], 42, true, { ...phaseV1,v:2 }, { ...phaseV1,model_check_ms:79.5 },
    { ...phaseV1,model_check_ms:80 }, { ...phaseV1,admission_ms:String(79) }, { ...phaseV1,provider_to_first_text_ms:Infinity },
    { ...phaseV1,profile:"something hidden" }, { ...phaseV1,provider_to_first_text_ms:60_001 },
    { ...phaseV1,model_check_ms:null }, Object.create(phaseV1)]) {
    assert.equal(parseCoreFirstVoicePhase(malformed),undefined);
  }
});

test("browser only negotiates optional Core data on exact acoustic native stream and ignores obsolete rows", async () => {
  const { createServer } = await import("vite");
  const server = await createServer({ server: { middlewareMode:true, ws:false }, appType:"custom" });
  const originalFetch = globalThis.fetch;
  try {
    const { streamAssistantResponse } = await server.ssrLoadModule("/src/api/client.ts");
    for (const [flag, first, later, matches] of [
      [true, phaseV1, null, true], [true,null,phaseV1,false], [true,{ ...phaseV1,v:2 },phaseV1,false],
      [false,phaseV1,phaseV1,false],
    ]) {
      globalThis.fetch = async (_url, request) => {
        assert.equal(new Headers(request.headers).get("x-aura-voice-observation"), flag ? "1" : null);
        const rows = [
          { delta:" ",voice_phase:phaseV1 }, { delta:"Yanıt.", ...(first ? {voice_phase:first} : {}) },
          { delta:" Sonraki.", ...(later ? {voice_phase:later} : {}) },
          { done:true, finish_reason:"stop", model:"fixture", voice_terminal:1 },
        ];
        return new Response(rows.map(JSON.stringify).join("\n")+"\n");
      };
      const received = [], deltas = [];
      const terminal = await streamAssistantResponse("Merhaba",null,text => deltas.push(text),undefined,[],true,true,flag,
        phase => received.push(phase));
      assert.deepEqual(terminal,{finish_reason:"stop",model:"fixture"});
      assert.deepEqual(deltas,[" ","Yanıt."," Sonraki."]);
      assert.deepEqual(received,matches ? [{admissionMs:79,modelCheckMs:8,providerToFirstTextMs:880}]:[]);
    }
  } finally { globalThis.fetch = originalFetch; await server.close(); }
});
