/** Bundled AURA Chromium → real Core/MCP → approved child stand-in. No devices or model weights. */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { installSyntheticAcousticCapture } from "./acoustic-capture-fixture.mjs";

const origin = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const stock = process.argv.includes("--expect-old-piper-reload");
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
    if (req.method()==="POST" && url.pathname === "/api/assistant/respond/stream") steps.push(req.postDataJSON());
    if (req.method()==="POST" && url.pathname === "/api/speech/sessions/speak") ttsRequests.push(req.postDataJSON());
    if (req.method()==="POST" && url.pathname === "/api/speech/sessions/interrupt") cuts.push(req.postDataJSON());
    return route.continue();
  });
  const button = name=>page.getByRole("button",{name,exact:true});
  const data = async path=>{
    const response=await page.request.get(new URL(path,origin).href);
    assert.equal(response.status(),200);
    return response.json();
  };
  const observe=()=>data("/api/browser-test/piper-output-flush");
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

  await addressed(1.02);
  await wait(async()=>(await observe()).prefix.length===1,"real fake child never started writing its reply");
  const [old] = (await observe()).prefix;
  assert.equal(ttsRequests.length,1);
  assert.equal(await page.evaluate(()=>window.__voice.sources),0);
  assert.deepEqual((await observe()).played_candidates,[]);
  await delay(20); // exercise the already-observed output byte boundary
  const started=performance.now();
  await page.getByRole("banner").getByRole("button",{name:"Kes ve dinle",exact:true}).click();
  await wait(()=>cuts.length===1,"user cut did not issue exactly one targeted request");
  assert.equal(cuts[0].target_speech_request_id,ttsRequests[0].speech_request_id);
  await addressed(.999);
  await page.waitForFunction(()=>window.__voice.sources===1);
  const elapsed=performance.now()-started;
  const report=await observe();
  assert.equal(ttsRequests.length,2);
  assert.notEqual(ttsRequests[0].speech_request_id,ttsRequests[1].speech_request_id);
  assert.deepEqual(steps.map(step=>step.message),["İlk klibi uzaktan kes.","Yeni bir soru soruyorum."]);
  assert.deepEqual(steps[1].history,[],"never import cancelled old text as heard context");
  assert.equal(report.played_candidates.length,1,"only the subsequent request was returned by MCP through Core");
  if(stock){
    assert.notEqual(report.played_candidates[0],old);
    assert.deepEqual(report.finished,[]);
    assert.deepEqual(report.spawned,[old,report.played_candidates[0]]);
  }else{
    assert.deepEqual(report.played_candidates,[old]);
    assert.deepEqual(report.finished,[old]);
    assert.deepEqual(report.spawned,[old]);
  }
  await page.evaluate(()=>window.__voice.outputs.at(-1).onended());
  assert.equal(await page.evaluate(()=>window.__voice.captures),1);
  assert.deepEqual(problems,[]);
  await stopQuiet?.();
  await button("Mikrofonu kapat").last().click();
  await wait(async()=>(await data("/api/browser-test/observation")).state==="idle","explicit stop did not close the capture");
  console.log(`PASS ${width}: ${stock?"stock restarts":"candidate drains and retains"} exact old writer; cut-to-next-instrumented-browser-schedule-ms=${elapsed.toFixed(2)} (synthetic only)`);
} finally { await stopQuiet?.().catch(()=>undefined); await context?.close(); await browser.close(); }
