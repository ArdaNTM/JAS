import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";

const frame = (end = false, quietTailMs) => ({ data: { frames: new Float32Array(1600).fill(.1).buffer, end, quietTailMs } });
async function caseFrame(ui, result, end = false, quietTailMs) {
  const local = ui.holdPcm();
  ui.worklets.at(-1).port.onmessage(frame(end, quietTailMs));
  await flush();
  local.resolve(result);
  await flush();
}

test("actual hook requires independent acoustic readiness and Core acknowledgement before microphone", async () => {
  for (const [options, expectedCapture] of [
    [{ sherpa: true }, [0, 0, 0]],
    [{ sherpa: true, acousticConversation: true, acousticAcknowledged: false }, [0, 0, 0]],
    [{ sherpa: true, acousticConversation: true, echoCancellation: false }, [1, 1, 1]],
    [{ sherpa: true, acousticConversation: true, echoCancellation: true, trackInitiallyEnded: true }, [1, 1, 1]],
  ]) {
    const ui = mountVoice(options);
    try {
      ui.stream.onopen();
      await ui.render().startAcousticConversation();
      assert.equal(ui.render().active, false);
      assert.deepEqual(ui.capture(), expectedCapture);
      assert.equal(ui.worklets.length, 0, "a passive prepared context cannot create a capture graph");
    } finally { ui.dispose(); }
  }
});

test("woken final text only reaches the live conversation callback; unarmed, partial and stopped speech do not", async () => {
  const turns = [];
  const ui = mountVoice({ sherpa: true, acousticConversation: true, echoCancellation: true,
    onTranscript: (...args) => { turns.push(args); return true; } });
  try {
    ui.stream.onopen();
    await ui.render().startAcousticConversation();
    assert.equal(ui.render().conversationActive, true);
    assert.deepEqual(ui.capture(), [1, 0, 0]);
    const start = ui.requests.find(r => r.path.endsWith("/sessions"));
    assert.deepEqual(start.body, { session_id: ui.render().sessionId, acoustic_chat: true, confirmed: true });
    await caseFrame(ui, { transcript: "Ortamda söyledim" }, true);
    await caseFrame(ui, { wake_detected: true, listening: true, transcript: "yarım metin" });
    await caseFrame(ui, { listening: true, transcript: "" }, true); // wake phrase alone
    assert.deepEqual(turns, []);
    await caseFrame(ui, { transcript: "Merhaba, nasılsın?" }, true);
    assert.deepEqual(turns, [["Merhaba, nasılsın?", true, "acoustic"]]);
    assert.equal(ui.render().transcript, "");
    assert.equal(ui.render().waitingForWake, true);
    await caseFrame(ui, { transcript: "İkinci, izinsiz tur" }, true);
    const late = ui.holdPcm();
    ui.worklets[0].port.onmessage(frame(true));
    await flush();
    await ui.render().stop();
    late.resolve({ wake_detected: true, transcript: "Eski oturum" });
    await flush();
    assert.equal(turns.length, 1);
    assert.deepEqual(ui.capture(), [1, 1, 1]);
  } finally { ui.dispose(); }
});

test("a delayed acoustic wake can cut feedback but echoed text is discarded before a new wake", async () => {
  let now = 100;
  const turns = [];
  const ui = mountVoice({
    sherpa: true, acousticConversation: true, echoCancellation: true, clock: { now: () => now },
    onTranscript: (...args) => { turns.push(args); },
  });
  try {
    ui.stream.onopen();
    await ui.render().startAcousticConversation();
    assert.equal(await ui.render().speak("AURA konuşuyor"), true);
    ui.event(ui.speaks()[0].body);
    ui.buffers[0].scheduled(null);
    await caseFrame(ui, { wake_detected: true, listening: true });
    assert.equal(ui.requests.filter(r => r.path.endsWith("/interrupt")).length, 1);
    now += 500;
    await caseFrame(ui, { transcript: "AURA'nın yankısı" }, true);
    assert.deepEqual(turns, []);
    assert.equal(ui.requests.filter(r => r.body?.discard === true).length, 1);
    assert.equal(ui.render().waitingForWake, true);
    await caseFrame(ui, { transcript: "Yeniden uyanmadan olmaz" }, true);
    assert.deepEqual(turns, []);
    await caseFrame(ui, { wake_detected: true, listening: true });
    await caseFrame(ui, { transcript: "Bu kez gerçekten sana söyledim." }, true);
    assert.deepEqual(turns, [["Bu kez gerçekten sana söyledim.", true, "acoustic"]]);
    assert.equal(ui.render().transcript, "");
    assert.deepEqual(ui.capture(), [1, 0, 0]);
  } finally { ui.dispose(); }
});

