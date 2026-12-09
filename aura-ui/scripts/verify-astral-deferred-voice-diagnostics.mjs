import assert from "node:assert/strict";

const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if (origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;
const restrictedArgs=new Set(["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"]);
const browser=await chromium.launch({
  executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),
  args:runtime?.args.filter(arg=>!restrictedArgs.has(arg.split("=")[0])) ?? ["--no-sandbox"],
});
const baselineOnly=process.argv.includes("--baseline-only");
const names=["LocalAcousticComparison","LiveVoiceDiagnostics","LocalTtsBenchmark"];

try {
  for (const [width,height,touch] of [[1280,800,false],[390,760,true]]) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
    let releaseComparison;
    const comparisonGate=new Promise(resolve=>{releaseComparison=resolve;});
    let releaseModel;
    const modelGate=new Promise(resolve=>{releaseModel=resolve;});
    try {
      const wrong=[], assets=[], coreReads=[];
      await page.emulateMedia({reducedMotion:"reduce",forcedColors:touch?"active":"none"});
      await page.addInitScript(()=>{
        navigator.mediaDevices.getUserMedia=()=>{throw Error("Unexpected native device request");};
        navigator.mediaDevices.getDisplayMedia=()=>{throw Error("Unexpected native display request");};
        HTMLMediaElement.prototype.play=()=>{throw Error("Unexpected audio playback");};
      });
      page.on("pageerror",error=>wrong.push(error.message));
      await page.route("**/*",async route=>{
        const request=route.request(),url=new URL(request.url());
        if (url.origin!==origin.origin) {wrong.push(url.origin); return route.abort();}
        if (/^\/assets\/.*\.js$/.test(url.pathname)) {
          assets.push(url.pathname);
          if (/\/LocalAcousticComparison-.*\.js$/.test(url.pathname)) await comparisonGate;
          return route.continue();
        }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (request.method()!=="GET") wrong.push(request.method()+" "+url.pathname);
        if (url.pathname==="/api/health") return route.fulfill({json:{status:"healthy",components:{}}});
        if (url.pathname.endsWith("/contract")) return route.fulfill({json:{contract_version:1}});
        if (url.pathname==="/api/speech/live-diagnostics") {
          coreReads.push(url.pathname);
          if (coreReads.filter(path=>path===url.pathname).length===2) {
            await modelGate;
            try { await route.fulfill({json:{prewarm:"acknowledged",turns:null}}); }
            catch { /* The actual disclosed fetch was aborted on close. */ }
            return;
          }
          return route.fulfill({json:{prewarm:"disabled",turns:null}});
        }
        if (url.pathname==="/api/speech/health") {
          coreReads.push(url.pathname);
          return route.fulfill({json:{full_duplex_available:false,sherpa_onnx:{enabled:false,available:false,reason:"disabled"},
            tts_readiness:{provider:"piper",registered:true,turkish_config_validated:true}}});
        }
        return route.fulfill({status:503,json:{}});
      });
      await page.goto(origin.href,{waitUntil:"load"});
      await page.locator('.astral-core[data-presence="idle"]').waitFor();
      const initial=await page.evaluate(()=>{
        const scripts=performance.getEntriesByType("resource").filter(entry=>/\/assets\/[^?]*\.js$/.test(new URL(entry.name).pathname));
        const unique=new Map(scripts.map(item=>[item.name,item]));
        return Array.from(unique.values()).reduce((value,entry)=>({
          count:value.count+1,decoded:value.decoded+entry.decodedBodySize,transfer:value.transfer+entry.transferSize,
        }),{count:0,decoded:0,transfer:0});
      });
      console.log(`STARTUP ${width} scripts=${initial.count} decoded=${initial.decoded} transfer=${initial.transfer}`);
      assert.ok(initial.decoded>0);
      if (baselineOnly) continue;
      const optional=()=>assets.filter(path=>names.some(name=>path.includes("/"+name+"-")));
      assert.deepEqual(optional(),[],"startup must not fetch diagnostic presentation chunks");
      const button=name=>page.getByRole("button",{name,exact:true});
      const keyboard=async target=>{await target.focus(); await page.keyboard.press("Enter");};
      const activate=touch?target=>target.tap():keyboard;
      const composer=page.locator("#aura-text-panel");
      assert.equal(await composer.isVisible(),false);
      await activate(button("AURA kısayolları"));
      await activate(button("Ses ayarlarını aç"));
      const comparison=page.getByText("Kayıtlı ses ölçümlerini karşılaştır",{exact:true});
      const model=page.getByText("Yerel sohbet modeli ölçümleri",{exact:true});
      const ready=button("Yerel ses hazırlığını kontrol et");
      await comparison.waitFor();
      await ready.waitFor();
      assert.equal(await button("Karşılıklı sohbet başlat").isVisible(),true,"real consent controls cannot depend on optional chunks");
      assert.deepEqual(optional(),[],"the controls of the unopened sections do not preload their modules");
      assert.deepEqual(coreReads,[]);
      const localFile=page.getByLabel("Önceki ölçüm",{exact:true});
      const loading=page.getByText("Ölçüm bölümü yükleniyor…",{exact:true});
      await keyboard(comparison);
      await loading.waitFor();
      assert.equal(await comparison.evaluate(node=>document.activeElement===node),true);
      assert.equal(await localFile.count(),0);
      await page.keyboard.press("Enter");
      assert.equal(await comparison.evaluate(node=>node.parentElement.open),false);
      const assetDelivered=page.waitForResponse(response=>/\/LocalAcousticComparison-.*\.js$/.test(new URL(response.url()).pathname)&&response.ok());
      releaseComparison();
      await assetDelivered;
      assert.equal(await localFile.count(),0,"resolving a closed module must not mount the review");
      await keyboard(comparison);
      await localFile.waitFor();
      assert.equal(await comparison.evaluate(node=>document.activeElement===node),true);
      const invalid=page.getByText("Yalnız bu ekrandan indirilen, değiştirilmemiş AURA ses ölçümü dosyası açılır.",{exact:true});
      await localFile.setInputFiles({name:"local-only.json",buffer:Buffer.from("{}"),mimeType:"application/json"});
      await invalid.waitFor();
      const repetitions=page.getByText("Tekrarlı ses denemelerini incele",{exact:true});
      await keyboard(repetitions);
      await page.getByLabel("Soğuk deneme dosyaları",{exact:true}).waitFor();
      assert.equal(await localFile.count(),1,"a nested disclosure cannot toggle its parent");
      await comparison.evaluate(summary=>{summary.click(); summary.click();});
      await localFile.waitFor();
      assert.equal(await invalid.count(),0,"same-turn close/reopen forgets the previous local selection");
      assert.equal(await page.getByLabel("Soğuk deneme dosyaları",{exact:true}).isVisible(),false);
      await keyboard(comparison);
      assert.equal(await localFile.count(),0);
      assert.deepEqual(coreReads,[],"local file and repeat reading are passive and offline");

      await keyboard(model);
      const read=button("Ölçümleri oku");
      await read.waitFor();
      assert.deepEqual(coreReads,[],"opening diagnostics is not a request for Core data");
      await activate(read);
      const measured=page.getByText("Bu kurulumda izlenen yerel sohbet yolu yok.",{exact:true});
      await measured.waitFor();
      await keyboard(model);
      assert.equal(await measured.count(),0);
      await keyboard(model);
      await read.waitFor();
      assert.equal(await measured.count(),0);
      assert.deepEqual(coreReads,["/api/speech/live-diagnostics"],"reopening must not refresh old data");
      const secondRead=page.waitForRequest(request=>new URL(request.url()).pathname==="/api/speech/live-diagnostics");
      await activate(read);
      await secondRead;
      const readingWasAborted=page.waitForEvent("requestfailed",{
        predicate:request=>new URL(request.url()).pathname==="/api/speech/live-diagnostics"
          && request.failure()?.errorText==="net::ERR_ABORTED",
      });
      await keyboard(model);
      await readingWasAborted;
      releaseModel();
      await keyboard(model);
      await read.waitFor();
      assert.equal(await page.getByText(/Model yükleme isteğini onayladı/).count(),0);
      assert.equal(coreReads.length,2,"a canceled optional read does not restart when returning");
      await keyboard(model);

      await activate(ready);
      await page.getByRole("region",{name:"Yerel Türkçe ses üretimi ölçümü",exact:true}).waitFor();
      assert.equal(await button("Türkçe ses üretimini sessizce ölç").isVisible(),true);
      assert.equal(await button("Mikrofonsuz Türkçe tanımayı ölç").isVisible(),true);
      assert.deepEqual(coreReads,["/api/speech/live-diagnostics","/api/speech/live-diagnostics","/api/speech/health"]);
      assert.equal(await composer.isVisible(),false);
      for (const name of names) assert.equal(optional().filter(path=>path.includes("/"+name+"-")).length,1);
      assert.deepEqual(wrong,[]);
      console.log(`PASS ${width}: quiet-home defers local voice diagnostics, preserves disclosure/focus, no real device or automatic data request`);
    } finally {releaseComparison(); releaseModel(); await page.close();}
  }
} finally {await browser.close();}
