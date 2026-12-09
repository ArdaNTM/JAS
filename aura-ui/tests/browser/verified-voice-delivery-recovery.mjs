/** Real Chromium→Vite→Core→loopback model wire. No model weights, hardware or audible claim. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const origin=new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol,"http:");
assert.equal(origin.hostname,"127.0.0.1");
const { chromium }=await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const native=await chromium.launch({executablePath:process.env.AURA_TEST_CHROMIUM,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

try {
  for (const [width,height] of [[390,760],[1280,800]]) {
    const context=await native.newContext({viewport:{width,height},serviceWorkers:"block",hasTouch:width<500});
    try{
      await installSyntheticAcousticCapture(context,{realEventStream:true,realWavDecode:true});
      const page=await context.newPage();
      const forbidden=[],submitted=[];
      page.setDefaultTimeout(7500);
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:width<500?"active":"none"});
      page.on("pageerror",error=>forbidden.push(error.message));
      page.on("dialog",dialog=>{
        if (!/Kulaklıkla kullan/u.test(dialog.message())) forbidden.push("unexpected dialog");
        void dialog.accept();
      });
      await page.route("**/*",async route=>{
        const request=route.request(), url=new URL(request.url());
        if (url.origin!==origin.origin) { forbidden.push(url.hostname); return route.abort(); }
        if (await request.headerValue("authorization")!==null) forbidden.push("backend auth shown to browser");
        if (url.pathname==="/api/assistant/respond/stream" && request.method()==="POST")
          submitted.push({body:request.postDataJSON(), header:await request.headerValue("x-aura-voice-terminal-write")});
        return route.continue();
      });

      const button=name=>page.getByRole("button",{name,exact:true});
      const local=url=>new URL(url,origin).href;
      async function json(url){
        const result=await page.request.get(local(url));
        assert.equal(result.status(),200);
        return result.json();
      }
      const observation=()=>json("/api/browser-test/observation");
      const diagnostics=async()=>(await json("/api/speech/live-diagnostics")).turns;
      async function until(check,max=2300) {
        const deadline=performance.now()+max;
        while (performance.now()<deadline) {
          const value=await check();
          if (value) return value;
          await sleep(45);
        }
        throw Error("The requested local fixture state did not arrive.");
      }

      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      const settings=button("Ayarlar ve araçlar");
      if(!await settings.isVisible())await button("AURA kısayolları").click();
      await settings.click();
      await button("Sesli sohbet").click();
      await button("Yerel ses hazırlığını kontrol et").click();
      const start=button("Hey AURA ile Türkçe sohbet başlat");
      await start.click();
      await page.waitForFunction(()=>window.__voice.frames.length===1);
      const old=await observation(), oldDiag=await diagnostics();
      assert.equal(await page.evaluate(()=>window.__voice.captures),1);
      async function supply(sample,end){
        const packet=page.waitForResponse(response=>response.url().endsWith("/api/speech/sessions/pcm")
          && response.request().postDataJSON()?.end===end,{timeout:2500});
        await page.evaluate(({sample,end})=>window.__voice.frames.at(-1)({
          frames:new Float32Array(1600).fill(sample).buffer,end,quietTailMs:end?500:0,
        }),{sample,end});
        assert.equal((await packet).status(),200);
      }
      let idleFrames;
      function holdCaptureOpen(){
        let running=true;
        const pump=(async()=>{
          while (running) {
            await sleep(240);
            if (running) await supply(0,false);
          }
        })();
        pump.catch(()=>{});
        idleFrames=async()=>{ running=false; await pump; };
      }
      async function sendAddressed(sample) {
        await idleFrames?.();
        await supply(.75,false);
        await supply(sample,true);
        holdCaptureOpen();
      }
      async function finishExactlyOneClip(previousSources) {
        await page.waitForFunction(value=>window.__voice.sources===value+1,previousSources);
        await page.evaluate(()=>window.__voice.outputs.at(-1).onended());
      }
      holdCaptureOpen();
      try{
        const held=page.request.post(local("/api/assistant/respond/stream"),{
          headers:{"X-AURA-Voice-Terminal":"1","X-AURA-Voice-Terminal-Write":"1"},
          data:{message:"Yalıtılmış ara metin istemcisi.",conversation_only:true,live_voice:true},
        });
        held.catch(()=>{});
        await until(async()=>(await observation()).interim_writer_offered===old.interim_writer_offered+1);
        assert.equal((await observation()).interim_provider_closed,old.interim_provider_closed);
        assert.equal(await page.evaluate(()=>window.__voice.sources),0);
        const retired=await until(async()=>{
          const now=await observation();
          return now.interim_provider_closed===old.interim_provider_closed+1 && now;
        },8500);
        assert.equal(retired.interim_writer_canceled,old.interim_writer_canceled+1);
        assert.equal(retired.interim_writer_delivered,old.interim_writer_delivered);
        assert.deepEqual(retired.speech,old.speech);
        const withoutReply=await held;
        assert.equal(withoutReply.status(),200);
        assert.deepEqual((await withoutReply.text()).trim().split("\n").map(line=>JSON.parse(line)),
          [{error:"live_voice_delivery_timeout"}]);
        const counters=await diagnostics();
        assert.equal(counters.outcomes.stalled,oldDiag.outcomes.stalled+1);
        assert.equal(counters.local_stream_delivery.deadlines.stalled,
          oldDiag.local_stream_delivery.deadlines.stalled+1);
        assert.deepEqual(counters.local_stream_delivery.first_interim_write,
          oldDiag.local_stream_delivery.first_interim_write,"failed write isn't a delivered sample");

        // A genuine accepted wake can use the native Core lane without any
        // release from that old HTTP writer; it alone may produce speech.
        await sendAddressed(.999);
        await finishExactlyOneClip(0);
        await sleep(475); // Separate the next deliberate wake from the previous audio echo window.
        const first=await observation();
        assert.deepEqual(first.speech.slice(old.speech.length),["Yeni yanıt sağlam."]);
        assert.equal(first.recovery_context_valid,true);
        assert.deepEqual(submitted.map(item=>item.body.message),["Yeni bir soru soruyorum."]);
        assert.equal(submitted[0].header,"1");

        // A held response from the actual voice UI can expire too. A
        // typed status is displayed but not spoken or treated as a model
        // failure; the same approved capture accepts the next phrase.
        await sendAddressed(1.245);
        await until(async()=>(await observation()).interim_writer_offered===old.interim_writer_offered+2);
        await page.getByText("Yerel yanıt bağlantısı süreyi aştı. Hey AURA diyerek tekrar deneyebilirsin.",{exact:true}).waitFor({timeout:8500});
        const failed=await observation();
        assert.equal(failed.interim_provider_closed,old.interim_provider_closed+2);
        assert.equal(failed.interim_writer_canceled,old.interim_writer_canceled+2);
        assert.deepEqual(failed.speech,first.speech);
        assert.equal(await page.evaluate(()=>window.__voice.sources),1);
        assert.equal(await page.evaluate(()=>window.__voice.captures),1);
        assert.equal((await diagnostics()).local_stream_delivery.deadlines.stalled,
          oldDiag.local_stream_delivery.deadlines.stalled+2);
        await sendAddressed(.999);
        await finishExactlyOneClip(1);
        await sleep(475);
        assert.equal(await page.getByText(/Yerel yanıt bağlantısı süreyi aştı/u).count(),0);

        // A new accepted wake can also retire a third, genuinely blocked
        // response BEFORE the failure ceiling. That is a disconnect,
        // not a timeout or an extra local speak action.
        await sendAddressed(1.245);
        await until(async()=>(await observation()).interim_writer_offered===old.interim_writer_offered+3);
        assert.equal((await observation()).interim_provider_closed,old.interim_provider_closed+2);
        assert.equal(await page.evaluate(()=>window.__voice.sources),2);
        const beforeInterrupt=await diagnostics();
        const cutAt=performance.now();
        await sendAddressed(.999);
        await until(async()=>{
          const now=await observation();
          return now.interim_provider_closed===old.interim_provider_closed+3 && now;
        },3700);
        assert.ok(performance.now()-cutAt<4300,"superseding wake retired its socket before the 6s ceiling");
        await finishExactlyOneClip(2);
        const after=await diagnostics(), final=await observation();
        assert.equal(after.local_stream_delivery.deadlines.stalled,beforeInterrupt.local_stream_delivery.deadlines.stalled);
        assert.equal(after.outcomes.disconnected,beforeInterrupt.outcomes.disconnected+1);
        assert.equal(final.interim_writer_delivered,old.interim_writer_delivered);
        assert.deepEqual(final.speech.slice(old.speech.length),[
          "Yeni yanıt sağlam.","Yeni yanıt sağlam.","Yeni yanıt sağlam.",
        ]);
        assert.equal(final.recovery_context_valid,true,"failed interim text must not become the next request's context");
        assert.deepEqual(submitted.map(item=>item.body.message),[
          "Yeni bir soru soruyorum.","Yalıtılmış ara metin istemcisi.","Yeni bir soru soruyorum.",
          "Yalıtılmış ara metin istemcisi.","Yeni bir soru soruyorum.",
        ]);
        assert.ok(submitted.every(item=>item.header==="1"));
        assert.equal(await page.locator("#aura-text-panel").isVisible(),false);
        assert.equal(await page.evaluate(()=>window.__voice.captures),1);
        await idleFrames?.();
        await button("Mikrofonu kapat").last().click();
        await until(async()=>(await observation()).state==="idle");
        assert.deepEqual(forbidden,[]);
        console.log(`PASS ${width}: real Core interim HTTP writer timed out without delivery; current wake retires a second writer early and schedules only its own reply`);
      } finally { await idleFrames?.().catch(()=>{}); }
    } finally { await context.close(); }
  }
} finally { await native.close(); }