test("app binds acoustic conversation only to the local chat path and never stages a busy acoustic draft", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../src/FullDuplexPanel.tsx", import.meta.url), "utf8");
  assert.match(app, /if \(source === "acoustic"\) return capture \? sendConversation\(directive, "live", true, capture\)[\s\S]*?: sendConversation\(directive, "live", true\);[\s\S]*?stageTranscript\(directive, "full-duplex"\)/);
  assert.match(panel, /function startAcousticConversation\(\)[\s\S]*?window\.confirm\([\s\S]*?voice\.startAcousticConversation\(\)/);
});

test("acoustic session will not start muted, and mute/reconnect/provider failure all retire pending speech", async () => {
  for (const fail of ["mute", "event-link", "provider", "manual"]) {
    const turns = [];
    const ui = mountVoice({ sherpa: true, acousticConversation: true, echoCancellation: true,
      onTranscript: (...args) => { turns.push(args); } });
    try {
      await ui.render().startAcousticConversation(); // no event connection
      assert.equal(ui.capture()[0], 0);
      ui.stream.onopen();
      ui.render().setOutputEnabled(false);
      await ui.render().startAcousticConversation();
      assert.equal(ui.capture()[0], 0);
      ui.render().setOutputEnabled(true);
      await ui.render().startAcousticConversation();
      await caseFrame(ui, { wake_detected: true, listening: true });
      const late = ui.holdPcm();
      ui.worklets[0].port.onmessage(frame(true));
      await flush();
      if (fail === "mute") ui.render().setOutputEnabled(false);
      if (fail === "event-link") ui.stream.onerror();
      if (fail === "manual") await ui.render().interruptAndListen();
      if (fail === "provider") late.reject(new Error("provider down"));
      else late.resolve({ transcript: "Geciken akustik metin" });
      await flush();
      assert.deepEqual(turns, []);
      assert.equal(ui.render().active, fail === "manual");
      if (fail === "manual") {
        await caseFrame(ui, { transcript: "Uyanmadan söylenen metin" }, true);
        assert.equal(ui.requests.filter(r => r.body?.discard === true).length, 1);
        assert.deepEqual(turns, []);
      }
      if (fail === "event-link") {
        ui.stream.onopen();
        assert.equal(ui.render().active, false);
        assert.deepEqual(ui.capture(), [1, 1, 1]);
      }
    } finally { ui.dispose(); }
  }
});

test("acoustic context close during pending acknowledgement cannot acquire mic; a busy accepted turn makes no draft", async () => {
  const ui = mountVoice({ sherpa: true, acousticConversation: true, echoCancellation: true,
    onTranscript: () => false });
  try {
    ui.stream.onopen();
    const pending = ui.holdStartPost();
    const start = ui.render().startAcousticConversation();
    await flush();
    ui.stream.onerror();
    pending.resolve();
    await start;
    assert.deepEqual(ui.capture(), [0, 0, 0]);
    assert.equal(ui.requests.filter(r => r.method === "DELETE").length, 1);
    ui.stream.onopen();
    await ui.render().startAcousticConversation();
    await caseFrame(ui, { wake_detected: true, listening: true });
    await caseFrame(ui, { transcript: "Yanıt meşgul" }, true);
    assert.equal(ui.render().transcript, "");
    assert.match(ui.render().message, /bu sözler gönderilmedi/);
  } finally { ui.dispose(); }
});

