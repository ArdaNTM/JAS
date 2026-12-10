/** Production Chromium A/B, synthetic 100 ms PCM + fixed 170 ms local fixture response.
 * Run against a numeric-loopback production preview with AURA_TEST_BROWSER_URL,
 * AURA_TEST_PLAYWRIGHT (absolute index.mjs), and AURA_TEST_CHROMIUM (absolute executable).
 * No real audio, runtimes, credentials, or remote browser requests.
 */
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";
const base = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(base.protocol, "http:");
assert.equal(base.hostname, "127.0.0.1");
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const browser = await chromium.launch({executablePath: process.env.AURA_TEST_CHROMIUM, headless: true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});
async function run(mode) {
  const context = await browser.newContext({viewport:{width:1400,height:900},serviceWorkers:"block"});
  try {
  await installSyntheticAcousticCapture(context, { simulateLateBatch: mode === "late" });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  page.on("dialog", dialog => { assert.match(dialog.message(), /Kulaklıkla kullan/); void dialog.accept(); });
  const errors = [], sent = [], turns = [], sizes = [];
  let stop=0, forwarded=0, session, heard=false, oldFulfilled=false, heldSession;
  let catalogCheckAttempts=0, rejectedSession;
  const deletions = [];
  const singleCase = ["single-timeout","single-foreign"].includes(mode);
  const oldBatch = Promise.withResolvers();
  const releaseOld = Promise.withResolvers();
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async r => {
    const req=r.request(), url=new URL(req.url()), path=url.pathname;
    if (url.origin!==base.origin) return r.abort("blockedbyclient");
    if (path==="/health") return r.fulfill({json:{status:"healthy",gateway:"healthy",core:"healthy"}});
    if (!path.startsWith("/api/")) return r.continue();
    if (path==="/api/fixture-pcm-redirect-target") { forwarded++; return r.fulfill({status:401, json:{}}); }
    if (path==="/api/speech/health") return r.fulfill({json:{
      sherpa_onnx:{enabled:true,available:true,asr_language:"tr-TR",wake_phrase:"Hey AURA"},
      tts_readiness:{provider:"piper",registered:true,turkish_config_validated:true},
      local_acoustic_conversation_available:true,full_duplex_available:true
    }});
    if (path==="/api/speech/sessions") {
      const o=req.postDataJSON();
      assert.equal(o.confirmed,true);
      assert.equal(o.acoustic_chat,true);
      if (mode==="model-admission" && ++catalogCheckAttempts<=2) {
        rejectedSession=o.session_id;
        const known=catalogCheckAttempts===1;
        return r.fulfill({status:known?409:502, json:{detail:{
          code:"live_voice_model_unverified", message:"Yerel sağlayıcıdan gelen ham mesaj gösterilmez.",
        }}});
      }
      session=o.session_id;
      heard=false;
      return r.fulfill({json:{session_id:session,state:"listening",acoustic_chat:true,
        ...(mode==="legacy"?{}:{pcm_batch_max:3})}});
    }
    if (path.startsWith("/api/speech/sessions/") && req.method()==="DELETE") {
      stop++;
      deletions.push(decodeURIComponent(path.split("/").at(-1)));
      return r.fulfill({json:{session_id:decodeURIComponent(path.split("/").at(-1)),state:"idle"}});
    }
    if (["/api/speech/sessions/pcm","/api/speech/sessions/pcm-batch"].includes(path)) {
      const data=req.postDataJSON();
      const offeredSession = data.session_id;
      assert.equal(offeredSession,session);
      const batch=path.endsWith("batch"), rows=batch?data.frames:[data];
      for(const row of rows) {
        const pcm=Buffer.from(row.pcm_base64,"base64");
        const id=Math.round(pcm.readFloatLE()*100);
        assert.equal(row.pcm_base64,Buffer.from(new Float32Array(1600).fill(id/100).buffer).toString("base64"));
      }
      sizes.push(rows.length);
      assert.equal(data.confirmed,true,"continuous local acoustic capture renews the lease even for single frames");
      if (singleCase && offeredSession === heldSession && !batch && rows[0].end) {
        oldBatch.resolve();
        if (mode==="single-timeout") await releaseOld.promise;
        try {
          await r.fulfill({json:{session_id:mode==="single-foreign"?"different-session":offeredSession,
            complete:true, listening:false, wake_detected:false, transcript:"Sohbeti aç"}});
        } catch (error) {
          if (mode!=="single-timeout" || !deletions.includes(offeredSession)) throw error;
          // The production transport aborts its pending Chromium request.
        } finally { oldFulfilled=true; }
        return;
      }
      if (batch) {
        assert.equal(data.confirmed,true);
        assert.ok(rows.length>=2 && rows.length<=3 && !rows.slice(0,-1).some(x=>x.end));
        if (mode==="redirect") return r.fulfill({status:307,headers:{Location:"/api/fixture-pcm-redirect-target"}});
        if (mode==="late" && !oldFulfilled) {
          oldBatch.resolve();
          await releaseOld.promise;
          const frames = rows.map((row,i)=>({ complete:row.end, listening:true,
            wake_detected:i===0, transcript:row.end?"Eski ses.":"" }));
          await r.fulfill({json:{session_id:offeredSession,frames}});
          oldFulfilled=true;
          return;
        }
      }
      await sleep(170);
      const frames=rows.map(({pcm_base64,end})=>{
        const id=Math.round(Buffer.from(pcm_base64,"base64").readFloatLE()*100);
        sent.push(id);
        const wake=id===3;
        if(wake) heard=true;
        return {wake_detected:wake,listening:heard,complete:end,transcript:end && heard?"Hazır mısın?":""};
      });
      return r.fulfill({json:batch?{session_id:mode==="malformed"?"stale-session":offeredSession,frames}
        :{session_id:offeredSession,...frames[0]}}).catch(error=>{
        if (!stop && !page.isClosed()) throw error;
      });
    }
    if (path==="/api/assistant/respond/stream") {
      turns.push(req.postDataJSON());
      return r.fulfill({contentType:"application/x-ndjson",body:'{"delta":"Evet."}\n{"done":true}\n'});
    }
    if (path==="/api/speech/sessions/speak")
      return r.fulfill({json:{session_id:session,speech_request_id:req.postDataJSON().speech_request_id}});
    return r.fulfill({status:404,json:{}});
  });
  await page.goto(base.href,{waitUntil:"domcontentloaded"});
  async function begin(number) {
    const start = page.getByRole("button",{name:"Hey AURA ile Türkçe sohbet başlat",exact:true});
    if (!await start.isVisible()) {
      const open = page.getByRole("button",{name:"Sesli sohbet",exact:true});
      const readiness = page.getByRole("button",{name:"Yerel ses hazırlığını kontrol et",exact:true});
      if (!await readiness.isVisible()) {
        await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
        await open.click();
      }
      await readiness.click();
    }
    await start.click();
    if (number>0) await page.waitForFunction(count=>window.__voice.frames.length===count, number);
  }
  if(mode==="model-admission"){
    const noDevice=async ()=>{
      assert.deepEqual(await page.evaluate(()=>[window.__voice.tracks.length, window.__voice.frames.length]),[0,0]);
      assert.deepEqual(sizes,[]);
      assert.deepEqual(turns,[]);
    };
    await begin(0);
    await page.getByText("Ses oturumu başlatılamadı. Onaylı yerel sohbet modeli bulunamadı veya değişti. Mikrofon açılmadı.",
      {exact:true}).waitFor();
    await noDevice();
    const firstRefused=rejectedSession;
    await begin(0);
    await page.getByText("Ses oturumu başlatılamadı. Yerel ses hazırlığını ve mikrofon izinlerini kontrol et.",
      {exact:true}).waitFor();
    await noDevice();
    assert.equal(await page.getByText("Yerel sağlayıcıdan gelen ham mesaj gösterilmez.").count(),0);
    assert.notEqual(rejectedSession,firstRefused);

    // In the same production app the owner can explicitly retry after the
    // approved artifact is restored; neither rejected consent opened capture.
    await begin(1);
    assert.notEqual(session,rejectedSession);
    assert.notEqual(session,firstRefused);
    assert.deepEqual(await page.evaluate(()=>[window.__voice.tracks.length, window.__voice.frames.length]),[1,1]);
    await page.waitForTimeout(120);
    assert.deepEqual(errors,[]);
    assert.deepEqual(sizes,[]);
    assert.equal(catalogCheckAttempts,3);
    return {mode,attempts:catalogCheckAttempts,openTracks:1,forwardedSpeech:0};
  }
  await begin(1);
  if (["missing-input","missing-after-wake","device-ended"].includes(mode)) {
    const retired= session;
    if (mode==="missing-after-wake") {
      const wake=page.waitForResponse(r=>r.url().endsWith("/api/speech/sessions/pcm"));
      await page.evaluate(()=>window.__voice.frames.at(-1)({
        frames:new Float32Array(1600).fill(.03).buffer,end:false,
      }));
      assert.equal((await wake).status(),200);
      await page.getByText("Uyandırma kelimesi algılandı. Komut gönderilmedi.",{exact:true}).waitFor();
    }
    const began=performance.now();
    if (mode==="device-ended") await page.evaluate(()=>window.__voice.tracks.at(-1).deliverDeviceEnd());
    const until=began+5000;
    while(!deletions.includes(retired)&&performance.now()<until) await sleep(12);
    const elapsed=performance.now()-began;
    assert.deepEqual(deletions,[retired]);
    assert.deepEqual(sizes,mode==="missing-after-wake"?[1]:[],
      "no missing/late PCM was emitted by this simulated input");
    assert.deepEqual(turns,[]);
    const stats=await page.evaluate(()=>[window.__voice.closed,window.__voice.tracks[0].stops]);
    assert.deepEqual(stats,[1,1]);
    if (mode !== "device-ended") {
      if (mode === "missing-input") assert.ok(elapsed>=2100 && elapsed<4000, "opening grace expires");
      else assert.ok(elapsed>=900 && elapsed<2500, "after wake the tighter input heartbeat governs");
      assert.equal(await page.getByText("Uyandırma kelimesi algılandı. Komut gönderilmedi.",{exact:true}).count(),0);
      assert.equal(await page.getByText("Mikrofondan veri gelmedi. Ses oturumu kapandı; yeniden başlatabilirsin.").count(),1);
    } else {
      assert.ok(elapsed<1200, "ended event should not wait for watchdog");
      assert.equal(await page.getByText("Mikrofon bağlantısı kesildi. AURA artık dinlemiyor.").count(),1);
    }
    await begin(2);
    assert.notEqual(session,retired);
    await page.evaluate(()=>window.__voice.tracks[0].deliverDeviceEnd());
    await sleep(100);
    assert.deepEqual(deletions,[retired]);
    assert.equal(await page.evaluate(()=>window.__voice.tracks[1].readyState),"live");
    assert.deepEqual(errors,[]);
    return {mode,oldCaptureReleased:true,oldTrackCannotRetireReplacement:true};
  }
  if (singleCase) {
    heldSession=session;
    const sendFrame=(id,end) => page.evaluate(({id,end}) => window.__voice.frames.at(-1)({
      frames:new Float32Array(1600).fill(id/100).buffer,end,quietTailMs:end?500:0,
    }),{id,end});
    const wake=page.waitForResponse(r=>r.url().endsWith("/api/speech/sessions/pcm"));
    await sendFrame(3,false);
    await wake;
    const started=performance.now();
    await sendFrame(4,true);
    try {
      await Promise.race([oldBatch.promise,sleep(4000).then(()=>{throw Error("Held final not sent");})]);
      const until=performance.now()+3500;
      while(!deletions.includes(heldSession) && performance.now()<until) await sleep(12);
      assert.deepEqual(deletions,[heldSession]);
      assert.equal(turns.length,0);
      assert.equal(await page.evaluate(()=>window.__voice.closed),1);
      assert.equal(await page.getByRole("button",{name:"Sohbeti kapat",exact:true}).count(),0);
      if (mode==="single-timeout") assert.ok(performance.now()-started>=1150);
      await begin(2);
      assert.notEqual(session,heldSession);
      releaseOld.resolve();
      const answeredBy=performance.now()+2000;
      while(!oldFulfilled && performance.now()<answeredBy) await sleep(12);
      assert.ok(oldFulfilled,"expired HTTP route settled");
      const freshWake = page.waitForResponse(r=>r.url().endsWith("/api/speech/sessions/pcm"));
      await sendFrame(3,false);
      await freshWake;
      await sendFrame(4,true);
      while(!turns.length && performance.now()<answeredBy) await sleep(12);
      assert.equal(turns.length,1);
      assert.equal(turns[0].message,"Hazır mısın?");
      assert.deepEqual(deletions,[heldSession]);
      assert.deepEqual(errors,[]);
      return {mode, expiredOrForeignFinalIgnored:true, microphoneClosed:true, freshSessionAccepted:true};
    } finally { releaseOld.resolve(); }
  }
  if (mode === "late") {
    await page.evaluate(() => {
      const feed=window.__voice.frames.at(-1);
      for (let i=0;i<3;i++) feed({frames:new Float32Array(1600).fill(i/100).buffer,end:i===2,quietTailMs:500});
    });
    try {
      await Promise.race([oldBatch.promise,sleep(4000).then(()=>{throw Error("Delayed batch not sent");})]);
      const panelStop=page.getByRole("button",{name:"Mikrofonu kapat",exact:true});
      const globalStop=page.getByRole("button",{name:"Mikrofonu kapat",exact:true});
      if(await panelStop.isVisible()) await panelStop.click(); else await globalStop.click();
      await page.waitForFunction(()=>window.__voice.closed===1);
      await begin(2);
      releaseOld.resolve();
      const until=performance.now()+2000;
      while(!oldFulfilled && performance.now()<until) await sleep(15);
      assert.equal(oldFulfilled,true);
      assert.equal(turns.length,0);
      assert.equal(stop,1,"late response cannot retire the new capture");
      assert.deepEqual(errors,[]);
      await page.evaluate(() => {
        const feed=window.__voice.frames.at(-1);
        feed({frames:new Float32Array(1600).fill(.03).buffer,end:false,quietTailMs:0});
        feed({frames:new Float32Array(1600).fill(.04).buffer,end:true,quietTailMs:500});
      });
      const freshUntil=performance.now()+3000;
      while (!turns.length && performance.now()<freshUntil) await sleep(15);
      assert.equal(turns.length,1);
      assert.equal(turns[0].message,"Hazır mısın?");
      return {mode,oldIgnored:true,newTurn:turns.length};
    } finally { releaseOld.resolve(); }
  }
  await page.evaluate(async ()=>{
    const start=performance.now();
    for(let i=0;i<36;i++){
      const delta=start+i*100-performance.now();
      if(delta>0) await new Promise(resolve=>setTimeout(resolve,delta));
      window.__voice.frames.at(-1)({frames:new Float32Array(1600).fill(i/100).buffer,end:i===35,quietTailMs:i===35?500:0});
    }
  });
  const until=performance.now()+4000;
  while ((mode==="current"?!turns.length:!stop)&&performance.now()<until) await sleep(15);
  assert.deepEqual(errors,[]);
  assert.equal(forwarded,0);
  if(mode==="current"){
    assert.deepEqual(sent,Array.from({length:36},(_,i)=>i));
    assert.ok(sizes.length<25 && sizes.some(x=>x>1));
    assert.equal(stop,0); assert.equal(turns.length,1); assert.equal(turns[0].live_voice,true);
    assert.equal(turns[0].message,"Hazır mısın?");
  } else {
    assert.equal(stop,1); assert.equal(turns.length,0);
    if(mode==="legacy") assert.ok(sizes.every(x=>x===1) && sent.length<36);
  }
  return {mode,posts:sizes.length,frames:sent.length,liveTurns:turns.length,stop,forwarded};
  } finally { await context.close(); }
}
try {
  const outcomes = [];
  const single = ["single-timeout","single-foreign"];
  const device = ["missing-input","missing-after-wake","device-ended"];
  const modes = process.argv.includes("--model-only") ? ["model-admission"]
    : process.argv.includes("--input-only") ? device
    : process.argv.includes("--single-only") ? single : ["current","legacy","malformed","redirect","late",...single,...device];
  for(const mode of modes) outcomes.push(await run(mode));
  console.log(JSON.stringify(outcomes));
} finally { await browser.close(); }
