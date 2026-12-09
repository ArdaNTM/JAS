import test from "node:test";
import assert from "node:assert/strict";
import { astralAcousticStopNotice, astralCoreConnection, astralPresence, astralVoiceOutputNotice, crestOwnsActivityNotice, crestSessionWithReplay } from "../src/components/astralPresence.ts";

test("idle makes no readiness claim when the Core is offline", () => {
  assert.equal(astralPresence("idle", "online", false).label, "Hazır");
  assert.deepEqual(astralPresence("idle", "offline", false), {
    mode: "offline", label: "Çekirdek çevrimdışı", detail: undefined, staticOrbit: true, liveOrbit: false,
  });
});

test("wake mode describes the cue without displaying activity from background speech", () => {
  const wait = astralPresence("listening", "online", true);
  assert.equal(wait.label, "Uyandırma sözü bekleniyor");
  assert.equal(wait.liveOrbit, false);
  assert.equal(wait.staticOrbit, true);
  assert.equal(astralPresence("idle", "online", false).staticOrbit, true);
  assert.equal(astralPresence("listening", "online", false).liveOrbit, true);
  assert.equal(astralPresence("idle", "online", true).mode, "idle");
  assert.equal(astralPresence("speaking", "online", true).mode, "speaking");
});

test("a disconnect does not misrepresent capture, safety gating or errors", () => {
  for (const state of ["listening", "awaiting_approval", "error", "processing", "responding", "speaking"]) {
    const view = astralPresence(state, "offline", false);
    assert.equal(view.mode, state);
    assert.equal(view.detail, "Çekirdek çevrimdışı");
    assert.equal(view.staticOrbit, state === "awaiting_approval" || state === "error");
  }
});

test("every localized guide signal uses the same label and glyph as the actual crest", async () => {
  const { astralSignals, astralSignalPaths } = await import("../src/components/astralSignals.ts");
  assert.equal(Object.keys(astralSignals).length, 14);
  for (const [mode, signal] of Object.entries(astralSignals)) {
    const connection = ["checking", "offline", "limited"].includes(mode) ? mode : "online";
    const actual = astralPresence(connection !== "online" || mode === "arming" || mode === "acoustic_stopped" ? "idle" : mode === "wake" || mode === "recognizing" ? "listening" : mode,
      connection, mode === "wake", mode === "arming", mode === "recognizing", mode === "acoustic_stopped");
    assert.equal(actual.label, signal.label);
    assert.ok(astralSignalPaths[signal.mark]);
    assert.ok(signal.description.length > 10);
  }
  assert.match(astralSignals.offline.description, /mikrofonun kapalı olduğunu göstermez/i);
});

test("an identical crest label alone owns the live voice notice; unique activity and non-crest views still announce",()=>{
  for (const [mode,waiting] of [["listening",true],["listening",false],["speaking",false],["responding",false]]) {
    const signal=astralPresence(mode, "online",waiting);
    assert.equal(crestOwnsActivityNotice(true,signal.label,signal.label),true);
    assert.equal(crestOwnsActivityNotice(false,signal.label,signal.label),false);
    assert.equal(crestOwnsActivityNotice(true,"Owner onayı bekleniyor",signal.label),false);
    assert.equal(crestOwnsActivityNotice(true,"Görev durumu izleniyor",signal.label),false);
  }
  assert.equal(crestOwnsActivityNotice(true,"İşlem hatası",astralPresence("idle", "offline",false).label),false);
});


test("accepted replay projects output only and never masks a more important live state", () => {
  assert.equal(crestSessionWithReplay("idle",false),"idle");
  assert.equal(crestSessionWithReplay("idle",true),"speaking");
  for (const state of ["listening","processing","responding","awaiting_approval","speaking","error"]) {
    assert.equal(crestSessionWithReplay(state,true),state);
  }
  assert.deepEqual(astralPresence(crestSessionWithReplay("idle",true), "offline",false), {
    mode:"speaking",label:"Konuşuyor",detail:"Çekirdek çevrimdışı",staticOrbit:false,liveOrbit:true,
  });
});


test("pending microphone presents a non-listening static mark without overriding real work",()=>{
  assert.equal(astralPresence("idle", "online",false,true).label,"Mikrofon hazırlanıyor");
  assert.deepEqual(astralPresence("idle", "offline",false,true),{
    mode:"arming",label:"Mikrofon hazırlanıyor",detail:"Çekirdek çevrimdışı",staticOrbit:true,liveOrbit:false,
  });
  for (const state of ["listening","speaking","processing","awaiting_approval","responding","error"]) {
    assert.equal(astralPresence(state, "online",false,true).mode,state);
  }
});