test("acoustic text stays out of rendered history, subtitles and unrelated turn context", async () => {
  const { createServer } = await import("vite");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  try {
    const { default: ChatTranscript } = await server.ssrLoadModule("/src/components/ChatTranscript.tsx");
    const html = renderToStaticMarkup(createElement(ChatTranscript, { turns: [
      { id: "p1", role: "user", content: "Gizli akustik söz", acousticSessionId: "s1" },
      { id: "p2", role: "assistant", content: "Gizli akustik yanıt", acousticSessionId: "s1" },
      { id: "written", role: "user", content: "Yazılı ve görünür" },
    ] }));
    assert.match(html, /Yazılı ve görünür/);
    assert.doesNotMatch(html, /Gizli akustik/);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /<ChatTranscript turns=\{visibleChatHistory\}/);
    assert.match(app, /latestReply = \[\.\.\.visibleChatHistory\]/);
    assert.match(app, /pairedConversationHistory\(chatHistory, acousticSessionId,/);
    const projection = await server.ssrLoadModule("/src/voice/replyContextClaims.ts");
    const privateRows = [
      { id:"x", role:"user", content:"Özel soru.", acousticSessionId:"s1", conversation:true, conversationReplyId:"y" },
      { id:"y", role:"assistant", content:"Özel yanıt.", acousticSessionId:"s1", conversation:true, conversationReplyId:"y" },
    ];
    assert.deepEqual(projection.pairedConversationHistory(privateRows, "s2", () => true), []);
    assert.deepEqual(projection.pairedConversationHistory(privateRows, undefined, () => true), []);
    assert.deepEqual(projection.pairedConversationHistory(privateRows, "s1", () => true).map(row => row.content), ["Özel soru.", "Özel yanıt."]);
    assert.match(app, /!turn\.acousticSessionId \|\| turn\.acousticSessionId === id/);
    assert.doesNotMatch(app, /setAssistantHistory\(chatHistory\.filter/);
  } finally { await server.close(); }
});


test("acoustic final opens the local write panel for direct Turkish addresses only, no model fallback", async () => {
  let opened = 0;
  let panelEligible = true;
  const turns = [];
  const ui = mountVoice({
    sherpa: true, acousticConversation: true, echoCancellation: true,
    onTranscript: (...args) => { turns.push(args); },
    openAddressedComposer: () => { opened++; return panelEligible; },
  });
  const cleanWake = () => caseFrame(ui, { wake_detected: true, listening: true });
  const final = transcript => caseFrame(ui, { transcript }, true);
  try {
    ui.stream.onopen();
    await ui.render().startAcousticConversation();
    await final("Sohbeti aç");
    await cleanWake();
    await caseFrame(ui, { transcript: "Sohbeti aç", listening: true }); // Not final.
    assert.equal(opened, 0);
    await final("Sohbeti açar mısın?");
    assert.equal(opened, 1);
    assert.deepEqual(turns, []);
    assert.equal(ui.render().message, "Yazı paneli açıldı.");
    assert.equal(ui.render().transcript, "");
    assert.equal(ui.render().waitingForWake, true);
    await final("Sohbeti aç"); // The same old wake cannot open twice.
    assert.equal(opened, 1);
    assert.deepEqual(turns, []);

    // A genuine addressed question can still be discussed, but not executed
    // when it is a negation, a quoted line, or a request combined with another task.
    for (const text of [
      "Sohbeti açma.", "«Sohbeti açar mısın?» diye sordum.",
      "Sohbeti aç ve linki gönder.", "Sohbeti açabilir misin diye konuştuk.",
    ]) {
      await cleanWake();
      await final(text);
      assert.deepEqual(turns.at(-1), [text, true, "acoustic"]);
    }
    assert.equal(opened, 1);
    assert.equal(turns.length, 4);

    panelEligible = false;
    await cleanWake();
    await final("Lütfen yazı panelini aç.");
    assert.equal(opened, 2);
    assert.equal(ui.render().message, "Yazı paneli şimdi açılamıyor.");
    assert.equal(turns.length, 4, "unavailable UI must never turn into a model or task request");
    assert.equal(ui.render().transcript, "");
  } finally { ui.dispose(); }
});


test("an acoustic shortcut that overlaps AURA's playback cannot open the write panel", async () => {
  let now = 100;
  const ui = mountVoice({
    clock: { now: () => now }, sherpa: true, acousticConversation: true, echoCancellation: true,
    onTranscript: () => assert.fail("echo must not reach model"),
    openAddressedComposer: () => assert.fail("echo must not open paper"),
  });
  try {
    ui.stream.onopen();
    await ui.render().startAcousticConversation();
    assert.equal(await ui.render().speak("Yazı panelinden bahsediyorum."), true);
    ui.event(ui.speaks().at(-1).body);
    ui.buffers[0].scheduled(null);
    await caseFrame(ui, { wake_detected: true, listening: true });
    now += 500;
    await caseFrame(ui, { transcript: "Yazı panelini aç." }, true);
    assert.equal(ui.requests.filter(r => r.body?.discard === true).length, 1);
    assert.match(ui.render().message, /çakışan sözler gönderilmedi/);
    assert.equal(ui.render().transcript, "");
  } finally { ui.dispose(); }
});


test("only accepted acoustic finals and exact scheduled speech tickets carry local timing", async () => {
  let now = 100;
  const captureClock = { currentTime: 1.375, state: "running" };
  const turn = [];
  let schedules = 0;
  const ui = mountVoice({
    clock: { now: () => now }, captureClock, sherpa: true, acousticConversation: true, echoCancellation: true,
    onTranscript: (...args) => { turn.push(args); return true; },
  });
  try {
    ui.stream.onopen();
    await ui.render().startAcousticConversation();
    await caseFrame(ui, { transcript: "Başıboş" }, true, 500);
    assert.deepEqual(turn, []);
    await caseFrame(ui, { wake_detected: true, listening: true });
    now = 250;
    const pending = ui.holdPcm();
    const captured = frame(true, 700);
    captured.data.endFrame = 16000;
    ui.worklets.at(-1).port.onmessage(captured);
    await flush();
    now = 370;
    pending.resolve({ transcript: "Merhaba!" });
    await flush();
    assert.deepEqual(turn, [["Merhaba!", true, "acoustic", {
      quietTailMs: 700, endFrameReceivedAt: 250, finalPcmDispatchedAt: 250, finalPcmReceivedAt: 370, workletDeliveryMs: 375,
    }]]);
    assert.equal(ui.requests.some(r => r.body && ["quietTailMs", "endFrame", "workletDeliveryMs", "finalPcmDispatchedAt"].some(key => key in r.body)),
      false, "sample clock and metrics never travel with audio");
    captureClock.state = "suspended";
    await caseFrame(ui, { wake_detected: true, listening: true });
    const unmeasured = ui.holdPcm();
    ui.worklets.at(-1).port.onmessage(captured);
    await flush();
    unmeasured.resolve({ transcript: "Nasılsın?" });
    await flush();
    assert.equal(turn.at(-1)[0], "Nasılsın?");
    assert.equal("workletDeliveryMs" in turn.at(-1)[3], false, "clock availability does not gate conversation");
    const id = ui.render().sessionId;
    assert.equal(await ui.render().speak("Başka bir ses"), true);
    assert.equal(await ui.render().speak("Ölçülen yanıt", undefined, id, () => { schedules++; }), true);
    assert.equal(schedules, 0, "HTTP acknowledgements are not scheduled audio");
    ui.event(ui.speaks()[0].body);
    ui.buffers[0].scheduled(null);
    assert.equal(schedules, 0);
    ui.event(ui.speaks()[1].body);
    assert.equal(schedules, 0, "SSE receipt is not scheduled audio");
    ui.buffers[1].scheduled(null);
    assert.equal(schedules, 1);
    ui.event(ui.speaks()[1].body);
    assert.equal(ui.buffers.length, 2, "repeat SSE cannot reuse the timing ticket");
    assert.equal(await ui.render().speak("Eski ölçüm", undefined, id, () => { schedules++; }), true);
    ui.event(ui.speaks()[2].body);
    ui.render().setOutputEnabled(false);
    ui.buffers[2].scheduled(null);
    assert.equal(schedules, 1, "late schedule cannot cross mute/close");
  } finally { ui.dispose(); }
});

test("explicit acoustic opening starts a silent output preparation before Core or microphone and transfers only its own player", async () => {
  const ui = mountVoice({ sherpa: true, acousticConversation: true, acousticStartReady: 1, echoCancellation: true });
  try {
    assert.equal(ui.players.length,0);
    await ui.render().startAcousticConversation(); // No event link, obtains no output context.
    assert.equal(ui.players.length,0);
    ui.stream.onopen();
    const warmed = ui.holdOutput();
    const health = ui.holdReadiness(); // A redundant read remains blocked.
    const acknowledged = ui.holdStartPost();
    const opening = ui.render().startAcousticConversation();
    const player = ui.players[0];
    assert.equal(player.prepares,1);
    assert.deepEqual(ui.capture(),[0,0,0]);
    assert.equal(ui.buffers.length,0);
    assert.equal(ui.requests.filter(row=>row.path==="/api/speech/sessions").length,1);
    acknowledged.resolve();
    await opening; // Neither silent output preparation nor a duplicate GET holds capture.
    health.resolve();
    assert.equal(ui.render().active,true);
    assert.deepEqual(ui.capture(),[1,0,0]);
    assert.equal(player.closes,0);
    warmed.resolve();
    assert.equal(await ui.render().speak("Hazır."),true);
    ui.event(ui.speaks()[0].body);
    assert.equal(ui.buffers[0].player,player);
    assert.equal(ui.players.length,1);
    await ui.render().interruptAndListen();
    assert.equal(player.closes,0,"barge-in keeps the confirmed context");
    await ui.render().stop();
    assert.equal(player.closes,1,"stopping retires output as well as capture");
  } finally { ui.dispose(); }
});

test("retiring a provisional older Core while its readiness check waits closes only its exact session", async () => {
  const ui = mountVoice({ sherpa: true, acousticConversation: true, echoCancellation: true });
  const held = ui.holdReadiness();
  try {
    ui.stream.onopen();
    const opening = ui.render().startAcousticConversation();
    await flush();
    const created = ui.requests.find(row => row.method === "POST" && row.path === "/api/speech/sessions");
    assert.ok(created, "the older local Core acknowledges a provisional session before its readiness read");
    assert.deepEqual(ui.capture(), [0,0,0]);
    await ui.render().stop();
    held.resolve();
    await opening;
    assert.deepEqual(ui.capture(), [0,0,0]);
    assert.deepEqual(ui.requests.filter(row => row.method === "DELETE").map(row => row.path),
      ["/api/speech/sessions/" + created.body.session_id]);
    assert.equal(ui.render().active, false);
  } finally { held.resolve(); ui.dispose(); }
});

test("cancel, refusal, mute and event disconnect retire only the provisional acoustic output", async () => {
  for (const reason of ["cancel","refused","mute","events","unmount"]) {
    const ui = mountVoice({ sherpa:true, acousticConversation:true, echoCancellation:true,
      acousticAcknowledged:reason!=="refused" });
    let disposed = false;
    try {
      ui.stream.onopen();
      const quiet = ui.holdOutput();
      const delayed = ui.holdStartPost();
      const opening = ui.render().startAcousticConversation();
      const player = ui.players[0];
      assert.equal(player.prepares,1);
      await flush();
      switch (reason) {
        case "cancel": await ui.render().stop(); break;
        case "mute": ui.render().setOutputEnabled(false); break;
        case "events": ui.stream.onerror(); break;
        case "unmount": ui.dispose(); disposed = true; break;
      }
      delayed.resolve();
      await opening;
      assert.equal(player.closes,1,reason);
      quiet.reject(Error("late output startup failure"));
      await flush();
      assert.equal(ui.render().active,false,reason);
      assert.deepEqual(ui.capture(),[0,0,0],reason);
      assert.equal(ui.buffers.length,0,reason);
      if (reason==="cancel") {
        await ui.render().startAcousticConversation();
        assert.equal(ui.render().active,true);
        assert.equal(ui.players[1].prepares,1);
        assert.equal(ui.players[1].closes,0);
        await ui.render().stop();
        assert.equal(ui.players[1].closes,1);
      }
    } finally { if(!disposed)ui.dispose(); }
  }
});

test("ordinary PCM transcription session never proactively prepares reply output", async () => {
  const ui = mountVoice({ sherpa:true });
  try {
    ui.stream.onopen();
    await ui.render().start("sherpa");
    assert.equal(ui.render().active,true);
    assert.equal(ui.players.length,0);
    assert.deepEqual(ui.capture(),[1,0,0]);
    await ui.render().stop();
  } finally { ui.dispose(); }
});

test("acoustic single PCM renews the confirmed lease; ordinary PCM does not add confirmation", async () => {
  for (const acoustic of [true,false]) {
    const ui = mountVoice({sherpa:true,acousticConversation:true,echoCancellation:true});
    try {
      ui.stream.onopen();
      if (acoustic) await ui.render().startAcousticConversation();
      else await ui.render().start("sherpa");
      assert.equal(ui.render().active,true);
      await caseFrame(ui,{ wake_detected:false, listening:false },false);
      const request = ui.requests.find(r=>r.path.endsWith("/pcm"));
      assert.equal(request.body.confirmed,acoustic ? true : undefined);
      assert.equal(Buffer.from(request.body.pcm_base64,"base64").length,6400);
    } finally { ui.dispose(); }
  }
});

test("a wake sent before a reply began does not interrupt that new clip or admit its overlapped text", async () => {
  let now = 100;
  const heard = [];
  const ui = mountVoice({sherpa:true,acousticConversation:true,echoCancellation:true,clock:{now:()=>now},
    onTranscript:(...args)=>{heard.push(args);}});
  try {
    ui.stream.onopen();
    await ui.render().startAcousticConversation();
    const held = ui.holdPcm();
    ui.worklets[0].port.onmessage(frame(false));
    await flush();
    assert.equal(await ui.render().speak("Yeni başlayan kapsamdaki yanıt."),true);
    ui.event(ui.speaks()[0].body);
    ui.buffers[0].scheduled(null);
    held.resolve({wake_detected:true,listening:true});
    await flush();
    assert.equal(ui.requests.filter(r=>r.path.endsWith("/interrupt")).length,0);
    assert.equal(ui.render().speaking,true);
    await caseFrame(ui,{transcript:"Yankıyla örtülen kısım."},true);
    assert.equal(ui.requests.filter(r=>r.body?.discard===true).length,1);
    assert.deepEqual(heard,[]);
    ui.buffers[0].resolve();
    await flush();
    now += 500;
    await caseFrame(ui,{wake_detected:true,listening:true});
    await caseFrame(ui,{transcript:"Şimdi yeni bir tur."},true);
    assert.deepEqual(heard,[["Şimdi yeni bir tur.",true,"acoustic"]]);
  } finally { ui.dispose(); }
});

test("a stale local HTTP final cannot open the writer, dispatch a turn, or keep the mic active", async () => {
  let now = 100;
  const heard = [];
  let opened = 0;
  const ui = mountVoice({sherpa:true,acousticConversation:true,echoCancellation:true,clock:{now:()=>now},
    onTranscript:(...args)=>{heard.push(args);},openAddressedComposer:()=>{opened++;return true;}});
  try {
    ui.stream.onopen();
    await ui.render().startAcousticConversation();
    await caseFrame(ui,{wake_detected:true,listening:true});
    const held = ui.holdPcm();
    ui.worklets[0].port.onmessage(frame(true));
    await flush();
    now += 1500;
    held.resolve({transcript:"Sohbeti aç"});
    await flush();
    assert.equal(opened,0);
    assert.deepEqual(heard,[]);
    assert.equal(ui.render().active,false);
    assert.equal(ui.capture()[1],1);
  } finally { ui.dispose(); }
});

test("owner stop retires the exact Core lease while browser driver cleanup is still pending", async () => {
  const ui = mountVoice({sherpa:true,acousticConversation:true,echoCancellation:true});
  const hold = ui.holdCaptureClose();
  try {
    ui.stream.onopen();
    await ui.render().startAcousticConversation();
    const old = ui.render().sessionId;
    const completion = ui.render().stop();
    await flush();
    assert.deepEqual(ui.capture(),[1,1,1]);
    assert.match(ui.requests.find(r=>r.method==="DELETE").path,new RegExp(old+"$"));
    assert.equal(ui.render().active,false);
    await completion; // Core ACK does not wait for the still-held audio driver.
    await ui.render().startAcousticConversation();
    const fresh = ui.render().sessionId;
    assert.notEqual(fresh,old);
    hold.resolve();
    await flush();
    assert.equal(ui.render().sessionId,fresh);
    assert.deepEqual(ui.capture(),[2,1,1]);
  } finally { hold.resolve(); ui.dispose(); }
});

test("a stale first worklet block after renderer stall is never uploaded, even before a final",async ()=>{
  for(const [end,pausedClock] of [[false,false],[true,false],[false,true]]){
    const captureClock={state:pausedClock?"suspended":"running",currentTime:7.0};
    const ui=mountVoice({captureClock,sherpa:true,acousticConversation:true,echoCancellation:true});
    try{
      ui.stream.onopen();
      await ui.render().startAcousticConversation();
      const offered=frame(end,end?500:undefined);
      offered.data.endFrame=1600;
      ui.worklets[0].port.onmessage(offered);
      await flush();
      assert.equal(ui.requests.filter(r=>r.path.endsWith("/pcm")).length,pausedClock?1:0);
      assert.equal(ui.render().active,pausedClock);
      assert.equal(ui.capture()[1],pausedClock?0:1);
    }finally{ui.dispose();}
  }
});
