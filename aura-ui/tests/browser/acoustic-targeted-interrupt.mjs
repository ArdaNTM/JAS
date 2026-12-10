/** Built AURA, controlled PCM + fake audio scheduling. No microphone or speaker. */
import assert from "node:assert/strict";
import { createServer, request as upstreamRequest } from "node:http";
import { pathToFileURL } from "node:url";
import { makeCanonicalPcmWav } from "../fixtures/canonical-pcm-wav.mjs";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const { AURA_TEST_PLAYWRIGHT, AURA_TEST_CHROMIUM, AURA_TEST_BROWSER_URL } = process.env;
const preview = new URL(AURA_TEST_BROWSER_URL);
assert.equal(preview.protocol, "http:");
assert.equal(preview.hostname, "127.0.0.1");
const { chromium } = await import(pathToFileURL(AURA_TEST_PLAYWRIGHT).href);
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const wait = async (probe, label) => {
  for (let i = 0; i < 250; i++) {
    if (probe()) return;
    await delay(15);
  }
  assert.fail(label);
};

async function verify(negotiated, mode="interrupt") {
  const testManualQuietCut = mode.startsWith("manual-quiet-cut");
  const testActiveManualCut = mode === "manual-quiet-cut-active";
  const testObsoleteCutWarning = mode === "obsolete-cut-warning";
  const testFirstSynthesisFailure = mode.startsWith("first-synthesis-");
  const testAcknowledgedAudioFailure = mode.startsWith("acknowledged-audio-");
  const testMissingReady = mode.startsWith("missing-ready-");
  const testOutputLoss = mode.startsWith("output-loss-");
  const testOutputLossWithContinuation = mode === "output-loss-continuation";
  const testExactRemoteRetirement = mode.startsWith("remote-ack-cut-");
  const testRemoteWithContinuation = mode === "remote-ack-cut-continuation";
  const testMissingWithContinuation = mode === "missing-ready-continuation";
  const testDispatchedContinuation = mode === "acknowledged-audio-continuation";
  const testMalformedAudio = mode === "acknowledged-audio-malformed";
  const invalidSynthesisAck = mode === "first-synthesis-bad-ack";
  const lateSynthesisError = mode === "first-synthesis-after-start";
  const releaseSynthesisError = Promise.withResolvers();
  const testAudioDelivery = mode === "delivery";
  const testSignal = mode === "pcm-signal";
  const testExactLead = mode === "lead-in" || mode === "lead-in-quiet";
  const testQuietPrefix = mode === "lead-in-quiet";
  const testClock = mode.startsWith("clock-");
  const actualClockHandoff = testClock && mode !== "clock-legacy";
  const testGraphOnset = mode === "clock-graph-onset";
  const testTrimmedBoundary = testGraphOnset || mode === "clock-trimmed-boundary" || mode === "clock-trim-cut";
  const testRejectQueued = mode === "ack-before-schedule";
  const testHandoff = mode === "ack-handoff" || testRejectQueued;
  const firstAckRelease = Promise.withResolvers();
  const testVoiceLimit = mode === "limit";
  const testFallbackTarget = mode.startsWith("fallback-target");
  const fallBackFault = mode.slice("fallback-target-".length);
  const releaseFallbackAck = Promise.withResolvers();
  const testContext = mode === "context" || testFallbackTarget;
  const testWarmOutput = mode === "warm";
  const testPlaybackWake = mode === "playback-wake";
  const playbackWakeReceived = Promise.withResolvers();
  const releasePlaybackWake = Promise.withResolvers();
  let holdNextWake = false, discardedEchoes = 0;
  const browser = await chromium.launch({ executablePath: AURA_TEST_CHROMIUM, headless: true,
    args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
  let context;
  let base = preview;
  let held;
  let handshakeCount = 0;
  const responseTimes = [];
  let browserClosed = false;
  const testCommitted = mode === "committed";
  const testAcknowledgment = mode === "acknowledgment";
  const testBrief = mode === "brief" || testAcknowledgment;
  const firstUtterance = testAcknowledgment ? "Olur." : "Hayır.";
  const explanation = testAcknowledgment ? "Önce kısa bir örnekle başlayalım." : "O koşulda farklı çalışır.";
  let releaseBoundary, releaseContinuation;
  const proxy = testCommitted || testBrief || testFirstSynthesisFailure || testAcknowledgedAudioFailure || testMissingReady || testExactRemoteRetirement || testManualQuietCut || testOutputLoss ? createServer((incoming, outgoing) => {
    if (incoming.url === "/api/assistant/respond/stream") {
      incoming.resume();
      handshakeCount++;
      outgoing.writeHead(200, {
        "Content-Type": "application/x-ndjson", "Cache-Control": "no-store",
      });
      if (handshakeCount === 1) outgoing.on("close", () => { browserClosed = !outgoing.writableEnded; });
      const emit = delta => outgoing.write(JSON.stringify({ delta }) + "\n");
      if (testFirstSynthesisFailure || testAcknowledgedAudioFailure || testMissingReady || testExactRemoteRetirement || testManualQuietCut || testOutputLoss) {
        const terminal = () => outgoing.end(JSON.stringify({
          done:true, model:"fixture", finish_reason:"stop", voice_terminal:1,
        }) + "\n");
        if (handshakeCount === 1) {
          emit("Bu ilk cümle hazır. ");
          held = terminal;
          releaseContinuation = () => emit("İkinci cümle geçerli. ");
        } else {
          emit("Yeni sesli yanıt hazır.");
          terminal();
        }
        return;
      }
      if (testAcknowledgment) {
        emit("Olur.");
        releaseBoundary = () => emit(" ");
      } else {
        emit(testBrief ? firstUtterance + " " : "Evet.");
      }
      held = () => {
        if (testBrief) emit(explanation);
        outgoing.write(JSON.stringify({ done: true, model: "fixture", finish_reason: "stop", voice_terminal: 1 }) + "\n");
      };
      return; // Hold EOF until Chromium closes the body after commitment.
    }
    const upstream = upstreamRequest(new URL(incoming.url, preview), { method: incoming.method }, reply => {
      outgoing.writeHead(reply.statusCode, reply.headers);
      reply.pipe(outgoing);
    });
    upstream.on("error", () => outgoing.destroy());
    incoming.pipe(upstream);
  }) : null;
  const releaseCut = Promise.withResolvers();
  const releaseWaitingReply = Promise.withResolvers();
  try {
    if (proxy) {
      await new Promise(resolve => proxy.listen(0, "127.0.0.1", resolve));
      base = new URL(`http://127.0.0.1:${proxy.address().port}/`);
    }
    context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    await installSyntheticAcousticCapture(context,{holdOutputResume:testWarmOutput || testRejectQueued,
      realWavDecode:testOutputLoss || testAcknowledgedAudioFailure || testSignal || testHandoff || testClock || testExactLead || testAcknowledgment,
      observeGraph:testGraphOnset,
      offlineTimeline:testClock ? (actualClockHandoff ? "clocked" : "legacy") : testExactLead ? "legacy" : undefined});
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [], pcm = [], speeches = [], cuts = [], responseTurns = [], contexts = [], external = [];
    const firstAudioReports = [];
    let newSessionObservedWarm = false;
    let session;
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", dialog => { assert.match(dialog.message(), /Kulaklıkla kullan/); void dialog.accept(); });
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== base.origin) { external.push(url.origin); return route.abort("blockedbyclient"); }
      if (url.pathname === "/health") {
        return route.fulfill({ json: { status:"healthy", core:"healthy", gateway:"healthy" } });
      }
      if (url.pathname === "/api/contract") {
        return route.fulfill({ json: { contract_version:1 } });
      }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/speech/health") return route.fulfill({ json: {
        sherpa_onnx: { enabled:true, available:true, asr_language:"tr-TR", wake_phrase:"Hey AURA" },
        tts_readiness: { provider:"piper", registered:true, turkish_config_validated:true },
        local_acoustic_conversation_available:true, full_duplex_available:true,
      } });
      if (url.pathname === "/api/speech/sessions") {
        const request = req.postDataJSON();
        assert.equal(request.confirmed, true);
        assert.equal(request.acoustic_chat, true);
        if (testWarmOutput) {
          const state = await page.evaluate(() => ({
            outputs:window.__voice.outputContexts, resumes:window.__voice.outputResumes,
            captures:window.__voice.captures, sources:window.__voice.sources,
          }));
          assert.deepEqual(state,{outputs:1,resumes:1,captures:0,sources:0});
          newSessionObservedWarm = true;
        }
        session = request.session_id;
        return route.fulfill({ json: { session_id:session, state:"listening", acoustic_chat:true,
          ...(negotiated ? { targeted_interrupt:true } : {}) } });
      }
      if (url.pathname === "/api/speech/sessions/pcm") {
        const body = req.postDataJSON();
        assert.equal(body.session_id, session);
        if (body.discard) {
          discardedEchoes++;
          return route.fulfill({ json: { session_id:session, discarded:true } });
        }
        const frame = pcm.shift();
        assert.ok(frame);
        if (testPlaybackWake && holdNextWake && frame.wake_detected) {
          holdNextWake = false;
          playbackWakeReceived.resolve();
          await releasePlaybackWake.promise;
        }
        return route.fulfill({ json: { session_id:session, ...frame } });
      }
      if (url.pathname === "/api/assistant/respond/stream") {
        const body = req.postDataJSON();
        assert.ok(body.live_voice && body.conversation_only);
        responseTurns.push(body.message);
        responseTimes.push(performance.now());
        contexts.push(body.history);
        if (testCommitted || testBrief || testFirstSynthesisFailure || testAcknowledgedAudioFailure || testMissingReady || testExactRemoteRetirement || testManualQuietCut || testOutputLoss) {
          assert.equal(await req.headerValue("x-aura-voice-terminal"), "1");
          return route.continue();
        }
        if (testContext && body.message === "Yanıt başlamadan kes.") {
          await releaseWaitingReply.promise;
          // The fixture remains faithful if the HTTP cancellation wins the race.
          return route.fulfill({ contentType:"application/x-ndjson",
            body:'{"delta":"Geç yanıt asla okunmaz."}\n{"done":true}\n' }).catch(() => undefined);
        }
        const limited = testVoiceLimit && body.message === "Sınır denemesi.";
        const noSentence = testVoiceLimit && body.message === "Yarım cümle denemesi.";
        const spoken = testContext && body.message === "Kesilecek tur."
          ? "İlk örnek cümle hazır. Okunmayan ikinci ayrıntı: çivit kaynak. "
          : testContext && body.message === "Son bağımsız tur." ? "Son tur başladı. Devam bölümü hazır."
          : limited ? "İlk cümle tamam. Yarım kalan söz"
          : noSentence ? "Kapanmadan kesilen söz"
          : (testAudioDelivery || testHandoff || testClock) && body.message === "İki bölümlü yanıt."
          ? "İlk bölüm hazır. İkinci bölüm de hazır." : "Peki.";
        const terminal = {done:true,finish_reason:limited || noSentence ? "length" : "stop"};
        return route.fulfill({ status:200, contentType:"application/x-ndjson",
          body:JSON.stringify({delta:spoken})+"\n"+JSON.stringify(terminal)+"\n" });
      }
      if (url.pathname === "/api/speech/sessions/speak") {
        const request = req.postDataJSON();
        assert.equal(request.session_id, session);
        assert.equal(request.confirmed, true);
        speeches.push(request);
        if (testFirstSynthesisFailure && speeches.length === 1) {
          if (lateSynthesisError) await releaseSynthesisError.promise;
          return invalidSynthesisAck
            ? route.fulfill({ json:{ session_id:session, speech_request_id:"wrong-clip" } })
            : route.fulfill({ status:503, json:{} });
        }
        if (testHandoff && speeches.length === 1) {
          const wrong = await firstAckRelease.promise;
          return route.fulfill({ json: { session_id:session,
            speech_request_id:wrong ? "delayed-wrong-correlation" : request.speech_request_id } }).catch(() => undefined);
        }
        if (fallBackFault === "wrong-ack" && speeches.length === 2) {
          await releaseFallbackAck.promise;
          return route.fulfill({ json:{ session_id:"other-ack-session", speech_request_id:request.speech_request_id } });
        }
        return route.fulfill({ json: { session_id:session, speech_request_id:request.speech_request_id } });
      }
      if (url.pathname === "/api/speech/sessions/interrupt") {
        const request = req.postDataJSON();
        assert.equal(request.session_id, session);
        cuts.push(request);
        await releaseCut.promise;
        if (testObsoleteCutWarning) return route.fulfill({status:503,json:{}});
        return route.fulfill({ json: { session_id:session, state:"listening",
          ...(negotiated ? { target_speech_request_id: request.target_speech_request_id, applied:false } : {}) } });
      }
      if (url.pathname === "/api/speech/sessions/latency") {
        const sample = req.postDataJSON();
        if (sample?.stage === "browser_first_audio") firstAudioReports.push(sample);
        return route.fulfill({ json: { ok:true } });
      }
      return route.fulfill({ status:404, json:{} });
    });

    async function send(frame) {
      pcm.push(frame);
      const ack = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/pcm")
        && r.request().postDataJSON()?.discard !== true);
      await page.evaluate(end => window.__voice.frames.at(-1)({
        frames:new Float32Array(1600).fill(.025).buffer, end, quietTailMs:end ? 500 : 0,
      }), frame.complete);
      assert.equal((await ack).status(), 200);
    }
    const turn = async text => {
      await send({ complete:false, wake_detected:true, listening:true, transcript:"" });
      await send({ complete:true, wake_detected:false, listening:false, transcript:text });
    };
    const emit = (event, data) => page.evaluate(({event,data}) => {
      window.__voice.events.at(-1).onmessage({data:JSON.stringify({event,data})});
    }, {event,data});
    const ready = (request, encoded) => emit("SpeechAudioReady", {
      session_id:session, speech_request_id:request.speech_request_id, audio_base64:encoded, mime_type:"audio/wav",
    });
    const targetEvent = (request, other = false) => emit("SpeechAudioStop", {
      session_id:other ? "unrelated" : session,
      target_speech_request_id:request.speech_request_id,
    });
    const starts = () => page.evaluate(() => window.__voice.sources);
    const stops = () => page.evaluate(() => window.__voice.stoppedSources);
    await page.goto(base.href, { waitUntil:"domcontentloaded" });
    await page.getByRole("button", { name:"Ayarlar ve araçlar", exact:true }).click();
    await page.getByRole("button", { name:"Sesli sohbet", exact:true }).click();
    assert.equal(await page.evaluate(() => window.__voice.captures), 0);
    await page.getByRole("button", { name:"Yerel ses hazırlığını kontrol et", exact:true }).click();
    if (testWarmOutput) assert.equal(await page.evaluate(() => window.__voice.outputContexts),0);
    await page.getByRole("button", { name:"Hey AURA ile Türkçe sohbet başlat", exact:true }).click();
    await page.waitForFunction(() => window.__voice.frames.length === 1);
    const cutButton = page.getByRole("button", { name:"Kes ve dinle", exact:true }).last();
    const finishLastPlaying = () => page.evaluate(() => window.__voice.outputs.at(-1).onended());
    if (testManualQuietCut) {
      await turn("Henüz ses çıkmadı.");
      await wait(() => speeches.length === 1 && typeof held === "function", "held model requested first speech");
      const wav = Buffer.from(makeCanonicalPcmWav(300, i => i % 2 ? 750 : -750)).toString("base64");
      if (testActiveManualCut) {
        await ready(speeches[0],wav);
        await page.waitForFunction(() => window.__voice.sources === 1);
      }
      assert.equal(await starts(), Number(testActiveManualCut));
      await cutButton.click();
      const checkpoint = performance.now();
      await wait(() => cuts.length === 1 && browserClosed, "manual cut reaches exact scope and cancels held inference");
      assert.equal(cuts[0].target_speech_request_id,speeches[0].speech_request_id);
      // A late event from the canceled part cannot clear capture or qualify
      // as output while the new address is being recognized.
      await ready(speeches[0],wav);
      await turn("Şimdi yeni komut.");
      if (testActiveManualCut || process.argv.includes("--expect-old-manual-quiet-cut")) {
        await wait(() => discardedEchoes === 2, "old fake (or real) echo tail discards immediate address");
        assert.deepEqual(responseTurns,["Henüz ses çıkmadı."]);
        assert.equal(await starts(),Number(testActiveManualCut));
        await delay(500);
        await turn("Aralıktan sonra yeni komut.");
      }
      await wait(() => speeches.length === 2, "fresh address must reach a distinct synthesis request");
      assert.deepEqual(responseTurns,["Henüz ses çıkmadı.",testActiveManualCut || discardedEchoes > 1 ?
        "Aralıktan sonra yeni komut." : "Şimdi yeni komut."]);
      if (testActiveManualCut || discardedEchoes > 1) {
        assert.equal(discardedEchoes,2);
      } else {
        assert.equal(discardedEchoes,1,"first frame still resets the retired cut epoch");
      }
      assert.equal(contexts[1].length,0,"canceled speech must not be used as history");
      await ready(speeches[1],wav);
      await page.waitForFunction(previous => window.__voice.sources === previous + 1, Number(testActiveManualCut));
      releaseCut.resolve();
      assert.equal(await page.evaluate(() => window.__voice.captures),1);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log(testActiveManualCut
        ? "PASS manual quiet cut: active playback keeps the echo guard."
        : discardedEchoes > 1 ? "BASELINE manual quiet cut: no source played, immediate new address was discarded."
        : `PASS manual quiet cut: fresh address after ${Math.round(responseTimes[1]-checkpoint)} ms; no phantom echo.`);
      return;
    }
    if (testOutputLoss) {
      const firstAck = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/speak") && r.status() === 200);
      await turn("İlk sesi hesaba kat.");
      await (await firstAck).finished();
      await wait(() => speeches.length === 1 && typeof held === "function", "held model requested first speech");
      const wav = Buffer.from(makeCanonicalPcmWav(300, i => i % 2 ? 750 : -750)).toString("base64");
      await ready(speeches[0], wav);
      await page.waitForFunction(() => window.__voice.sources === 1);
      if (testOutputLossWithContinuation) {
        releaseContinuation();
        await wait(() => speeches.length === 2, "model already gave a valid independent continuation");
      }
      await page.evaluate(() => window.__voice.suspendOutput());
      await page.waitForFunction(() => window.__voice.stoppedSources === 1);
      const stock = process.argv.includes("--expect-old-output-loss");
      if (stock || testOutputLossWithContinuation) {
        await delay(400);
        assert.equal(browserClosed, false, "still-open model after browser audio loss");
        if (testOutputLossWithContinuation) {
          await ready(speeches[1], wav);
          await page.waitForFunction(() => window.__voice.sources === 2);
          await finishLastPlaying();
          assert.deepEqual(cuts, [], "local graph loss cannot target Core");
          console.log("PASS browser output loss: independently issued continuation resumes after suspension.");
        } else {
          console.log("BASELINE browser output loss: stopped first graph leaves model open with no continuation.");
        }
        held();
      } else {
        await wait(() => browserClosed, "first graph loss retires held model before its synthetic terminal");
        await page.getByText("İlk yanıt sesi oynatılamadı.", { exact:true }).first().waitFor();
        await ready(speeches[0], wav);
        assert.equal(await starts(), 1, "late duplicate can't revive the interrupted first source");
        await delay(500);
        await turn("Sonraki komut boş değil.");
        await wait(() => speeches.length === 2, "fresh address in same capture after graph interruption");
        assert.deepEqual(contexts, [[], []], "interrupted first graph cannot seed model history");
        await ready(speeches[1], wav);
        await page.waitForFunction(() => window.__voice.sources === 2);
        await finishLastPlaying();
        await delay(500);
        await turn("Ses başlamadan dur.");
        await wait(() => responseTurns.length === 3, "new valid turn reached model");
        assert.deepEqual(contexts[2], [
          { role:"user", content:"Sonraki komut boş değil." },
          { role:"assistant", content:"Yeni sesli yanıt hazır." },
        ], "recovered naturally ended audio is captured as exact history");
        console.log("PASS browser output loss: exact failed first graph retires held model; next clean wake uses same capture.");
      }
      assert.equal(await page.evaluate(() => window.__voice.captures), 1);
      assert.deepEqual(cuts, []);
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      return;
    }
    if (testExactRemoteRetirement) {
      const firstAck = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/speak") && r.status() === 200);
      await turn("İlk sesi dışarıdan kes.");
      await (await firstAck).finished();
      await wait(() => speeches.length === 1 && typeof held === "function", "acknowledged first synthesis");
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const wav = Buffer.from(makeCanonicalPcmWav(300, i => i % 2 ? 750 : -750)).toString("base64");
      if (testRemoteWithContinuation) {
        releaseContinuation();
        await wait(() => speeches.length === 2, "valid continuation dispatched after first ACK");
        await ready(speeches[1],wav);
        await page.waitForFunction(() => window.__voice.sources === 1);
      }
      await targetEvent(speeches[0],true);
      await targetEvent({ speech_request_id:"unrelated-ticket" });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(browserClosed,false,"wrong session and unknown ticket cannot cut inference");
      await targetEvent(speeches[0]);
      const stock = process.argv.includes("--expect-old-remote-ack-cut");
      if (stock || testRemoteWithContinuation) {
        await delay(400);
        assert.equal(browserClosed,false,"model still held on stock or while its continuation is active");
      } else {
        await wait(() => browserClosed,"exact stopped, unstarted first clip retires its held inference");
      }
      await ready(speeches[0],wav);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await starts(), Number(testRemoteWithContinuation), "late stopped clip cannot start");
      assert.equal(await stops(),0, "exact early stop cannot cut continuing audio");
      if (stock || testRemoteWithContinuation) {
        held();
      } else {
        await turn("Yeni komut bağımsız.");
        await wait(() => speeches.length === 2, "fresh address in same open session");
        assert.deepEqual(contexts[1],[]);
        await ready(speeches[1],wav);
        await page.waitForFunction(() => window.__voice.sources === 1);
      }
      assert.equal(await page.evaluate(() => window.__voice.captures),1);
      assert.deepEqual(cuts,[],"remote stop is not echoed into a new server interrupt");
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log(testRemoteWithContinuation
        ? "PASS acknowledged remote stop: valid continuing speech retains authority."
        : stock ? "BASELINE acknowledged remote stop: model still pending after matching unplayed cut."
        : "PASS acknowledged remote stop: held inference retired; independent next utterance plays.");
      return;
    }
    if (testMissingReady) {
      const firstAck = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/speak") && r.status() === 200);
      await turn("İlk ses olayını bekle.");
      await (await firstAck).finished();
      await wait(() => speeches.length === 1 && typeof held === "function", "acknowledged first synthesis with model still open");
      const wav = Buffer.from(makeCanonicalPcmWav(300, i => i % 2 ? 750 : -750)).toString("base64");
      if (testMissingWithContinuation) {
        releaseContinuation();
        await wait(() => speeches.length === 2, "valid continuation dispatched after first ACK");
        await ready(speeches[1],wav);
        await page.waitForFunction(() => window.__voice.sources === 1);
      }
      // Keep synthetic capture alive without producing additional addresses.
      for (let i=0;i<9;i++) {
        await delay(500);
        await send({complete:false,wake_detected:false,listening:false,transcript:""});
      }
      const stock = process.argv.includes("--expect-old-missing-ready");
      if (stock || testMissingWithContinuation) {
        assert.equal(browserClosed,false,"held model remains open on stock, or while valid continuation is active");
      } else {
        assert.equal(browserClosed,true,"exact first AudioReady deadline retires held model without its terminal");
        await page.getByText("İlk yanıt sesi oynatılamadı.",{ exact:true }).first().waitFor();
      }
      await ready(speeches[0],wav);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await starts(), Number(testMissingWithContinuation), "late missing clip cannot revive");
      assert.equal(await stops(),0, "deadline never stops a valid continuing source");
      if (stock || testMissingWithContinuation) {
        held();
      } else {
        await turn("Yeni komut bağımsız.");
        await wait(() => speeches.length === 2, "new request after missing AudioReady");
        assert.deepEqual(contexts[1],[]);
        await ready(speeches[1],wav);
        await page.waitForFunction(() => window.__voice.sources === 1);
      }
      assert.equal(await page.evaluate(() => window.__voice.captures),1);
      assert.deepEqual(cuts,[]);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log(testMissingWithContinuation
        ? "PASS missing AudioReady: valid continuing speech retains authority."
        : stock ? "BASELINE missing AudioReady: model still pending after the existing delivery deadline."
        : "PASS missing AudioReady: expired first ticket retires held model; clean next turn plays.");
      return;
    }
    if (testAcknowledgedAudioFailure) {
      const firstAck = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/speak") && r.status() === 200);
      await turn("İlk sesi dene.");
      await (await firstAck).finished();
      await wait(() => speeches.length === 1 && typeof held === "function", "first HTTP ACK in held stream");
      // Ensure the application consumed both the header and body, not merely
      // that the test framework observed the response at the transport edge.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      if (testDispatchedContinuation) {
        releaseContinuation();
        await wait(() => speeches.length === 2, "continuation dispatched under the first ACK");
      }
      const wav = amplitude => Buffer.from(makeCanonicalPcmWav(300, i => i % 2 ? amplitude : -amplitude)).toString("base64");
      const checkpoint = performance.now();
      await ready(speeches[0], testMalformedAudio ? "!" : wav(0));
      await page.getByText(testMalformedAudio ? /ses verisi okunamadı/ : /tamamen sessizdi/u).first().waitFor();
      if (testDispatchedContinuation || process.argv.includes("--expect-old-acknowledged-audio-failure")) {
        await delay(500);
        assert.equal(browserClosed,false,"already-dispatched continuation (or stock bug) leaves the stream open");
        assert.equal(await starts(),0,"the failed clip never starts");
        if (testDispatchedContinuation) {
          await ready(speeches[1],wav(750));
          await page.waitForFunction(() => window.__voice.sources === 1);
          await finishLastPlaying();
          assert.deepEqual(cuts,[]);
          console.log("PASS acknowledged first audio failure: dispatched continuation remains eligible.");
        } else {
          console.log("BASELINE acknowledged first audio failure: model still pending after the 500 ms checkpoint.");
        }
        held();
      } else {
        await wait(() => browserClosed,"confirmed failed first audio retires model without terminal");
        await page.getByText("İlk yanıt sesi oynatılamadı.",{ exact:true }).first().waitFor();
        console.log("Held synthetic model transport retired after rejected audio in "
          + Math.round(performance.now()-checkpoint) + " ms (not voice latency).");
        await ready(speeches[0], wav(700));
        assert.equal(await starts(),0,"stale replacement cannot revive consumed first ticket");
        await turn("Yeni turu dene.");
        await wait(() => speeches.length === 2,"next utterance reaches synthesis");
        assert.deepEqual(contexts,[[],[]],"unplayed first clip contributes no dialogue context");
        await ready(speeches[1],wav(750));
        await page.waitForFunction(() => window.__voice.sources === 1);
        assert.deepEqual(cuts,[]);
        console.log("PASS acknowledged first audio failure: held stream retired and fresh turn played.");
      }
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      return;
    }
    if (testFirstSynthesisFailure) {
      const firstFailed = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/speak")
        && r.status() === (invalidSynthesisAck ? 200 : 503));
      await turn("İlk sesi dene.");
      if (lateSynthesisError) {
        await wait(() => speeches.length === 1, "first synthesis holds HTTP response");
        await ready(speeches[0],"YQ==");
        await page.waitForFunction(() => window.__voice.sources === 1);
        releaseSynthesisError.resolve();
        await (await firstFailed).finished();
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(browserClosed,false,"already-started audio cannot revoke the model stream");
        assert.equal(await starts(),1);
        assert.equal(await stops(),0);
        assert.equal(await page.getByText("İlk yanıt sesi oynatılamadı.",{exact:true}).count(),0);
        held();
        assert.deepEqual(cuts,[]);
        assert.deepEqual(errors,[]);
        assert.deepEqual(external,[]);
        console.log("PASS first synthesis failure: late HTTP failure cannot revoke already-started output.");
        return;
      }
      await (await firstFailed).finished();
      const checkpoint = performance.now();
      if (process.argv.includes("--expect-old-first-synthesis-error")) {
        await delay(500);
        assert.equal(browserClosed, false, "regression baseline: model keeps waiting after first speech failure");
        assert.equal(await starts(), 0);
        console.log("BASELINE first synthesis failure: model still pending after the 500 ms checkpoint.");
        held();
        return;
      }
      await wait(() => browserClosed, "first synthesis failure retires the held model body without its terminal");
      await page.getByText("İlk yanıt sesi oynatılamadı.", { exact:true }).first().waitFor();
      console.log("Held synthetic model transport retired after HTTP failure in "
        + Math.round(performance.now()-checkpoint) + " ms (not voice latency).");
      await ready(speeches[0],"YQ=="); // A late event must not revive the rejected clip.
      assert.equal(await starts(),0);
      await turn("Yeni turu dene.");
      await wait(() => speeches.length === 2, "fresh utterance reaches synthesis after failure");
      assert.deepEqual(contexts, [[],[]], "failed clip supplies no history");
      await ready(speeches[1],"Yg==");
      await page.waitForFunction(() => window.__voice.sources === 1);
      assert.equal(await page.evaluate(() => window.__voice.lastSyntheticSource),98);
      assert.equal(await page.evaluate(() => window.__voice.captures),1);
      assert.deepEqual(cuts,[]);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log("PASS first synthesis failure: exact rejected clip retired; next spoken turn fresh.");
      return;
    }
    if (testExactLead) {
      // The exact same canonical 250 ms hard-zero prefix + 150 ms signal
      // reaches the production gateway with and without negotiated scope.
      await turn("İlk ses boşluğunu sına.");
      await wait(() => speeches.length === 1, "first voice passage registered");
      const waveform = makeCanonicalPcmWav(400, frame => testQuietPrefix && frame === 160 ? 1 : frame < 4_000 ? 0 : 1_000);
      const shouldTrim = negotiated && !testQuietPrefix;
      await ready(speeches[0], Buffer.from(waveform).toString("base64"));
      await page.waitForFunction(() => window.__voice.clockStarts.length === 1);
      const offsets = await page.evaluate(() => window.__voice.clockOffsets);
      assert.deepEqual(offsets, [shouldTrim ? .2 : 0]);
      const rendered = await page.evaluate(() => window.__voice.renderTimeline());
      assert.equal(rendered.firstPositive, shouldTrim ? 800 : 4000, "offline PCM onset, not a physical output clock");
      assert.equal(rendered.positiveCount, 2400, "preserve all original positive signal samples");
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      console.log(`PASS ${testQuietPrefix ? "one very quiet sample prevents trimming"
        : negotiated ? "negotiated exact prefix" : "legacy untouched"}: ${rendered.firstPositive * 1000 / rendered.sampleRate} ms OFFLINE waveform lead-in.`);
      return;
    }
    if (testPlaybackWake) {
      await turn("İlk yanıtı hazırla.");
      await wait(()=>speeches.length===1,"first response has a speech ticket, but playback has not started yet");
      assert.equal(await starts(),0);
      holdNextWake=true;
      const prePlaybackWake=send({complete:false,wake_detected:true,listening:true,transcript:""});
      await playbackWakeReceived.promise;
      await ready(speeches[0],"YQ==");
      await page.waitForFunction(()=>window.__voice.sources===1);
      const oldPlayback=await starts();
      releasePlaybackWake.resolve();
      await prePlaybackWake;
      await send({complete:true,wake_detected:false,listening:false,transcript:"Sohbeti aç"});
      await wait(()=>discardedEchoes===1,"overlap is discarded");
      assert.equal(cuts.length,0,"older PCM wake cannot stop a later playback identity");
      assert.equal(await stops(),0);
      assert.equal(await starts(),oldPlayback);
      assert.deepEqual(responseTurns,["İlk yanıtı hazırla."]);
      assert.equal(await page.getByRole("button",{name:"Sohbeti kapat",exact:true}).count(),0);
      await page.evaluate(()=>window.__voice.outputs.at(-1).onended());
      await delay(500);

      await turn("Araya girme denemesi.");
      await wait(()=>speeches.length===2,"second speech acknowledged");
      await ready(speeches[1],"Yg==");
      await page.waitForFunction(()=>window.__voice.sources===2);
      await send({complete:false,wake_detected:true,listening:true,transcript:""});
      await wait(()=>cuts.length===1,"wake from the same currently playing clip still supports araya girme");
      assert.equal(cuts[0].target_speech_request_id,speeches[1].speech_request_id);
      assert.equal(await stops(),1);
      releaseCut.resolve();
      await send({complete:true,wake_detected:false,listening:false,transcript:"Yanıtla çakışan sözler"});
      await wait(()=>discardedEchoes===2,"same-source overlap still does not become a command");
      await delay(500);
      await turn("Şimdi sıradaki sorum.");
      await wait(()=>speeches.length===3,"post-cut clean addressed turn works");
      assert.deepEqual(responseTurns,["İlk yanıtı hazırla.","Araya girme denemesi.","Şimdi sıradaki sorum."]);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log("PASS acoustic wake authority: older PCM cannot stop new playback, current wake can cut, overlap never enters chat.");
      return;
    }
    if (testClock) {
      const encoded = polarity => {
        const first = polarity > 0;
        const leadFrames = testTrimmedBoundary ? (first ? 4_000 : 1_600) : 0;
        return Buffer.from(makeCanonicalPcmWav(testTrimmedBoundary && first ? 400 : 300,
          frame => frame < leadFrames ? 0 : polarity * 1_000)).toString("base64");
      };
      await turn("İki bölümlü yanıt.");
      await wait(() => speeches.length === 2, "same live turn has two exact TTS acknowledgments");
      const firstReport = page.waitForResponse(response => response.url().endsWith("/api/speech/sessions/latency")
        && response.request().postDataJSON()?.stage === "browser_first_audio");
      await ready(speeches[0], encoded(1));
      await page.waitForFunction(() => window.__voice.clockStarts.length === 1);
      assert.equal((await firstReport).status(), 200);
      assert.equal(firstAudioReports.length, 1);
      assert.equal(firstAudioReports[0].session_id, session);
      assert.equal(firstAudioReports[0].confirmed, true);
      assert.ok(Number.isFinite(firstAudioReports[0].milliseconds) && firstAudioReports[0].milliseconds >= 0);
      assert.deepEqual(Object.keys(firstAudioReports[0]).sort(), ["confirmed", "milliseconds", "session_id", "stage"]);
      await ready(speeches[1], encoded(-1));
      await page.waitForFunction(() => window.__voice.outputDecodes === 2);
      if (actualClockHandoff) {
        await page.waitForFunction(() => window.__voice.clockStarts.length === 2);
      } else {
        assert.equal(await starts(), 1, "legacy waits for renderer onended even with decoded next buffer");
      }
      if (testGraphOnset) {
        assert.equal(await page.evaluate(() => window.__voice.graphModules), 1);
        assert.equal(await page.evaluate(() => window.__voice.graphTaps), 1, "only the first correlated clip has a probe");
        const rendered = await page.evaluate(() => window.__voice.renderTimeline());
        await page.waitForFunction(() => window.__voice.graphMarkers === 1);
        const timing = page.getByText("Son sesli sohbet yanıtının süreleri", {exact:true});
        await timing.click();
        const graph = page.getByText("Planlanan başlangıçtan tarayıcı ses grafiğindeki belirgin sinyale", {exact:true});
        assert.equal(await graph.count(), 0, "native marker alone cannot expose an unfinished first clip");
        await page.evaluate(() => window.__voice.outputs[0].onended());
        await graph.waitFor();
        const firstAt = await page.evaluate(() => window.__voice.clockStarts[0]);
        const renderedFromPlanMs = rendered.firstPositive * 1000 / rendered.sampleRate - firstAt * 1000;
        assert.equal(renderedFromPlanMs, 50);
        assert.equal(await graph.evaluate(node => node.nextElementSibling.textContent), "50 ms");
        assert.equal(await page.getByRole("button", {name:"Yerel ses ölçümünü indir", exact:true}).count(), 0);
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
        console.log("PASS exact Turkish first reply: loaded native Worklet matched 50 ms OFFLINE graph onset, no full receipt or physical audio.");
        return;
      }
      const firstAt = await page.evaluate(() => window.__voice.clockStarts[0]);
      const firstEnd = firstAt + (testTrimmedBoundary ? .2 : .3);
      const stage = page.locator("details").filter({hasText:"Son ses parçasının tarayıcıdaki hazırlık süreleri"});
      if (mode === "clock-handoff") {
        assert.equal(await stage.getByText("Planlanan ses başlangıcına kalan süre (ses saati)", {exact:true}).count(), 1);
        assert.equal(await stage.getByText("16 ms", {exact:true}).count() >= 1, true,
          "first scheduling anchor is reported, not counted as physical sound");
      }
      if (mode === "clock-cut" || mode === "clock-late-cut" || mode === "clock-trim-cut") {
        const late = mode === "clock-late-cut";
        await page.evaluate(time => window.__voice.setOutputClock(time), late ? firstEnd + .06 : firstAt + .1);
        if (late) await targetEvent(speeches[0]);
        else await cutButton.click();
        await page.waitForFunction(() => window.__voice.stoppedSources === 2);
        await delay(80);
        assert.equal(await starts(), 2, "a possibly emitted prefix must not replay");
        const rendered = await page.evaluate(() => window.__voice.renderTimeline());
        if (late) assert.ok(rendered.firstNegative >= 0, "offline clip may already have started at this cut");
        else assert.equal(rendered.firstNegative, -1, "muting/cutting cancels the later future source");
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
        console.log(late ? "PASS late predecessor cut: the possibly started successor is not replayed."
          : "PASS acoustic cut synchronously revokes both current and future offline sources before their second clip.");
        return;
      }

      // Mimic a renderer busy for 175 ms after the old output graph ended.
      // Move only the test clock; the native offline renderer independently
      // verifies the geometry of the produced waveform on its sample clock.
      await page.evaluate(time => {
        window.__voice.setOutputClock(time);
        window.__voice.outputs[0].onended();
      }, firstEnd + .175);
      await page.waitForFunction(() => window.__voice.clockStarts.length === 2);
      const rendered = await page.evaluate(() => window.__voice.renderTimeline());
      assert.ok(rendered.lastPositive >= 0 && rendered.firstNegative > rendered.lastPositive);
      const gapMs = 1_000 * (rendered.firstNegative - rendered.lastPositive - 1) / rendered.sampleRate;
      if (actualClockHandoff) {
        if (testTrimmedBoundary) {
          assert.deepEqual(await page.evaluate(() => window.__voice.clockOffsets), [.2, 0],
            "never skip a later sentence's original lead-in");
          assert.ok(Math.abs(gapMs - 100) <= 1, `expected exactly the original second clip pause, got ${gapMs} ms`);
        } else {
          assert.ok(gapMs <= 1, `expected no offline inter-clip gap, got ${gapMs} ms`);
        }
        assert.equal(await starts(), 2, "adopting the scheduled successor never starts a duplicate");
        const later = stage.getByText("Arayüzün planlanan başlangıca göre devralması", {exact:true});
        await later.waitFor({state:"attached"});
        assert.equal(await stage.getByText("175 ms sonra", {exact:true}).count(), 1,
          "the renderer was late without creating an audio gap");
        assert.equal(await stage.getByText("Hazır sesi tarayıcıya verme", {exact:true}).count(), 0);
      } else {
        assert.ok(gapMs >= 174 && gapMs <= 176, `expected injected renderer gap, got ${gapMs} ms`);
        assert.equal(await stage.getByText("Planlanan ses başlangıcına kalan süre (ses saati)", {exact:true}).count(), 0);
      }
      await page.evaluate(() => window.__voice.outputs[1].onended());
      // Let the renderer finish the preplanned successor and settle queued requests.
      await page.waitForLoadState("networkidle");
      assert.equal(firstAudioReports.length, negotiated ? 1 : 2,
        "an exact acoustic reply's later scheduled clip must not count as another first browser audio sample");
      assert.equal(await page.evaluate(() => window.__voice.captures), 1);
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      console.log(`PASS ${actualClockHandoff ? "sample-clock consecutive reply" : "legacy callback"}: ${gapMs.toFixed(2)} ms actual OFFLINE waveform break; 175 ms renderer callback held. No device or audible claim.`);
      return;
    }
    if (testHandoff) {
      const encoded = Buffer.from(makeCanonicalPcmWav(400, frame => frame % 2 ? 300 : -300)).toString("base64");
      const finish = () => page.evaluate(() => window.__voice.outputs.at(-1).onended());
      await turn("İki bölümlü yanıt.");
      await wait(() => speeches.length === 1, "first synthesis accepted while ACK is held");
      const firstRequest = speeches[0];
      // A matched schedule, not merely the arrival of any event, advances.
      await emit("SpeechAudioReady", {
        session_id:session, speech_request_id:"different-request", audio_base64:encoded, mime_type:"audio/wav",
      });
      await delay(80);
      assert.equal(speeches.length, 1);
      const lateAck = page.waitForResponse(r => r.url().endsWith("/api/speech/sessions/speak")
        && r.request().postDataJSON()?.speech_request_id === firstRequest.speech_request_id);
      await ready(firstRequest, encoded);
      if (testRejectQueued) {
        await page.waitForFunction(() => window.__voice.outputResumes === 1);
        assert.equal(await starts(), 0);
        firstAckRelease.resolve(true);
        assert.equal((await lateAck).status(), 200);
        await page.getByText("Yerel sunucu ses isteği kimliğini doğrulamadı. Güvenli oynatma için aynı sürümdeki AURA Çekirdeğini kullan.", { exact:true }).waitFor();
        await page.evaluate(() => window.__voice.releaseOutputResume());
        // A truly queued decode would otherwise continue after resume.
        await delay(120);
        assert.deepEqual(await page.evaluate(() => [window.__voice.sources, window.__voice.outputDecodes]), [0, 0]);
        assert.equal(speeches.length, 1, "invalid pre-schedule ACK cannot progress the response");
        assert.deepEqual(firstAudioReports, [], "a first ticket revoked before the graph is not a timing sample");
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
        console.log("PASS acoustic handoff rejects a mismatched ACK before queued WAV decode or schedule.");
        return;
      }
      await page.waitForFunction(() => window.__voice.sources === 1);
      if (!negotiated) {
        await delay(180);
        assert.equal(speeches.length, 1, "legacy cannot advance without HTTP ACK");
        firstAckRelease.resolve(false);
        assert.equal((await lateAck).status(), 200);
        await wait(() => speeches.length === 2, "legacy proceeds after a valid ACK");
        console.log("PASS acoustic legacy handoff retains the matching HTTP confirmation.");
        return;
      }
      await wait(() => speeches.length === 2, "actual first scheduling advances synthesis without its ACK");
      assert.deepEqual(speeches.map(s => s.text), ["İlk bölüm hazır.", "İkinci bölüm de hazır."]);
      const profile = page.locator("details").filter({hasText:"Son sesli sohbet yanıtının süreleri"});
      assert.equal(await profile.getByText("Tanıma sonrası ilk seslendirme isteği", { exact:true }).count(), 1);
      await delay(80); // second ACK settles; first is still held by the test
      assert.equal(await profile.getByText("İlk seslendirme isteği ile yerel sunucu yanıtı arası", { exact:true }).count(), 0);
      await ready(speeches[1], encoded);
      assert.equal(await starts(), 1, "second buffer never overlaps the first");
      await finish();
      await page.waitForFunction(() => window.__voice.sources === 2);
      await finish();
      await delay(530);

      await turn("Geç onaydan sonraki tur.");
      await wait(() => speeches.length === 3, "new turn may start despite old notice");
      assert.deepEqual(contexts.at(-1), [], "unacknowledged ended clip cannot qualify context");
      await ready(speeches[2], encoded);
      await page.waitForFunction(() => window.__voice.sources === 3);
      firstAckRelease.resolve(true); // old malformed ACK is exact stale scope only
      assert.equal((await lateAck).status(), 200);
      await targetEvent(firstRequest);
      assert.equal(await stops(), 0, "late ACK/old STOP never disturb current audio");
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      console.log("PASS acoustic scheduling handoff: next sentence bypasses delayed ACK; actual offline WAV decode, ordered playback, late wrong ACK and scope-safe context.");
      return;
    }
    if (testSignal) {
      const encoded = (ms, signal) => Buffer.from(makeCanonicalPcmWav(ms, signal)).toString("base64");
      const sourceStats = () => page.evaluate(() => [window.__voice.sources, window.__voice.outputDecodes]);
      await turn("Sessiz yanıtı sına.");
      await wait(() => speeches.length === 1, "silence dispatch");
      await ready(speeches[0], encoded(400, () => 0));
      await page.getByText("Gelen ses parçası tamamen sessizdi ve oynatılmadı.", { exact:true }).waitFor();
      assert.deepEqual(await sourceStats(), [0, 0]);
      assert.equal(await page.getByText("Ses dosyasında ilk belirgin sinyal (yaklaşık)", { exact:true }).count(), 0);

      await delay(500);
      await turn("Gecikmeli sinyali sına.");
      await wait(() => speeches.length === 2, "subsequent signal dispatch");
      assert.deepEqual(contexts.at(-1), [], "silent acknowledgement does not qualify as heard history");
      await ready(speeches[1], encoded(650, frame => frame < 4_000 ? 0 : (frame % 2 ? 300 : -300)));
      await page.waitForFunction(() => window.__voice.sources === 1);
      const diagnostics = page.locator("details").filter({hasText:"Son ses parçasının tarayıcıdaki hazırlık süreleri"});
      await diagnostics.locator("summary").click();
      await diagnostics.getByText("Ses dosyasında ilk belirgin sinyal (yaklaşık)", { exact:true }).waitFor();
      assert.equal(await diagnostics.getByText("250 ms", { exact:true }).count(), 1);
      assert.deepEqual(await sourceStats(), [1, 1]);
      await targetEvent(speeches[1]);
      await page.waitForFunction(() => window.__voice.stoppedSources === 1);

      await delay(500);
      await turn("Çok sessiz ama sıfır olmayan sesi sına.");
      await wait(() => speeches.length === 3, "quiet audio dispatch");
      assert.deepEqual(contexts.at(-1), [], "cut sample does not qualify as heard history");
      await ready(speeches[2], encoded(400, () => 1));
      await page.waitForFunction(() => window.__voice.sources === 2);
      if (!await diagnostics.evaluate(details => details.open)) await diagnostics.locator("summary").click();
      await diagnostics.getByText("Belirlenemedi", { exact:true }).waitFor();
      assert.deepEqual(await sourceStats(), [2, 2]);
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      console.log("PASS isolated acoustic browser: exact silence not decoded/scheduled, 250 ms lead-in measured separately, very quiet valid WAV decoded, interrupted turns excluded. Real Chromium offline decoding; no output/input.");
      return;
    }
    if (testWarmOutput) {
      assert.equal(newSessionObservedWarm,true,"output preparation starts from confirmed gesture before Core admission");
      assert.equal(await page.evaluate(() => window.__voice.captures),1,"capture does not await suspended output");
      await turn("İlk yanıt için hazır mısın?");
      await wait(() => speeches.length===1,"first speech acknowledged");
      await ready(speeches[0],"YQ==");
      const counts=() => page.evaluate(() => [
        window.__voice.outputContexts,window.__voice.outputResumes,window.__voice.outputDecodes,
        window.__voice.sources,window.__voice.outputCloses,
      ]);
      await delay(120);
      assert.deepEqual(await counts(),[1,1,0,0,0],"the actual first reply joins exactly one suspended output");
      await page.evaluate(() => window.__voice.releaseOutputResume());
      await page.waitForFunction(() => window.__voice.sources===1);
      assert.deepEqual(await counts(),[1,1,1,1,0]);
      await page.evaluate(() => window.__voice.outputs.at(-1).onended());
      await delay(500); // End of acoustic echo exclusion before a new wake.
      await turn("İkinci yanıtı da söyle.");
      await wait(() => speeches.length===2,"second speech acknowledged");
      await ready(speeches[1],"Yg==");
      await page.waitForFunction(() => window.__voice.sources===2);
      assert.deepEqual(await counts(),[1,1,2,2,0]);
      const stopMic = page.getByRole("button",{name:"Mikrofonu kapat",exact:true});
      await stopMic.last().click();
      await page.waitForFunction(() => window.__voice.outputCloses===1);
      assert.deepEqual(await counts(),[1,1,2,2,1]);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log("PASS acoustic output prewarm: one gesture resume, no capture stall, first and second audio use it, stop closes.");
      return;
    }
    if (testCommitted) {
      await turn("Kısa yanıt verir misin?");
      await wait(() => typeof held === "function", "actual HTTP fixture is holding the terminal");
      await delay(120);
      assert.equal(speeches.length, 0, "short answer must not start before commitment");
      held();
      await wait(() => speeches.length === 1, "short speech must dispatch although HTTP EOF was never sent");
      await wait(() => browserClosed, "Chromium must close the committed HTTP body");
      assert.deepEqual(speeches.map(s => s.text), ["Evet."]);
      assert.equal(handshakeCount, 1);
      await ready(speeches[0], "YQ==");
      await page.waitForFunction(() => window.__voice.sources === 1);
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      console.log("PASS committed native terminal: short reply scheduled while real loopback transport EOF is held.");
      return;
    }
    if (testBrief) {
      await turn(testAcknowledgment ? "Kısa bir örnek verir misin?" : "Bu her koşulda çalışır mı?");
      await wait(() => typeof held === "function", "real loopback stream is holding its explanation");
      if (testAcknowledgment) {
        await delay(120);
        assert.equal(speeches.length, 0, "an amendable first token is not a confirmed utterance");
        releaseBoundary();
      }
      await wait(() => speeches.length === 1, "short answer must dispatch before explanation or terminal");
      assert.deepEqual(speeches.map(s => s.text), [firstUtterance]);
      assert.equal(browserClosed, false);
      const signal = amount => Buffer.from(makeCanonicalPcmWav(300, frame => frame % 2 ? amount : -amount)).toString("base64");
      await ready(speeches[0], testAcknowledgment ? signal(500) : "YQ==");
      await page.waitForFunction(() => window.__voice.sources === 1);
      if (testAcknowledgment) assert.equal(await page.evaluate(() => window.__voice.outputDecodes), 1);
      held();
      await wait(() => speeches.length === 2, "explanation dispatch after completion");
      assert.deepEqual(speeches.map(s => s.text), [firstUtterance, explanation]);
      await ready(speeches[1], testAcknowledgment ? signal(750) : "Yg==");
      await finishLastPlaying();
      await page.waitForFunction(() => window.__voice.sources === 2);
      await finishLastPlaying();
      await wait(() => browserClosed, "Chromium closes the committed stream");
      assert.equal(handshakeCount, 1);
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      console.log(testAcknowledgment
        ? "PASS brief Turkish acknowledgment: first acoustic output scheduled before explanation; explanation once and ordered."
        : "PASS brief native answer: first yes/no scheduled before explanation; explanation once and ordered.");
      return;
    }
    if (testFallbackTarget) {
      releaseCut.resolve();
      const cutLabel = page.getByRole("button", { name:"Kes ve dinle", exact:true }).last();
      const stock = process.argv.includes("--expect-old-fallback-target");
      await turn("Kesilecek tur.");
      await wait(() => speeches.length === 2, "independent exact successor has already dispatched");
      await ready(speeches[0], "YQ==");
      await page.waitForFunction(() => window.__voice.sources === 1);
      await targetEvent(speeches[1], true); // another session cannot retire the successor
      if (fallBackFault === "wrong-ack") {
        releaseFallbackAck.resolve();
        await page.getByText(/ses isteği kimliğini doğrulamadı/u).first().waitFor();
      } else if (fallBackFault === "malformed-ready") {
        await ready(speeches[1], "!");
        await page.getByText(/ses verisi okunamadı/u).first().waitFor();
      } else {
        await targetEvent(speeches[1]); // current session actually retires it
      }
      assert.equal(await stops(), 0, "targeting only the successor leaves the predecessor playing");
      await ready(speeches[1], "Yg==");
      assert.equal(await starts(), 1, "late ready cannot revive the remotely retired successor");
      await cutLabel.click();
      await page.waitForFunction(() => window.__voice.stoppedSources === 1);
      if (stock) {
        await delay(250);
        if (fallBackFault === "malformed-ready" && cuts.length) {
          assert.equal(cuts[0].target_speech_request_id, speeches[1].speech_request_id);
        } else {
          assert.equal(cuts.length, 0, "stock loses correlation to the still-playing predecessor");
        }
        console.log(`BASELINE exact fallback: retired latest ticket hides an older live target (${fallBackFault}).`);
      } else {
        await wait(() => cuts.length === 1, "manual cut still targets the surviving exact playing ticket");
        assert.equal(cuts[0].target_speech_request_id, speeches[0].speech_request_id);
        console.log(`PASS exact fallback: retiring the newest clip preserves the actual preceding target (${fallBackFault}).`);
      }
      const cutsAfterManual = cuts.length;
      await delay(510);
      await turn("Yeni komut bağımsız.");
      await wait(() => speeches.length === 3, "new addressed turn after explicit cut");
      assert.deepEqual(contexts, [[],[]], "cut pieces cannot enter same-session model history");
      await ready(speeches[2], "Yw==");
      await page.waitForFunction(() => window.__voice.sources === 2);
      await finishLastPlaying();
      await delay(510);
      await turn("Yanıt başlamadan kes.");
      await wait(() => responseTurns.length === 3, "fresh waiting turn after a naturally ended survivor");
      assert.deepEqual(contexts[2], [
        { role:"user", content:"Yeni komut bağımsız." },
        { role:"assistant", content:"Peki." },
      ]);
      await cutLabel.click();
      await page.waitForFunction(() => window.__voice.aborts.includes("Yanıt başlamadan kes."));
      releaseWaitingReply.resolve();
      await delay(150);
      assert.equal(cuts.length, cutsAfterManual, "naturally completed audio never becomes a fallback target");
      assert.equal(await page.evaluate(() => window.__voice.captures), 1);
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      return;
    }
    if (testContext) {
      releaseCut.resolve();
      const cutLabel = page.getByRole("button", { name:"Kes ve dinle", exact:true }).last();
      const stableHistory = [
        { role:"user", content:"Kalacak tamamlanmış tur." },
        { role:"assistant", content:"Peki." },
      ];
      await turn("Kalacak tamamlanmış tur.");
      await wait(() => speeches.length === 1, "initial completed reply");
      await ready(speeches[0], "YQ==");
      await page.waitForFunction(() => window.__voice.sources === 1);
      await finishLastPlaying();
      await page.locator(".astral-actions").getByRole("button", { name:"Kes ve dinle", exact:true }).waitFor({ state:"hidden" });
      await delay(540);

      await turn("Yanıt başlamadan kes.");
      await wait(() => responseTurns.length === 2, "model still waiting before any synthesis");
      assert.deepEqual(contexts[1], stableHistory);
      await cutLabel.click();
      await page.waitForFunction(() => window.__voice.aborts.includes("Yanıt başlamadan kes."));
      releaseWaitingReply.resolve();
      await delay(540);
      assert.equal(speeches.length, 1, "late text cannot revive the canceled first-token wait");
      const cutsBeforeAudio = cuts.length;
      const stock = process.argv.includes("--expect-old-completed-cut");
      if (stock) {
        assert.equal(cutsBeforeAudio,1,"stock sends one spurious remote interrupt");
        assert.equal(cuts[0].target_speech_request_id,speeches[0].speech_request_id,
          "stock targets the preceding naturally completed and acknowledged clip");
        console.log("BASELINE completed cut ticket: a new pre-synthesis cancel targets the already-heard prior clip.");
      } else {
        assert.equal(cutsBeforeAudio,0,"cancel before the next synthesis must not send a server cut for old audio");
      }

      await turn("Kesilecek tur.");
      await wait(() => speeches.length === 3, "both sentences dispatched, only one starts");
      assert.deepEqual(contexts[2], stableHistory);
      assert.match(speeches[2].text, /çivit kaynak/);
      await ready(speeches[1], "Yg==");
      await page.waitForFunction(() => window.__voice.sources === 2);
      await cutLabel.click();
      await wait(() => cuts.length === cutsBeforeAudio + 1, "manual cut correlates only active reply");
      assert.equal(cuts.at(-1).target_speech_request_id,speeches[2].speech_request_id,
        "an actual cut retains the current reply's newest outstanding ticket");
      await ready(speeches[2], "Yw==");
      assert.equal(await starts(), 2);
      await delay(540);

      await turn("Uzak kesme turu.");
      await wait(() => speeches.length === 4, "replacement starts with verified history only");
      assert.deepEqual(contexts[3], stableHistory);
      assert.equal(await page.getByText("Okunmayan ikinci ayrıntı", { exact:false }).count(), 0);
      await ready(speeches[3], "ZA==");
      await page.waitForFunction(() => window.__voice.sources === 3);
      await targetEvent(speeches[2]); // late old ticket cannot retire the new reply
      assert.equal(await stops(), 1);
      await targetEvent(speeches[3]); // cut after scheduling and the model's completion
      await page.waitForFunction(() => window.__voice.stoppedSources === 2);
      await delay(540);

      await turn("Son bağımsız tur.");
      await wait(() => speeches.length === 6, "fresh reply after exact remote cut");
      assert.deepEqual(contexts[4], stableHistory);
      await ready(speeches[4], "ZQ==");
      await page.waitForFunction(() => window.__voice.sources === 4);
      await finishLastPlaying();
      assert.equal(await starts(),4);
      await cutLabel.click();
      await wait(() => cuts.length === cutsBeforeAudio + 2, "natural end must preserve a newer outstanding target");
      assert.equal(cuts.at(-1).target_speech_request_id,speeches[5].speech_request_id);
      await ready(speeches[5], "Zg==");
      assert.equal(await starts(),4,"explicitly cut successor cannot revive");
      assert.equal(await page.evaluate(() => window.__voice.captures), 1);
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      if (!stock) console.log("PASS completed cut ticket: next pre-synthesis cancel is browser-only; real active cut still targets current speech.");
      console.log("PASS acoustic context: local and exact remote cuts exclude unsaid material; earlier completed turn remains.");
      return;
    }
    if (testVoiceLimit) {
      const notice = text => page.getByRole("status").filter({hasText:text});
      await turn("Tamamlanan önceki tur.");
      await wait(() => speeches.length === 1, "completed first voice turn");
      await ready(speeches[0],"YQ==");
      await page.waitForFunction(() => window.__voice.sources === 1);
      await finishLastPlaying();
      await page.locator(".astral-actions").getByRole("button", { name:"Kes ve dinle", exact:true }).waitFor({ state:"hidden" });
      releaseCut.resolve();
      await delay(540);

      await turn("Sınır denemesi.");
      await wait(() => speeches.length === 2, "only complete prefix reaches synthesis");
      assert.deepEqual(speeches.map(s => s.text),["Peki.","İlk cümle tamam."]);
      await ready(speeches[1],"Yg==");
      await page.waitForFunction(() => window.__voice.sources === 2);
      await notice("Yanıt kısa kesildi.").waitFor();
      assert.equal(cuts.length,0,"token limit itself must not cancel the retained audio");
      assert.equal(await stops(),0);
      assert.equal(await page.getByText("Yarım kalan söz",{exact:true}).count(),0);
      assert.equal(await page.getByRole("alert").filter({hasText:"Yerel modelden yanıt alınamadı."}).count(),0);
      await cutButton.click();
      await wait(() => cuts.length === 1, "end preceding audio");
      await delay(540);

      await turn("Yarım cümle denemesi.");
      await notice("seslendirilecek tamamlanmış bir cümle yok").waitFor();
      assert.equal(speeches.length,2);
      assert.deepEqual(contexts[2],[{role:"user", content:"Tamamlanan önceki tur."},
        {role:"assistant", content:"Peki."}]);
      await turn("Devam eden yeni tur.");
      await wait(() => speeches.length === 3, "new acoustic turn starts independently");
      assert.equal(contexts[3].some(part => /Sınır denemesi|İlk cümle|Yarım/.test(part.content)),false);
      await ready(speeches[2],"Yw==");
      await page.waitForFunction(() => window.__voice.sources === 3);
      assert.equal(await page.evaluate(() => window.__voice.captures),1);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log("PASS provider length terminal: completed speech survives, fragments stay out of speech and future context.");
      return;
    }
    if (testAudioDelivery) {
      const deliveryError = page.getByRole("alert").filter({hasText:/Yanıt sesi(?:nin bir bölümü)? oynatılamadı/});
      const partialError = deliveryError.filter({hasText:"bir bölümü"});
      const missingError = deliveryError.filter({hasText:"Yanıt sesi oynatılamadı."});
      const crest = page.locator(".astral-core[data-presence]");
      await turn("İki bölümlü yanıt.");
      // Both requests must reach the provider without any browser audio. The
      // receipt barrier must never serialise inference/decoding/playback.
      await wait(() => speeches.length === 2, "both Core ACKs before any AudioReady");
      await delay(120);
      assert.notEqual(await crest.getAttribute("data-presence"),"wake");
      assert.equal(await starts(),0);
      assert.equal(await deliveryError.count(),0);
      await ready(speeches[0],"!!!!");
      await ready(speeches[1],"Yg==");
      await page.waitForFunction(() => window.__voice.sources === 1);
      await partialError.waitFor({state:"visible"});
      assert.equal(await page.evaluate(() => window.__voice.lastSyntheticSource),98);
      await cutButton.click();
      releaseCut.resolve();
      await delay(540);

      await turn("Gerçek teslim yok.");
      await wait(() => speeches.length === 3, "new Core ACK when the event is omitted");
      await deliveryError.waitFor({state:"hidden"});
      // The real worklet sends continuously. Keep the synthetic capture alive
      // during the deliberately omitted SSE without inventing new wake/finals.
      for (let i=0;i<8;i++) {
        await delay(500);
        await send({ complete:false, wake_detected:false, listening:false, transcript:"" });
      }
      await missingError.waitFor({state:"visible",timeout:6000});
      await ready(speeches[2],"Yw=="); // bounded missing event cannot revive audio later
      await delay(120);
      assert.equal(await starts(),1);

      await turn("Sağlıklı yeni yanıt.");
      await wait(() => speeches.length === 4, "fresh Core request after failure");
      await ready(speeches[3],"ZA==");
      await page.waitForFunction(() => window.__voice.sources === 2);
      await deliveryError.waitFor({state:"hidden"});
      assert.equal(await page.evaluate(() => window.__voice.captures),1);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log("PASS browser delivery: provider ACK never substitutes for scheduled audio; malformed/missing shown, no stale replay or blocking.");
      return;
    }
    if (negotiated) {
      // Before a TTS request exists this still cuts local/inference, but must
      // not invent an unscoped HTTP request that could arrive behind speech.
      await cutButton.click();
      await delay(520);
      assert.deepEqual(cuts, []);
    }

    await turn("İlk yerel deneme.");
    await wait(() => speeches.length === 1, "first TTS dispatch");
    await ready(speeches[0], "YQ==");
    await page.waitForFunction(() => window.__voice.sources === 1);
    await cutButton.click();
    await wait(() => cuts.length === 1, "first cut POST");
    await page.waitForFunction(() => window.__voice.stoppedSources === 1);
    assert.ok(cuts[0].interrupt_request_id);
    assert.equal(cuts[0].target_speech_request_id, negotiated ? speeches[0].speech_request_id : undefined);

    await delay(540); // preserve the production echo guard; never fake a device clock
    await turn("İkinci yerel deneme.");
    await wait(() => speeches.length === 2, "fresh TTS dispatch while old cut is held");
    await ready(speeches[1], "Yg==");
    await page.waitForFunction(() => window.__voice.sources === 2);
    // Before releasing the first HTTP handler, its late echo and an unrelated
    // old targeted stop are delivered as separate events.
    await emit("SpeechAudioStop", { session_id:session, interrupt_request_id:cuts[0].interrupt_request_id,
      ...(negotiated ? { target_speech_request_id:speeches[0].speech_request_id } : {}) });
    await targetEvent(speeches[0]);
    await targetEvent(speeches[1], true);
    assert.equal(await stops(), 1);
    assert.equal(await page.evaluate(() => window.__voice.lastSyntheticSource), 98);
    if (testObsoleteCutWarning) {
      const wasRejected=page.waitForResponse(r=>r.url().endsWith("/api/speech/sessions/interrupt") && r.status()===503);
      releaseCut.resolve();
      const response=await wasRejected;
      await response.finished();
      // Flush the fetch body and two paint opportunities without changing any
      // microphone or playback state.
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const warning=page.getByText("Ses bu cihazda durdu; yerel sunucu kesme isteğine yanıt vermedi.",{exact:true});
      assert.equal(await warning.count(),0,"obsolete scoped failure must not overwrite the next addressed turn");
      assert.equal(await stops(),1);
      assert.equal(await starts(),2);
      assert.equal(await page.evaluate(()=>window.__voice.lastSyntheticSource),98);
      const currentFailure=page.waitForResponse(r=>r.url().endsWith("/api/speech/sessions/interrupt") && r.status()===503);
      await cutButton.click();
      await currentFailure;
      await warning.waitFor();
      await page.waitForFunction(()=>window.__voice.stoppedSources===2);
      assert.equal(cuts.length,2);
      assert.equal(cuts[1].target_speech_request_id,speeches[1].speech_request_id);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      assert.equal(await page.evaluate(()=>window.__voice.captures),1);
      console.log("PASS acoustic warning: a held scoped failure did not overwrite the fresh reply; current failure still surfaced.");
      return;
    }
    releaseCut.resolve();

    if (negotiated) {
      await targetEvent(speeches[1]);
      await page.waitForFunction(() => window.__voice.stoppedSources === 2);
      await delay(540);
      await turn("Üçüncü yerel deneme.");
      await wait(() => speeches.length === 3, "new TTS dispatch");
      // The exact cut can arrive before its AudioReady. It revokes that
      // ticket without granting a cancellation for any later segment.
      await targetEvent(speeches[2]);
      await ready(speeches[2], "Yw==");
      await delay(120);
      assert.equal(await starts(), 2);
      await turn("Dördüncü yerel deneme.");
      await wait(() => speeches.length === 4, "fresh TTS after early cut");
      await ready(speeches[3], "ZA==");
      await page.waitForFunction(() => window.__voice.sources === 3);
      assert.equal(await page.evaluate(() => window.__voice.lastSyntheticSource), 100);
    } else {
      await emit("SpeechAudioStop", { session_id:session });
      await page.waitForFunction(() => window.__voice.stoppedSources === 2);
    }
    assert.equal(await page.evaluate(() => window.__voice.captures), 1);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    assert.equal(responseTurns.length, negotiated ? 4 : 2);
    console.log(negotiated
      ? "PASS targeted acoustic interrupt: local cutoff, late old HTTP/echo safe, own scope revoked, fresh voice survives."
      : "PASS legacy acoustic ACK: old unscoped cut and independent stop remain supported.");
  } finally {
    releaseCut.resolve();
    releaseWaitingReply.resolve();
    releasePlaybackWake.resolve();
    firstAckRelease.resolve(true);
    await context?.close();
    await browser.close();
    if (proxy) {
      proxy.closeAllConnections();
      await new Promise(resolve => proxy.close(resolve));
    }
  }
}

