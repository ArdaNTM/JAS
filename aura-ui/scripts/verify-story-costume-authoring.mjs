/** Browser acceptance for the real AURA studio on a loopback production preview. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Use a loopback local build.");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),
  args:runtime?.args.filter(arg=>!["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"].includes(arg)),
  headless:true});
const fixtures=fileURLToPath(new URL("../../core/tests/fixtures/",import.meta.url));
const story=join(fixtures,"son-seferin-isigi.json"), plan=join(fixtures,"son-seferin-kiyafetleri.json");
const evidence=process.env.AURA_EVIDENCE_DIR;
const sha=data=>createHash("sha256").update(data).digest("hex");
if(evidence) await mkdir(evidence,{recursive:true});
try {
  for(const width of [1280,390]) {
    const page=await browser.newPage({viewport:{width,height:900},acceptDownloads:true});
    const errors=[], external=[];
    let coreRequests=0, editorOpen=false;
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin.origin) {external.push(url.href); return route.abort();}
      if(url.pathname==="/api/health") return route.fulfill({json:{status:"ok"}});
      if(url.pathname.startsWith("/api/")) {
        if(editorOpen&&route.request().method()!=="GET") coreRequests++;
        return route.fulfill({status:503,json:{detail:"local UI-only verification"}});
      }
      return route.continue();
    });
    await page.goto(origin.href);
    const studio=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
    if(!await studio.isVisible()) await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
    await studio.click();
    const card=page.getByRole("region",{name:"Öykü kıyafet atölyesi",exact:true});
    const open=card.getByRole("button",{name:"Kıyafet atölyesini aç",exact:true});
    await open.focus(); await page.keyboard.press("Enter");
    editorOpen=true;
    const source=card.locator('input[aria-label="Öykü dosyası seç"]');
    const custom=card.locator('input[aria-label="Kıyafet taslağı aç"]');
    await source.setInputFiles(story);
    await card.getByText("10 karakter düzenlemeye hazır.").waitFor();
    await card.getByRole("button",{name:"Kıyafet planını incele"}).waitFor();
    assert.equal(await card.getByRole("button",{name:"Kıyafet planını incele"}).isDisabled(),true);
    await custom.setInputFiles({name:"yanlis.json",mimeType:"application/json",buffer:Buffer.from('{"surum":1,"\\u0073urum":1}')});
    await card.getByText("Dosyada yinelenen bir alan var.").waitFor();
    await custom.setInputFiles(plan);
    await card.getByText("10/10 karakter düzenlendi", {exact:false}).waitFor();
    await card.getByRole("button",{name:/^İpek Solak/}).click();
    const cut=card.getByLabel("Kıyafet kesimi"), material=card.getByLabel("Kumaş",{exact:true});
    await cut.selectOption("atolye-onlugu");
    await material.selectOption("mumlu-kumas");
    await card.getByLabel("Ana renk", {exact:false}).fill("#315870");
    await card.getByLabel("Ayrıntı rengi", {exact:false}).fill("#315870");
    await card.getByRole("button",{name:"Kıyafet planını incele"}).click();
    await card.getByText("Görünür bir dikiş için ana ve ayrıntı renklerini birbirinden ayır.").waitFor();
    await card.getByRole("button",{name:"Geri al",exact:true}).click();
    await card.getByRole("button",{name:"Yinele",exact:true}).click();
    await card.getByLabel("Ayrıntı rengi", {exact:false}).fill("#f5d761");
    await card.getByLabel("Dikiş",{exact:true}).selectOption("cift-dikis");
    await card.getByRole("button",{name:"Kıyafet planını incele"}).click();
    const confirmed=card.getByRole("button",{name:"İncelenen kıyafet planını indir"});
    const report=card.locator('[data-aura-receipt="costume"]');
    await report.waitFor();
    assert.equal(await card.locator('[data-aura-receipt="story"]').textContent(),sha(await readFile(story)));
    const grab=page.waitForEvent("download");
    await confirmed.click();
    const dl=await grab;
    assert.equal(dl.suggestedFilename(),"oyku-kiyafetleri.json");
    const bytes=await readFile(await dl.path()), exported=JSON.parse(bytes);
    assert.equal(exported.kiyafetler.length,10);
    assert.equal(await report.textContent(),sha(bytes));
    assert.deepEqual(exported.kiyafetler.find(item=>item.karakter==="ipek"),{
      karakter:"ipek",kiyafet:"atolye-onlugu",kumas:"mumlu-kumas",ana_renk:"#315870",ayrinti_rengi:"#F5D761",desen:"cift-dikis",
    });
    assert.equal(await card.locator(".aura-costume").evaluate(el=>el.clientWidth+1>=el.scrollWidth),true);
    if(evidence) {
      await dl.saveAs(join(evidence,"kiyafet-tarayici-"+width+".json"));
      await card.locator(".aura-costume-detail").screenshot({path:join(evidence,"kiyafet-duzenleyici-"+width+".png")});
    }
    await material.selectOption("kece");
    assert.equal(await confirmed.isDisabled(),true);
    assert.equal(await report.count(),0);
    await card.getByRole("button",{name:"Kıyafet atölyesini kapat"}).click();
    await open.click();
    assert.equal(await card.getByText("Henüz öykü seçilmedi.").isVisible(),true);
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    assert.equal(coreRequests,0);
    console.log("PASS",width,"full-cast authoring, duplicate/contrast guards, undo/redo, immutable dual SHA export, no local Core mutation/network, close/reset");
    await page.close();
  }
} finally { await browser.close(); }
