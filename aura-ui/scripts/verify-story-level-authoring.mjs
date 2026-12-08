/** Run against local packaged AURA; optional evidence carries the exact edited draft. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const {chromium}=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(origin.protocol!=="http:"||origin.hostname!=="127.0.0.1")throw Error("Use a local loopback AURA build.");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),
  args:runtime?.args.filter(arg=>!["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"].includes(arg)),
  headless:true});
const fixtures=fileURLToPath(new URL("../../core/tests/fixtures/",import.meta.url));
const draft=join(fixtures,"son-sefer-yuruyus-mekani.json"), story=join(fixtures,"son-seferin-isigi.json");
const evidence=process.env.AURA_EVIDENCE_DIR;
const sha=data=>createHash("sha256").update(data).digest("hex");
if(evidence)await mkdir(evidence,{recursive:true});
try{
  for(const width of [1280,390]){
    const page=await browser.newPage({viewport:{width,height:900},acceptDownloads:true});
    const errors=[], external=[];
    let writes=0, open=false;
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin!==origin.origin){external.push(url.href);return route.abort();}
      if(url.pathname==="/api/health")return route.fulfill({json:{status:"ok"}});
      if(url.pathname.startsWith("/api/")){
        if(open&&req.method()!=="GET")writes++;
        return route.fulfill({status:503,json:{detail:"local UI-only verification"}});
      }
      return route.continue();
    });
    await page.goto(origin.href);
    const studio=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
    if(!await studio.isVisible())await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
    await studio.click();
    const card=page.getByRole("region",{name:"Yürünebilir öykü mekânı",exact:true});
    const launch=card.getByRole("button",{name:"Mekân atölyesini aç",exact:true});
    await launch.focus();await page.keyboard.press("Enter");
    open=true;
    const source=card.locator('input[aria-label="Öykü mekânları dosyası seç"]');
    const custom=card.locator('input[aria-label="Mekân taslağı aç"]');
    await source.setInputFiles(story);
    await card.getByText("3 öykü mekânı bulundu.").waitFor();
    await custom.setInputFiles({name:"yanlis.json",mimeType:"application/json",buffer:Buffer.from('{"surum":1,"\\u0073urum":1}')});
    await card.getByText("Dosyada yinelenen bir alan var.").waitFor();
    await custom.setInputFiles(draft);
    await card.getByText("5/16 oda", {exact:false}).waitFor();
    const widthInput=card.getByRole("spinbutton",{name:"maket geçit genişliği"});
    await widthInput.fill("104");await widthInput.press("Tab");
    assert.equal(await widthInput.inputValue(),"104");
    const grid=card.getByRole("group",{name:"Oda yerleşimi"});
    assert.equal(await grid.locator('button[tabindex="0"]').count(),1);
    await grid.getByRole("button",{name:/^tohumluk ·/}).focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute("aria-label")),"Sütun 3, satır 1, boş");
    await page.keyboard.press("Enter");
    await card.getByRole("combobox",{name:"Öykü mekânı",exact:true}).selectOption("cati");
    await card.getByRole("combobox",{name:"Zemin",exact:true}).selectOption("seramik");
    await card.getByRole("button",{name:"Bu hücreye oda ekle"}).click();
    await card.getByRole("button",{name:"Varış yap"}).click();
    const review=card.getByRole("button",{name:"Mekân planını incele"});
    await review.click();
    await card.getByText("Başlangıçtan bütün odalara yürünebilir bir geçit zinciri olmalı.").waitFor();
    await card.getByRole("button",{name:"tohumluk geçidini aç"}).click();
    const latest=card.getByRole("spinbutton",{name:"tohumluk geçit genişliği"});
    await latest.fill("120");await latest.press("Tab");
    await card.getByRole("button",{name:"Geri al",exact:true}).click();
    assert.equal(await latest.inputValue(),"115");
    await card.getByRole("button",{name:"Yinele",exact:true}).click();
    assert.equal(await latest.inputValue(),"120");
    await review.click();
    const digest=card.locator('[data-level="plan"]');
    await digest.waitFor();
    assert.equal(await card.locator('[data-level="story"]').textContent(),sha(await readFile(story)));
    const grab=page.waitForEvent("download");
    const save=card.getByRole("button",{name:"İncelenen mekânı indir"});
    await save.click();
    const file=await grab;
    assert.equal(file.suggestedFilename(),"oyku-mekani.json");
    const bytes=await readFile(await file.path()), plan=JSON.parse(bytes);
    assert.equal(await digest.textContent(),sha(bytes));
    assert.deepEqual(plan.odalar.find(r=>r.id==="oda-1"),{id:"oda-1",mekan:"cati",x:3,y:1,zemin:"seramik"});
    assert.equal(plan.odalar.length,6);
    assert.equal(plan.gecitler.length,5);
    assert.equal(plan.gecitler.find(d=>d.a==="giris"&&d.b==="maket").genislik_cm,104);
    assert.equal(plan.varis,"oda-1");
    assert.equal(await card.locator(".aura-level").evaluate(el=>el.clientWidth+1>=el.scrollWidth),true);
    if(evidence){
      await file.saveAs(join(evidence,"mekan-tarayici-"+width+".json"));
      await card.locator(".aura-level-board").screenshot({path:join(evidence,"mekan-yerlesimi-"+width+".png")});
    }
    const dress=card.getByRole("region",{name:"Oda döşeme atölyesi"});
    await dress.getByRole("button",{name:"Döşeme atölyesini aç"}).click();
    const imported=join(fixtures,"son-sefer-yuruyus-doseme.json");
    const picker=dress.locator('input[aria-label="Döşeme dosyası aç"]');
    await picker.setInputFiles(imported);
    await dress.getByText("Döşeme başka bir mekân dosyasına bağlı.").waitFor();
    const linked={...JSON.parse(await readFile(imported,"utf8")),mekan_sha256:sha(bytes)};
    const edited=JSON.stringify(linked);
    await picker.setInputFiles({name:"yinelenen.json",mimeType:"application/json",buffer:Buffer.from(edited.replace('"surum":1','"surum":1,"surum":1'))});
    await dress.getByText("Dosyada yinelenen bir alan var.").waitFor();
    await picker.setInputFiles({name:"bagli.json",mimeType:"application/json",buffer:Buffer.from(edited)});
    await dress.getByText("6 eşya · 4 ışık").waitFor();
    await dress.getByLabel("Köşe",{exact:true}).selectOption("guneybati");
    await dress.getByLabel("Yüzey",{exact:true}).selectOption("boyalimetal");
    await dress.getByLabel("Eşya rengi",{exact:true}).fill("#315870");
    await dress.getByLabel("Ton",{exact:true}).selectOption("serin");
    await dress.getByRole("slider").press("End");
    for(let i=0;i<18;i++)await dress.getByRole("slider").press("ArrowLeft");
    await dress.getByRole("button",{name:"Döşemeyi incele"}).click();
    const dressSave=dress.getByRole("button",{name:"İncelenen döşemeyi indir"});
    const dressReady=page.waitForEvent("download");
    await dressSave.click();
    const dressing=await dressReady;
    const dressingBytes=await readFile(await dressing.path());
    assert.equal(await dress.locator("dd").textContent(),sha(dressingBytes));
    const furnished=JSON.parse(dressingBytes);
    assert.equal(furnished.mekan_sha256,sha(bytes));
    assert.deepEqual(furnished.esya.find(row=>row.oda==="giris"&&row.kose==="guneybati"),
      {oda:"giris",kose:"guneybati",tur:"bank",yon:0,renk:"#315870",yuzey:"boyalimetal"});
    assert.deepEqual(furnished.islar.find(row=>row.oda==="giris"),{oda:"giris",ton:"serin",guc:162});
    if(evidence)await dressing.saveAs(join(evidence,"doseme-tarayici-"+width+".json"));
    await dress.getByRole("slider").press("ArrowLeft");
    assert.equal(await dressSave.isDisabled(),true);
    await latest.fill("121");
    assert.equal(await save.isDisabled(),true);
    assert.equal(await digest.count(),0);
    assert.equal(await dress.count(),0);
    await card.getByRole("button",{name:"Mekân atölyesini kapat"}).click();
    await launch.click();
    assert.equal(await card.getByText("Henüz öykü seçilmedi.").isVisible(),true);
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    assert.equal(writes,0);
    console.log("PASS",width,"keyboard-open, room/door authoring, closed-route rejection, undo/redo, immutable local SHA export and reset");
    await page.close();
  }
} finally {await browser.close();}
