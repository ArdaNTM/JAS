/** A single built UI must hold a live acoustic turn while staging a cosmetic
 * comparison. Uses only synthetic worklet samples and offline WAV decode.
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { makeCanonicalPcmWav } from "../fixtures/canonical-pcm-wav.mjs";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const { AURA_TEST_PLAYWRIGHT, AURA_TEST_CHROMIUM, AURA_TEST_BROWSER_URL }=process.env;
const base=new URL(AURA_TEST_BROWSER_URL);
assert.equal(base.protocol,"http:");
assert.equal(base.hostname,"127.0.0.1");
const { chromium }=await import(pathToFileURL(AURA_TEST_PLAYWRIGHT).href);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const wav=Buffer.from(makeCanonicalPcmWav(140,i=>(i%14)-7>0?3700:-3700)).toString("base64");
const answer="Birinci gerçek deneme yanıtı.";
const initial="Hazırlığı kontrol et.";
const next="Bir sonraki kontrolü söyle.";
const browser=await chromium.launch({executablePath:AURA_TEST_CHROMIUM,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});

try {
  for(const width of [390,1280]){
    const context=await browser.newContext({viewport:{width,height:860},serviceWorkers:"block",
      forcedColors:width===390?"active":"none",reducedMotion:"reduce"});
    try {
      await installSyntheticAcousticCapture(context,{realWavDecode:true});
      const page=await context.newPage();
      const forbidden=[], requests=[], voices=[], pcm=[];
      let session;
      page.setDefaultTimeout(7500);
      page.on("pageerror",error=>forbidden.push(error.message));
      page.on("dialog", dialog=>{assert.match(dialog.message(),/Kulaklıkla kullan/);void dialog.accept();});
      await page.route("**/*",async route=>{
        const req=route.request(), url=new URL(req.url());
        if(url.origin!==base.origin){forbidden.push(url.origin);return route.abort();}
        if(url.pathname==="/health"||url.pathname==="/api/health"){
          return route.fulfill({json:{status:"healthy",core:"healthy",gateway:"healthy"}});
        }
        if(!url.pathname.startsWith("/api/"))return route.continue();
        if(url.pathname==="/api/contract")return route.fulfill({json:{contract_version:1}});
        if(url.pathname==="/api/speech/health")return route.fulfill({json:{
          sherpa_onnx:{enabled:true,available:true,asr_language:"tr-TR",wake_phrase:"Hey AURA"},
          tts_readiness:{provider:"piper",registered:true,turkish_config_validated:true},
          full_duplex_available:true,local_acoustic_conversation_available:true,
        }});
        if(url.pathname==="/api/speech/sessions"&&req.method()==="POST"){
          assert.equal(req.postDataJSON().confirmed,true);
          assert.equal(req.postDataJSON().acoustic_chat,true);
          assert.equal(session,undefined,"appearance must never cause a new capture session");
          session=req.postDataJSON().session_id;
          return route.fulfill({json:{session_id:session,state:"listening",acoustic_chat:true,
            targeted_interrupt:true}});
        }
        if(url.pathname==="/api/speech/sessions/pcm"){
          const body=req.postDataJSON();
          assert.equal(body.session_id,session);
          if(body.discard)return route.fulfill({json:{session_id:session,discarded:true}});
          return route.fulfill({json:{session_id:session,...(pcm.shift()??
            {complete:false,wake_detected:false,listening:false,transcript:""})}});
        }
        if(url.pathname==="/api/assistant/respond/stream"){
          const body=req.postDataJSON();
          requests.push(body);
          const say=body.message===initial?answer:"İkinci deneme yanıtı.";
          return route.fulfill({contentType:"application/x-ndjson",body:
            JSON.stringify({delta:say})+"\n"+JSON.stringify({done:true,finish_reason:"stop",voice_terminal:1,model:"fixture"})+"\n"});
        }
        if(url.pathname==="/api/speech/sessions/speak"){
          const body=req.postDataJSON();
          assert.equal(body.session_id,session);
          assert.equal(body.confirmed,true);
          voices.push(body);
          return route.fulfill({json:{session_id:session,speech_request_id:body.speech_request_id}});
        }
        if(url.pathname==="/api/speech/sessions/latency")return route.fulfill({json:{ok:true}});
        if(req.method()!=="GET")forbidden.push(req.method()+" "+url.pathname);
        return route.fulfill({status:404,json:{}});
      });
      const button=name=>page.getByRole("button",{name,exact:true});
      const crest=button("AURA kısayolları");
      const core=page.locator(".astral-core[data-presence]");
      const begin=button("Hey AURA ile Türkçe sohbet başlat");
      const snapshot=()=>page.evaluate(()=>({
        capture:window.__voice.captures,source:window.__voice.sources,
        stopped:window.__voice.stoppedSources,closed:window.__voice.closed,
      }));
      async function sample(data) {
        pcm.push(data);
        const ack=page.waitForResponse(r=>r.url().endsWith("/api/speech/sessions/pcm")&&r.request().postDataJSON()?.discard!==true);
        await page.evaluate(end=>window.__voice.frames.at(-1)({
          frames:new Float32Array(1600).fill(.025).buffer,end,quietTailMs:end?500:0,
        }),data.complete);
        assert.equal((await ack).status(),200);
      }
      async function addressed(text){
        await sample({complete:false,wake_detected:true,listening:true,transcript:""});
        await sample({complete:true,wake_detected:false,listening:false,transcript:text});
      }
      async function ready(index) {
        for(let i=0;i<80&&voices.length<=index;i++)await delay(25);
        assert.ok(voices.length>index,JSON.stringify({requests:requests.map(call=>call.message),forbidden,ui:(await page.locator("body").innerText()).slice(-900)}));
        const msg={event:"SpeechAudioReady",data:{session_id:session,speech_request_id:voices[index].speech_request_id,
          audio_base64:wav,mime_type:"audio/wav"}};
        await page.evaluate(event=>window.__voice.events.at(-1).onmessage({data:JSON.stringify(event)}),msg);
        await page.waitForFunction(count=>window.__voice.sources===count,index+1);
      }
      await page.goto(base.href,{waitUntil:"domcontentloaded"});
      await button("Ayarlar ve araçlar").click();
      await button("Sesli sohbet").click();
      await button("Yerel ses hazırlığını kontrol et").click();
      await begin.click();
      await page.waitForFunction(()=>window.__voice.frames.length===1);
      await addressed(initial);
      await ready(0);
      const during=await snapshot();
      assert.deepEqual(during,{capture:1,source:1,stopped:0,closed:0});
      let keeping=true;
      const keep=(async()=>{
        while(keeping){
          await delay(240);
          if(keeping)await sample({complete:false,wake_detected:false,listening:false,transcript:""});
        }
      })();
      keep.catch(()=>{});
      try{
        // The modal voice drawer intentionally covers its underlying shortcut
        // controls. Exit the UI surface, not the acoustic session.
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({state:"hidden"});
        assert.deepEqual(await snapshot(),during);
        const truePhase=await core.getAttribute("data-presence");
        if(await crest.getAttribute("aria-expanded")==="false")await crest.click();
        await button("Amblem görünümünü değiştir").click();
        const studio=page.getByRole("region",{name:"Amblem görünümü",exact:true});
        await studio.getByRole("radio",{name:"Gece",exact:true}).check();
        await studio.getByRole("combobox",{name:"Örnek durum",exact:true}).selectOption("awaiting_approval");
        const specimens=studio.locator(".crest-preview-plate");
        assert.equal(await specimens.count(),2);
        for(const pane of await specimens.all())assert.equal(await pane.getAttribute("data-presence"),"awaiting_approval");
        assert.equal(await core.getAttribute("data-appearance"),"astral");
        assert.equal(await core.getAttribute("data-presence"),truePhase);
        assert.deepEqual(await snapshot(),during);
        assert.equal(voices.length,1);
        assert.equal(requests.length,1);
        await page.keyboard.press("Escape");
        assert.deepEqual(await snapshot(),during);
      }finally{keeping=false;await keep;}
      await page.evaluate(()=>window.__voice.outputs.at(-1).onended());
      // Natural microphone input includes the local speaker tail. Prove a
      // second addressed turn after the existing echo quarantine, not an
      // instantaneous synthetic wake nested inside it.
      for(let i=0;i<3;i++){
        await delay(190);
        await sample({complete:false,wake_detected:false,listening:false,transcript:""});
      }
      await addressed(next);
      await ready(1);
      assert.deepEqual(requests.map(call=>call.message),[initial,next]);
      assert.deepEqual(requests[1].history,[{role:"user",content:initial},{role:"assistant",content:answer}]);
      assert.equal((await snapshot()).capture,1);
      assert.deepEqual(forbidden,[]);
      console.log(`PASS ${width}: applied appearance and old audio remain independent while staging two specimens in one live browser session.`);
    }finally{await context.close();}
  }
}finally{await browser.close();}