if (process.argv.includes("--first-synthesis-failure-only") ||
    process.argv.includes("--expect-old-first-synthesis-error")) {
  for (const mode of ["first-synthesis-http-error", "first-synthesis-bad-ack", "first-synthesis-after-start"]) {
    if (mode === "first-synthesis-after-start" && process.argv.includes("--expect-old-first-synthesis-error")) continue;
    await verify(true, mode);
  }
} else if (process.argv.includes("--output-loss-only") || process.argv.includes("--expect-old-output-loss")) {
  await verify(true, "output-loss-first");
  await verify(true, "output-loss-continuation");
} else if (process.argv.includes("--obsolete-cut-warning-only")) {
  await verify(true, "obsolete-cut-warning");
} else if (process.argv.includes("--first-audio-samples-only")) {
  await verify(true, "clock-handoff");
  await verify(false, "clock-legacy");
} else if (process.argv.includes("--graph-onset-only")) {
  await verify(true, "clock-graph-onset");
} else if (process.argv.includes("--clock-handoff-only")) {
  for (const mode of ["clock-legacy", "clock-handoff", "clock-cut", "clock-late-cut"]) await verify(true, mode);
} else if (process.argv.includes("--ack-handoff-only")) {
  await verify(true, "ack-handoff");
  await verify(false, "ack-handoff");
  await verify(true, "ack-before-schedule");
} else if (process.argv.includes("--lead-in-only")) {
  await verify(false, "lead-in");
  await verify(true, "lead-in");
  await verify(true, "lead-in-quiet");
  await verify(true, "clock-trimmed-boundary");
  await verify(true, "clock-trim-cut");
} else if (process.argv.includes("--pcm-signal-only")) {
  await verify(true, "pcm-signal");
} else if (process.argv.includes("--fallback-target-only") || process.argv.includes("--expect-old-fallback-target")) {
  for (const fault of ["remote-stop", "wrong-ack", "malformed-ready"]) await verify(true, `fallback-target-${fault}`);
} else if (process.argv.includes("--completed-cut-only") || process.argv.includes("--expect-old-completed-cut")) {
  await verify(true, "context");
} else if (process.argv.includes("--context-only")) {
  await verify(true, "context");
  await verify(true, "playback-wake");
} else if (process.argv.includes("--wake-only")) {
  await verify(true, "playback-wake");
} else if (process.argv.includes("--warm-only")) {
  await verify(true, "warm");
} else if (process.argv.includes("--manual-quiet-cut-only") || process.argv.includes("--expect-old-manual-quiet-cut")) {
  await verify(true, "manual-quiet-cut-pending");
  await verify(true, "manual-quiet-cut-active");
} else if (process.argv.includes("--remote-ack-cut-only") || process.argv.includes("--expect-old-remote-ack-cut")) {
  await verify(true, "remote-ack-cut-first");
  await verify(true, "remote-ack-cut-continuation");
} else if (process.argv.includes("--missing-ready-only") || process.argv.includes("--expect-old-missing-ready")) {
  await verify(true, "missing-ready-first");
  await verify(true, "missing-ready-continuation");
} else if (process.argv.includes("--acknowledged-audio-failure-only")) {
  for (const mode of ["acknowledged-audio-silent", "acknowledged-audio-malformed", "acknowledged-audio-continuation"]) await verify(true, mode);
} else if (process.argv.includes("--acknowledgment-only")) {
  await verify(true, "acknowledgment");
} else if (process.argv.includes("--brief-only")) {
  await verify(true, "brief");
} else if (process.argv.includes("--committed-only")) {
  await verify(true, "committed");
} else {
  await verify(true);
  await verify(false);
  await verify(true, "delivery");
  await verify(true, "limit");
  await verify(true, "committed");
  await verify(true, "brief");
  await verify(true, "acknowledgment");
  await verify(true, "warm");
  await verify(true, "context");
  await verify(true, "playback-wake");
  await verify(true, "pcm-signal");
  await verify(true, "ack-handoff");
  await verify(false, "ack-handoff");
  await verify(true, "ack-before-schedule");
}
