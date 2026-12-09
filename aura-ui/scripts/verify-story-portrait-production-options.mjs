/** Browser checks authoring seed isolation and all preparation paths before any Core approval is requested. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const origin=new URL(process.env.AURA_PREVIEW_URL);
assert.equal(origin.protocol,"http:");
assert.equal(origin.hostname,"127.0.0.1");
const { chromium }=await import(pathToFileURL(process.env.AURA_BROWSER_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});
const story=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
const draft=JSON.parse(await readFile(new URL("../../core/tests/fixtures/son-seferin-portreleri.json",import.meta.url)));
const edition=Buffer.from(JSON.stringify({surum:2,portreler:draft.portreler.map(row=>({...row,sac_dokusu:"duz",sac_ayrimi:"orta",sac_hacmi:105}))}));
const payload=(name,buffer)=>({name,buffer,mimeType:"application/json"});
try {
  for(const width of [390,1280]){
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:"block",hasTouch:width===390,
      forcedColors:width===390?"active":"none",reducedMotion:"reduce"});
    try {
      const page=await context.newPage();
      const writes=[],external=[],errors=[];
      page.setDefaultTimeout(7500);
      page.on("pageerror",error=>errors.push(error.message));
      await page.addInitScript(()=>{
        navigator.mediaDevices.getUserMedia=()=>{throw Error("No hardware in the options editor test");};
        navigator.mediaDevices.getDisplayMedia=()=>{throw Error("No display capture in the options editor test");};
      });
      await page.route("**/*",route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.origin!==origin.origin){external.push(url.href);return route.abort();}
        if(!["GET","HEAD"].includes(request.method()))writes.push(url.pathname);
        if(url.pathname==="/api/health")return route.fulfill({json:{status:"ok"}});
        if(url.pathname.startsWith("/api/"))return route.fulfill({status:503,json:{detail:"local UI-only verification"}});
        return route.continue();
      });
      await page.goto(origin.href,{waitUntil:"domcontentloaded"});
      await page.getByRole("button",{name:"AURA kısayolları",exact:true}).click();
      const images=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
      if(!await images.isVisible()){
        const dismiss=page.getByRole("button",{name:"Kısayolları kapat",exact:true});
        if(await dismiss.isVisible())await dismiss.press("Enter");
        await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).press("Enter");
      }
      await images.click();
      const studio=page.getByRole("region",{name:"Öykü portre atölyesi",exact:true});
      await studio.getByRole("button",{name:"Portre atölyesini aç",exact:true}).click();
      await studio.getByLabel("Portre öyküsü dosyası seç",{exact:true}).setInputFiles(payload("oyku.json",story));
      await studio.getByRole("status").getByText(/öykü karakteri bulundu/u).waitFor();
      await studio.getByLabel("Portre taslağı aç",{exact:true}).setInputFiles(payload("portre.json",edition));
      await studio.getByRole("status").getByText(/Portre taslağı açıldı/u).waitFor();

      const actor=studio.getByRole("combobox",{name:"Öykü karakteri",exact:true});
      const selected=studio.getByRole("region",{name:"Seçilen karakterin portresi",exact:true});
      const brows=selected.getByRole("checkbox",{name:"Düzenlenebilir kaş mimikleri",exact:true});
      const lids=selected.getByRole("checkbox",{name:"Düzenlenebilir göz açıklığı",exact:true});
      await actor.selectOption("jale");
      await brows.check();
      await actor.selectOption("ipek");
      await lids.check();
      await actor.selectOption("jale");
      await studio.getByRole("button",{name:"Portre planını incele",exact:true}).click();
      const production=studio.getByRole("region",{name:"İzinli yerel portre üretimi",exact:true});
      const expand=production.getByRole("button",{name:"İzinli üretim seçimini aç",exact:true});
      await expand.click();
      const choices=production.getByRole("group",{name:"Bu portre için üretim ayrıntıları",exact:true});
      const choose=option=>choices.getByRole("checkbox",{name:option,exact:true});
      const explicit=production.getByRole("radio",{name:"Ayrıntıları tek tek seç",exact:true});
      const legacy=production.getByRole("radio",{name:"Önceki sabit tarifi kullan",exact:true});
      const output=production.getByLabel(/Yerel çıktı klasörünün kısa adı/u);
      const prepare=production.getByRole("button",{name:"Yalnız seçili portreyi üretim için incele",exact:true});
      const change=production.getByRole("button",{name:"Üretim ayrıntılarını değiştir",exact:true});
      const state=production.getByRole("region",{name:"İzin bekleyen üretim seçimi",exact:true});
      const submit=production.getByRole("button",{name:"Ayrı yetkili inceleme iste",exact:true});
      assert.equal(await explicit.isChecked(),true);
      assert.equal(await choose("Kaş mimikleri").isChecked(),true);
      for(const unseeded of ["Ayrıntılı iris","Yatay bakış","Göz açıklığı","Yüz işçiliği"]){
        assert.equal(await choose(unseeded).isChecked(),false);
      }
      await choices.getByText(/Yüz işçiliği de seçilirse kaşlar o yüze uyarlanır/u).waitFor();
      await choose("Yüz işçiliği").check();
      await output.fill("jale-aktarim");
      await prepare.press("Enter");
      await state.getByText("Kaş mimikleri, Yüz işçiliği",{exact:true}).waitFor();
      assert.equal(await choose("Kaş mimikleri").isDisabled(),true);
      assert.equal(await explicit.isDisabled(),true);
      assert.equal(await submit.isEnabled(),true);
      assert.deepEqual(writes,[]);

      await change.press("Enter");
      await state.waitFor({state:"detached"});
      await page.waitForFunction(()=>document.activeElement?.textContent===" Ayrıntıları tek tek seç"||
        document.activeElement?.closest("label")?.textContent?.trim()==="Ayrıntıları tek tek seç");
      assert.equal(await output.inputValue(),"jale-aktarim");
      assert.equal(await choose("Kaş mimikleri").isChecked(),true);
      assert.equal(await choose("Yüz işçiliği").isChecked(),true);
      await legacy.check();
      assert.equal(await choices.count(),0);
      await prepare.press("Enter");
      await state.getByText("Önceki sabit üretim tarifi",{exact:true}).waitFor();
      await change.press("Enter");
      await explicit.check();
      await choose("Kaş mimikleri").uncheck();await choose("Yüz işçiliği").uncheck();
      await prepare.press("Enter");
      await state.getByText("Temel portre, ek ayrıntı yok",{exact:true}).waitFor();
      assert.deepEqual(writes,[]);

      await actor.selectOption("ipek");
      await expand.click();
      assert.equal(await explicit.isChecked(),true);
      assert.equal(await choose("Göz açıklığı").isChecked(),true);
      assert.equal(await choose("Kaş mimikleri").isChecked(),false);
      assert.equal(await state.count(),0);
      assert.equal(await output.inputValue(),"");
      await actor.selectOption("jale");
      await expand.click();
      assert.equal(await choose("Kaş mimikleri").isChecked(),true,"request-only edits never update authoring choices");
      assert.equal(await choose("Yüz işçiliği").isChecked(),false);
      assert.equal(await choose("Göz açıklığı").isChecked(),false);
      assert.equal(await state.count(),0);
      assert.ok(await production.evaluate(node=>node.scrollWidth<=node.clientWidth+2));
      assert.deepEqual([errors,external,writes],[[],[],[]]);
      console.log(`PASS ${width}: real portrait editor seeds each actor separately; edits, legacy and basic preview are local, focus restored, no request.`);
    } finally {await context.close();}
  }
} finally {await browser.close();}
