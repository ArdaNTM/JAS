import test from "node:test";
import assert from "node:assert/strict";
import { astralCapturePresentation as speech } from "../src/components/astralCapturePresentation.ts";
const off={active:false,starting:false},pending={active:false,starting:true},on={active:true,starting:false};
const view=(dictation,duplex=off,continuous=off)=>speech({dictation,duplex,continuous});

test("capture indicator is driven by actual local microphone ownership rather than assistant speech",()=>{
  for (const state of ["idle","unavailable","error","transcribing","speaking","listening"]) assert.equal(view(state),null);
  for (const state of [view("starting"),view("idle",pending),view("idle",off,pending)]) {
    assert.equal(state.active,false); assert.equal(state.status,"Mikrofon hazırlanıyor");
  }
  for (const state of [view("recording"),view("idle",on),view("idle",off,on)]) {
    assert.equal(state.active,true); assert.equal(state.status,"Mikrofon açık");
  }
});
test("each of the three preexisting modes keeps its stop and pending cancellation semantics",()=>{
  assert.equal(view("recording").label,"Durdur");
  assert.equal(view("starting").label,"Mikrofon açılışını iptal et");
  assert.equal(view("idle",on).label,"Mikrofonu kapat");
  assert.equal(view("idle",pending).label,"Başlatmayı iptal et");
  assert.equal(view("idle",off,on).label,"Dinlemeyi kapat");
  assert.equal(view("idle",off,pending).label,"Dinleme hazırlığını iptal et");
  assert.deepEqual(view("recording",pending,on).ready.map(entry=>entry.id),["duplex","dictation","continuous"]);
});