test("the first Core health probe is neither ready nor offline and does not mask local activity",()=>{
  const label = "Çekirdek bağlantısı kontrol ediliyor";
  assert.deepEqual(astralPresence("idle", "checking",false), {
    mode:"checking",label,detail:undefined,staticOrbit:true,liveOrbit:false,
  });
  for (const [state,mode,wake,arming] of [
    ["idle","arming",false,true],["listening","wake",true,false],["listening","listening",false,false],
    ["speaking","speaking",false,false],["processing","processing",false,false],
    ["awaiting_approval","awaiting_approval",false,false],["error","error",false,false],
  ]) {
    const actual=astralPresence(state, "checking",wake,arming);
    assert.equal(actual.mode,mode);
    assert.equal(actual.detail,label);
  }
});

test("only a proved health status creates a readiness or limited claim", () => {
  for (const status of ["ok","HeAlThY"," READY ","running"]) {
    assert.equal(astralCoreConnection({status}), "online");
  }
  assert.equal(astralCoreConnection(undefined), "checking");
  for (const invalid of [null, {}, {status:0}, {status:"unknown"}, {status:"unavailable"}]) {
    assert.equal(astralCoreConnection(invalid), "offline");
  }
  assert.equal(astralCoreConnection({status:"Degraded"}), "limited");
});

test("limited Core is a static first-class state and never overrides physical capture or work", () => {
  const label = "Çekirdek sınırlı çalışıyor";
  assert.deepEqual(astralPresence("idle", "limited", false), {
    mode:"limited",label,detail:undefined,staticOrbit:true,liveOrbit:false,
  });
  for (const [state,mode,wake,arming] of [
    ["idle","arming",false,true],["listening","wake",true,false],["listening","listening",false,false],
    ["speaking","speaking",false,false],["processing","processing",false,false],
    ["awaiting_approval","awaiting_approval",false,false],["error","error",false,false],
  ]) {
    const actual=astralPresence(state,"limited",wake,arming);
    assert.equal(actual.mode,mode);
    assert.equal(actual.detail,label);
  }
});

test("voice output notice is scoped to an active session and distinguishes muted from transport loss", () => {
  for (const enabled of [false, true]) {
    for (const eventConnected of [false, true]) {
      assert.equal(astralVoiceOutputNotice({ active:false, enabled, eventConnected }), undefined);
      const note = astralVoiceOutputNotice({ active:true, enabled, eventConnected });
      assert.equal(note?.mode, !enabled ? "muted" : eventConnected ? undefined : "unavailable");
    }
  }
  assert.equal(astralVoiceOutputNotice({ active:true, enabled:false, eventConnected:false }).label, "Yanıt sesi kapalı");
  assert.equal(astralVoiceOutputNotice({ active:true, enabled:true, eventConnected:false }).label, "Sesli yanıt bağlantısı kesildi");
});

test("final local transcription is not live input or model work and cannot mask either voice or safety", () => {
  for (const waiting of [false, true]) {
    const view = astralPresence("listening", "online", waiting, false, true);
    assert.deepEqual(view, {
      mode:"recognizing",label:"Sesi metne çeviriyor",detail:undefined,staticOrbit:true,liveOrbit:false,
    });
  }
  for (const state of ["idle","processing","responding","speaking","awaiting_approval","error"]) {
    assert.equal(astralPresence(state,"online",true,false,true).mode,state);
  }
  assert.equal(astralPresence("listening","limited",true,false,true).detail,"Çekirdek sınırlı çalışıyor");
});

test("an acoustic exit belongs only to a released session and does not mask other active states", () => {
  for (const [reason,label] of [["audio-link","Ses bağlantısı kesildi"],["input-path","Mikrofon akışı kesildi"],["output-disabled","Yanıt sesi kapatıldı"]]) {
    assert.deepEqual(astralAcousticStopNotice(reason,false), { reason,label });
    assert.equal(astralAcousticStopNotice(reason,true), undefined);
  }
  assert.equal(astralAcousticStopNotice(null,false), undefined);
  assert.deepEqual(astralPresence("idle","offline",false,false,false,true), {
    mode:"acoustic_stopped",label:"Akustik sohbet durdu",detail:"Çekirdek çevrimdışı",staticOrbit:true,liveOrbit:false,
  });
  assert.equal(astralPresence("idle","online",false,true,false,true).mode,"arming");
  for (const state of ["listening","speaking","processing","awaiting_approval","responding","error"]) {
    assert.equal(astralPresence(state,"online",false,false,false,true).mode,state);
  }
});
