import test from "node:test";
import assert from "node:assert/strict";
import { astralPresence, crestOwnsActivityNotice, crestSessionWithReplay } from "../src/components/astralPresence.ts";

test("idle makes no readiness claim when the Core is offline", () => {
  assert.equal(astralPresence("idle", true, false).label, "Hazır");
  assert.deepEqual(astralPresence("idle", false, false), {
    mode: "offline", label: "Çekirdek çevrimdışı", detail: undefined, staticOrbit: true, liveOrbit: false,
  });
});

test("wake mode describes the cue without displaying activity from background speech", () => {
  const wait = astralPresence("listening", true, true);
  assert.equal(wait.label, "Uyandırma sözü bekleniyor");
  assert.equal(wait.liveOrbit, false);
  assert.equal(wait.staticOrbit, true);
  assert.equal(astralPresence("idle", true, false).staticOrbit, true);
  assert.equal(astralPresence("listening", true, false).liveOrbit, true);
  assert.equal(astralPresence("idle", true, true).mode, "idle");
  assert.equal(astralPresence("speaking", true, true).mode, "speaking");
});

test("a disconnect does not misrepresent capture, safety gating or errors", () => {
  for (const state of ["listening", "awaiting_approval", "error", "processing", "responding", "speaking"]) {
    const view = astralPresence(state, false, false);
    assert.equal(view.mode, state);
    assert.equal(view.detail, "Çekirdek çevrimdışı");
    assert.equal(view.staticOrbit, state === "awaiting_approval" || state === "error");
  }
});

test("every localized guide signal uses the same label and glyph as the actual crest", async () => {
  const { astralSignals, astralSignalPaths } = await import("../src/components/astralSignals.ts");
  assert.equal(Object.keys(astralSignals).length, 11);
  for (const [mode, signal] of Object.entries(astralSignals)) {
    const actual = astralPresence(mode === "offline" || mode === "arming" || mode === "checking" ? "idle" : mode === "wake" ? "listening" : mode,
      mode === "checking" ? undefined : mode !== "offline", mode === "wake", mode === "arming");
    assert.equal(actual.label, signal.label);
    assert.ok(astralSignalPaths[signal.mark]);
    assert.ok(signal.description.length > 10);
  }
  assert.match(astralSignals.offline.description, /mikrofonun kapalı olduğunu göstermez/i);
});

test("an identical crest label alone owns the live voice notice; unique activity and non-crest views still announce",()=>{
  for (const [mode,waiting] of [["listening",true],["listening",false],["speaking",false],["responding",false]]) {
    const signal=astralPresence(mode,true,waiting);
    assert.equal(crestOwnsActivityNotice(true,signal.label,signal.label),true);
    assert.equal(crestOwnsActivityNotice(false,signal.label,signal.label),false);
    assert.equal(crestOwnsActivityNotice(true,"Owner onayı bekleniyor",signal.label),false);
    assert.equal(crestOwnsActivityNotice(true,"Görev durumu izleniyor",signal.label),false);
  }
  assert.equal(crestOwnsActivityNotice(true,"İşlem hatası",astralPresence("idle",false,false).label),false);
});


test("accepted replay projects output only and never masks a more important live state", () => {
  assert.equal(crestSessionWithReplay("idle",false),"idle");
  assert.equal(crestSessionWithReplay("idle",true),"speaking");
  for (const state of ["listening","processing","responding","awaiting_approval","speaking","error"]) {
    assert.equal(crestSessionWithReplay(state,true),state);
  }
  assert.deepEqual(astralPresence(crestSessionWithReplay("idle",true),false,false), {
    mode:"speaking",label:"Konuşuyor",detail:"Çekirdek çevrimdışı",staticOrbit:false,liveOrbit:true,
  });
});


test("pending microphone presents a non-listening static mark without overriding real work",()=>{
  assert.equal(astralPresence("idle",true,false,true).label,"Mikrofon hazırlanıyor");
  assert.deepEqual(astralPresence("idle",false,false,true),{
    mode:"arming",label:"Mikrofon hazırlanıyor",detail:"Çekirdek çevrimdışı",staticOrbit:true,liveOrbit:false,
  });
  for (const state of ["listening","speaking","processing","awaiting_approval","responding","error"]) {
    assert.equal(astralPresence(state,true,false,true).mode,state);
  }
});

test("the first Core health probe is neither ready nor offline and does not mask local activity",()=>{
  const label = "Çekirdek bağlantısı kontrol ediliyor";
  assert.deepEqual(astralPresence("idle",undefined,false), {
    mode:"checking",label,detail:undefined,staticOrbit:true,liveOrbit:false,
  });
  for (const [state,mode,wake,arming] of [
    ["idle","arming",false,true],["listening","wake",true,false],["listening","listening",false,false],
    ["speaking","speaking",false,false],["processing","processing",false,false],
    ["awaiting_approval","awaiting_approval",false,false],["error","error",false,false],
  ]) {
    const actual=astralPresence(state,undefined,wake,arming);
    assert.equal(actual.mode,mode);
    assert.equal(actual.detail,label);
  }
});
