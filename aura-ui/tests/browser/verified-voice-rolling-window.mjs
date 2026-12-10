/** Bundled AURA Chromium → real Core with held model terminal and synthetic PCM/TTS. No devices or model weights. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const stock = process.argv.includes("--expect-stock-plateau");
const legacy = process.argv.includes("--without-targeted-interrupt");
const plateau = stock || legacy;
const numbered = process.argv.includes("--numbered-structure");
const guarded = numbered && plateau;
assert.ok(!numbered || !process.argv.includes("--reject-first-prepost"));
const holdFirstAck = process.argv.includes("--hold-first-ack");
const cutAfterFourth = process.argv.includes("--cut-after-fourth");
const refusal = process.argv.includes("--reject-first-prepost");
const stockRefusal = process.argv.includes("--expect-stock-prepost-wait");
assert.ok(!stockRefusal || refusal);
assert.ok(!refusal || (!stock && !holdFirstAck && !cutAfterFourth));

const firstAck = Promise.withResolvers();
const width = Number(process.env.AURA_TEST_VIEWPORT_WIDTH ?? "1280");
assert.ok([390,1280].includes(width));
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = await chromium.launch({ executablePath:process.env.AURA_TEST_CHROMIUM,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"] });
let context, stopQuiet;
try {
  context = await browser.newContext({ viewport:{width,height:800},serviceWorkers:"block",hasTouch:width<500 });
  await installSyntheticAcousticCapture(context,{realEventStream:true,realWavDecode:true});
  const page = await context.newPage();
  const problems=[], steps=[], ttsRequests=[], cuts=[];
  page.setDefaultTimeout(7500);
  page.on("pageerror",error=>problems.push(error.message));
  page.on("dialog", dialog=>{ assert.match(dialog.message(), /Kulaklıkla kullan/u); void dialog.accept(); });
  await page.route("**/*",async route=>{
    const req=route.request(), url=new URL(req.url());
    if (url.origin!==origin.origin) { problems.push("External request"); return route.abort(); }
    assert.equal(await req.headerValue("authorization"), null);
    if (req.method()==="POST" && url.pathname === "/api/assistant/respond/stream") {
      steps.push(req.postDataJSON());
      // An acoustic turn already has its identity. Refuse creation of its first
      // synthesis ticket once, before the held local provider supplies text.
      if (refusal && steps.length===1) await page.evaluate(()=>{
        const original=Object.getOwnPropertyDescriptor(crypto,"randomUUID");
        window.__voice.uuidRefused=0;
        Object.defineProperty(crypto,"randomUUID",{configurable:true,value(){
          window.__voice.uuidRefused+=1;
          if(original)Object.defineProperty(crypto,"randomUUID",original);
          else delete crypto.randomUUID;
          return undefined;
        }});
      });
    }
    if (req.method()==="POST" && url.pathname === "/api/speech/sessions/speak") {
      ttsRequests.push(req.postDataJSON());
      if(holdFirstAck&&ttsRequests.length===1){
        const response=await route.fetch();
        assert.equal(response.status(),200);
        const descriptor=await response.json();
        assert.equal(descriptor.speech_request_id,ttsRequests[0].speech_request_id);
        await firstAck.promise;
        return route.fulfill({response,json:descriptor});
      }
    }
    if (req.method()==="POST" && url.pathname === "/api/speech/sessions/interrupt") cuts.push(req.postDataJSON());
    if(legacy && req.method()==="POST" && url.pathname==="/api/speech/sessions"){
      const response=await route.fetch();
      const session=await response.json();
      assert.equal(session.targeted_interrupt,true);
      delete session.targeted_interrupt;
      return route.fulfill({response,json:session});
    }
    return route.continue();
  });
  const button = name=>page.getByRole("button",{name,exact:true});
  const data = async path=>{
    const response=await page.request.get(new URL(path,origin).href);
    assert.equal(response.status(),200);
    return response.json();
  };
  async function wait(probe,where) {
    const until=performance.now()+3600;
    while(performance.now()<until){ const result=await probe(); if(result)return result; await delay(20); }
    assert.fail(where);
  }
  async function frame(sample,end=false) {
    const response=page.waitForResponse(item=>item.url().endsWith("/api/speech/sessions/pcm")
      && item.request().postDataJSON()?.end===end);
    await page.evaluate(({sample,end})=>window.__voice.frames.at(-1)({
      frames:new Float32Array(1600).fill(sample).buffer,end,quietTailMs:end?500:0,
    }),{sample,end});
    assert.equal((await response).status(),200);
  }
  function keepQuiet() {
    const finish=Promise.withResolvers();
    const pump=(async()=>{while(await Promise.race([delay(190).then(()=>true),finish.promise]))await frame(0);})();
    pump.catch(()=>undefined);
    stopQuiet=async()=>{finish.resolve(false); stopQuiet=undefined; await pump;};
  }
  async function addressed(sample) {
    await stopQuiet?.();
    await frame(.75);
    await frame(sample,true);
    keepQuiet();
  }

  await page.goto(origin.href,{waitUntil:"domcontentloaded"});
  const settings=button("Ayarlar ve araçlar");
  const shortcuts=button("AURA kısayolları");
  await settings.or(shortcuts).first().waitFor();
  if(!await settings.isVisible())await shortcuts.click();
  await settings.click();
  await button("Sesli sohbet").click();
  await button("Yerel ses hazırlığını kontrol et").click();
  assert.equal(await page.evaluate(()=>window.__voice.captures),0);
  await button("Hey AURA ile Türkçe sohbet başlat").click();
  await page.waitForFunction(()=>window.__voice.frames.length===1);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({state:"hidden"});

  const parts=["İlk cümle tamamlandı.","İkinci cümle hazırdır.","Üçüncü cümle burada.",
    "Dördüncü cümle bekliyor.","Beşinci cümle oynatılır."];
  await addressed(.991);
  const heard=n=>page.waitForFunction(count=>window.__voice.sources===count,n);
  const finish=i=>page.evaluate(index=>window.__voice.outputs[index].onended(),i);
  if(refusal){
    await page.waitForFunction(()=>window.__voice.uuidRefused===1);
    const error=page.getByRole("alert").filter({hasText:"İlk yanıt sesi oynatılamadı."});
    if(stockRefusal){
      await delay(240);
      assert.equal((await data("/api/browser-test/observation")).rolling_provider_closed,false);
      assert.equal(await error.isVisible(),false);
    }else{
      await error.waitFor({state:"visible"});
      await wait(async()=>(await data("/api/browser-test/observation")).rolling_provider_closed,
        "an exact current first-clip refusal did not close the still-held provider");
    }
    assert.equal(ttsRequests.length,0);
    assert.equal(cuts.length,0);
    assert.equal(await page.evaluate(()=>window.__voice.sources),0);
    assert.equal(await page.evaluate(()=>window.__voice.captures),1);
    if(!stockRefusal){
      await addressed(.999);
      await heard(1);
      await finish(0);
      assert.equal(steps.length,2);
      assert.equal(ttsRequests.length,1);
      assert.equal(ttsRequests[0].text,"Yeni yanıt sağlam.");
      assert.ok(!JSON.stringify(steps[1]).includes(parts[0]),"unheard held prefix leaked into acoustic history");
      assert.equal(await page.evaluate(()=>window.__voice.captures),1);
    }
    assert.deepEqual(problems,[]);
    await stopQuiet?.();
    await button("Mikrofonu kapat").last().click();
    await wait(async()=>(await data("/api/browser-test/observation")).state==="idle","explicit stop did not close capture");
    console.log(`PASS ${width}: ${stockRefusal?"stock kept the model streaming with no synthesis ticket":"first pre-POST refusal stopped the held model; the next utterance played"}; ${legacy?"legacy":"targeted-capable"}; software only`);
  }else if(guarded){
    await heard(1);
    await finish(0);
    await delay(120);
    assert.deepEqual(ttsRequests.map(req=>req.text),parts.slice(0,1));
    const release=await page.request.post(new URL("/api/browser-test/release-rolling-terminal",origin).href);
    assert.equal(release.status(),200);
    await wait(async()=>(await data("/api/browser-test/observation")).rolling_provider_closed,
      "numbered fixture never supplied its length stop");
    await delay(160);
    assert.deepEqual(ttsRequests.map(req=>req.text),parts.slice(0,1),"legacy must not broaden structural authority");
    assert.equal(steps.length,1);
    assert.deepEqual(cuts,[]);
    assert.deepEqual(problems,[]);
    await stopQuiet?.();
    await button("Mikrofonu kapat").last().click();
    await wait(async()=>(await data("/api/browser-test/observation")).state==="idle","explicit stop did not close capture");
    console.log(`PASS ${width}: numbered legacy/stock stayed at one witnessed unit; software only`);
  }else{
  await wait(()=>ttsRequests.length===3,"three early spoken units were not requested");
  assert.deepEqual(ttsRequests.map(req=>req.text),parts.slice(0,3));
  await heard(1);
  await finish(0);
  if(holdFirstAck){
    await heard(2);
    await delay(110);
    assert.deepEqual(ttsRequests.map(req=>req.text),parts.slice(0,3),"natural completion without exact ACK cannot replenish");
    firstAck.resolve();
    await wait(()=>ttsRequests.length===4,"exact first ACK did not release its completed slot");
  }
  for(let i=1;i<3;i++){await heard(i+1);await finish(i);}
  if(cutAfterFourth){
    await heard(4);
    await page.getByRole("banner").getByRole("button",{name:"Kes ve dinle",exact:true}).click();
    await wait(async()=>(await data("/api/browser-test/observation")).rolling_provider_closed,"single active model did not retire on cut");
    assert.equal(cuts.length,1);
    const dispatched=ttsRequests.length;
    await delay(130);
    assert.equal(ttsRequests.length,dispatched);
    assert.equal(await page.evaluate(()=>window.__voice.sources),4,"retired successor must not play");
    assert.equal(steps.length,1);
    assert.deepEqual(problems,[]);
    await stopQuiet?.();
    await button("Mikrofonu kapat").last().click();
    await wait(async()=>(await data("/api/browser-test/observation")).state==="idle","explicit stop did not close capture");
    console.log(`PASS ${width}: exact cut after the fourth clip; no retired successor; software only`);
  }else{
  if(plateau){
    await delay(120);
    assert.equal(await page.evaluate(()=>window.__voice.sources),3);
    assert.equal(ttsRequests.length,3);
  }else{
    await heard(4);
    await finish(3);
    await heard(5);
    assert.deepEqual(ttsRequests.map(req=>req.text),parts);
    await finish(4);
  }
  const release=await page.request.post(new URL("/api/browser-test/release-rolling-terminal",origin).href);
  assert.equal(release.status(),200);
  if(plateau){
    await heard(4);
    await finish(3);
    await heard(5);
    await finish(4);
    assert.deepEqual(ttsRequests.map(req=>req.text),parts);
  }else{
    await delay(140);
    assert.deepEqual(ttsRequests.map(req=>req.text),parts);
  }
  assert.equal(steps.length,1);
  assert.deepEqual(cuts,[]);
  assert.deepEqual(problems,[]);
  await stopQuiet?.();
  await button("Mikrofonu kapat").last().click();
  await wait(async()=>(await data("/api/browser-test/observation")).state==="idle","explicit stop did not close capture");
  console.log(`PASS ${width}: ${plateau?"three units before held terminal":"five complete units before held terminal"}${holdFirstAck?"; first natural end waited for exact ACK":""}; software only`);
  }
  }
} finally { firstAck.resolve(); await stopQuiet?.().catch(()=>undefined); await context?.close(); await browser.close(); }
