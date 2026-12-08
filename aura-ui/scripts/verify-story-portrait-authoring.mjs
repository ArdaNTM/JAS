/** Browser acceptance for the real AURA studio on a loopback production preview. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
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
const story=join(fixtures,"son-seferin-isigi.json"), plan=join(fixtures,"son-seferin-portreleri.json"), craft=join(fixtures,"son-seferin-sac-isciligi.json");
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
    if(!await studio.isVisible())await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
    await studio.click();
    const card=page.getByRole("region",{name:"Öykü portre atölyesi",exact:true});
    const open=card.getByRole("button",{name:"Portre atölyesini aç",exact:true});
    await open.focus();await page.keyboard.press("Enter");
    editorOpen=true;
    const source=card.locator('input[aria-label="Portre öyküsü dosyası seç"]');
    const custom=card.locator('input[aria-label="Portre taslağı aç"]');
    await source.setInputFiles(story);
    await card.getByText("10 öykü karakteri bulundu.").waitFor();
    const review=card.getByRole("button",{name:"Portre planını incele"});
    const save=card.getByRole("button",{name:"İncelenen portre planını indir"});
    assert.equal(await review.isDisabled(),true);
    await custom.setInputFiles({name:"yinelenen.json",mimeType:"application/json",buffer:Buffer.from('{"surum":2,"\u0073urum":2}')});
    await card.getByText("Dosyada yinelenen bir alan var.").waitFor();
    const legacy=JSON.parse(await readFile(plan,"utf8"));
    await custom.setInputFiles(plan);
    await card.getByText(/Sürüm 1, temel portre/).waitFor();
    assert.equal(await card.getByLabel("Saç dokusu",{exact:true}).count(),0);
    assert.equal(await card.getByRole("checkbox",{name:"Ayrıntılı iris üretim seçeneği"}).count(),0);
    const gaze=card.getByRole("checkbox",{name:"Düzenlenebilir yatay bakış"});
    const gazeOptions=card.getByLabel("Yerel üretim için bakış seçenekleri");
    assert.equal(await gaze.count(),1);
    assert.equal(await gaze.isChecked(),false);
    const migration=card.getByRole("button",{name:"Ayrıntılı saç planına geçir"});
    await migration.click();
    const prompt=card.getByRole("group",{name:"Sürüm geçişi onayı"});
    await prompt.getByText(/Bu taslaktaki 10 portreye/).waitFor();
    await prompt.getByRole("button",{name:"Vazgeç",exact:true}).click();
    assert.equal(await card.getByLabel("Saç dokusu",{exact:true}).count(),0);
    await migration.click();
    await prompt.getByRole("button",{name:"Sürüm 2 taslağına geç"}).click();
    await card.getByText(/Sürüm 2, ayrıntılı saç/).waitFor();
    assert.equal(await card.getByLabel("Saç dokusu",{exact:true}).inputValue(),"duz");
    await card.getByRole("button",{name:"Geri al",exact:true}).click();
    await card.getByText(/Sürüm 1, temel portre/).waitFor();
    await review.click();
    const report=card.locator('[data-portrait="plan"]');
    await report.waitFor();
    const oldGrab=page.waitForEvent("download");
    await save.click();
    const old=await oldGrab;
    const oldBytes=await readFile(await old.path());
    assert.equal(JSON.parse(oldBytes).surum,1);
    assert.deepEqual(JSON.parse(oldBytes).portreler,legacy.portreler);

    const earlier=JSON.parse(await readFile(craft,"utf8"));
    const unknown={...earlier,portreler:[{...earlier.portreler[0],karakter:"olmayan"}]};
    await custom.setInputFiles({name:"yabanci.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(unknown))});
    await card.getByText("Her portre öyküde bulunan farklı bir karaktere ait olmalı.").waitFor();
    assert.equal(await save.isDisabled(),true);
    await custom.setInputFiles(craft);
    await card.getByText(/3\/10 portre · Sürüm 2/).waitFor();
    await card.getByLabel("Öykü karakteri",{exact:true}).selectOption("jale");
    const shape=card.getByLabel("Saç dokusu",{exact:true});
    assert.equal(await shape.inputValue(),"dalgali");
    await shape.selectOption("kivircik");
    await card.getByLabel("Saç ayrımı",{exact:true}).selectOption("sol");
    await card.getByLabel("Saç hacmi",{exact:true}).selectOption("125");
    await card.getByLabel("Saç rengi",{exact:true}).fill("#315870");
    await card.getByLabel("İris rengi",{exact:true}).fill("#ffffff");
    await review.click();
    await card.getByText("İris için daha koyu bir renk seç; göz bebeği belirgin kalmalı.").waitFor();
    await card.getByRole("button",{name:"Geri al",exact:true}).click();
    await card.getByRole("button",{name:"Yinele",exact:true}).click();
    assert.equal(await card.getByLabel("İris rengi",{exact:true}).inputValue(),"#ffffff");
    await card.getByLabel("İris rengi",{exact:true}).fill("#557168");
    await review.click();
    await report.waitFor();
    const originalHash=await report.textContent();
    const irisChoice=card.getByRole("checkbox",{name:"Ayrıntılı iris üretim seçeneği"});
    const options=card.getByLabel("Yerel üretim için iris seçenekleri");
    assert.equal(await irisChoice.isChecked(),false);
    assert.equal(await options.count(),0);
    await irisChoice.check();
    assert.equal(await save.isDisabled(),true);
    await card.getByRole("button",{name:"Geri al",exact:true}).click();
    assert.equal(await irisChoice.isChecked(),false);
    await card.getByRole("button",{name:"Yinele",exact:true}).click();
    assert.equal(await irisChoice.isChecked(),true);
    await card.getByLabel("Öykü karakteri",{exact:true}).selectOption("ipek");
    assert.equal(await irisChoice.isChecked(),false);
    await irisChoice.check();
    await card.getByLabel("Öykü karakteri",{exact:true}).selectOption("jale");
    assert.equal(await irisChoice.isChecked(),true);
    await review.click();
    await options.waitFor();
    assert.equal(await options.inputValue(),"--ayrintili-iris ipek --ayrintili-iris jale");
    assert.equal(await options.getAttribute("readonly"),"");
    assert.equal(await report.textContent(),originalHash);
    // Reapprove actual optional gaze independently; Jale will exercise
    // mode with ordinary iris and Ipek both native features.
    await irisChoice.uncheck();
    await gaze.check();
    assert.equal(await save.isDisabled(),true);
    await card.getByRole("button",{name:"Geri al",exact:true}).click();
    assert.equal(await gaze.isChecked(),false);
    assert.equal(await irisChoice.isChecked(),false);
    await card.getByRole("button",{name:"Yinele",exact:true}).click();
    assert.equal(await gaze.isChecked(),true);
    await card.getByLabel("Öykü karakteri",{exact:true}).selectOption("ipek");
    assert.equal(await gaze.isChecked(),false);
    assert.equal(await irisChoice.isChecked(),true);
    await gaze.check();
    await card.getByLabel("Öykü karakteri",{exact:true}).selectOption("jale");
    assert.equal(await gaze.isChecked(),true);
    await review.click();
    await gazeOptions.waitFor();
    assert.equal(await options.inputValue(),"--ayrintili-iris ipek");
    assert.equal(await gazeOptions.inputValue(),"--bakis ipek --bakis jale");
    assert.equal(await gazeOptions.getAttribute("readonly"),"");
    assert.equal(await report.textContent(),originalHash);
    assert.equal(await card.locator('[data-portrait="story"]').textContent(),sha(await readFile(story)));
    const grab=page.waitForEvent("download");
    await save.click();
    const dl=await grab;
    assert.equal(dl.suggestedFilename(),"oyku-portreleri.json");
    const bytes=await readFile(await dl.path()), exported=JSON.parse(bytes);
    assert.equal(await report.textContent(),sha(bytes));
    assert.equal(exported.surum,2);
    assert.equal(exported.portreler.length,3);
    const jale=exported.portreler.find(item=>item.karakter==="jale");
    assert.deepEqual(jale,{...earlier.portreler.find(item=>item.karakter==="jale"),sac_dokusu:"kivircik",sac_ayrimi:"sol",sac_hacmi:125,
      sac_rengi:"#315870",iris_rengi:"#557168"});
    for(const id of ["ipek","su"])assert.deepEqual(exported.portreler.find(item=>item.karakter===id),earlier.portreler.find(item=>item.karakter===id));
    assert.equal(await card.locator(".aura-portrait").evaluate(el=>el.clientWidth+1>=el.scrollWidth),true);
    if(evidence){
      await dl.saveAs(join(evidence,"portre-tarayici-"+width+".json"));
      await writeFile(join(evidence,"iris-secenekleri-"+width+".json"),JSON.stringify((await options.inputValue()).split(" "))+"\n");
      await writeFile(join(evidence,"bakis-secenekleri-"+width+".json"),JSON.stringify((await gazeOptions.inputValue()).split(" "))+"\n");
      await card.getByRole("region",{name:"Seçilen karakterin portresi"}).screenshot({path:join(evidence,"portre-duzenleyici-"+width+".png")});
    }
    await card.getByRole("button",{name:"Bu portreyi taslaktan kaldır",exact:true}).click();
    await review.click();
    await options.waitFor();
    assert.equal(await options.inputValue(),"--ayrintili-iris ipek");
    assert.equal(await gazeOptions.inputValue(),"--bakis ipek");
    await card.getByRole("button",{name:"Geri al",exact:true}).click();
    assert.equal(await gaze.isChecked(),true);
    assert.equal(await irisChoice.isChecked(),false);
    await shape.selectOption("duz");
    assert.equal(await save.isDisabled(),true);
    assert.equal(await options.count(),0);
    assert.equal(await gazeOptions.count(),0);
    assert.equal(await report.count(),0);

    // Reopening exported JSON must not silently restore separately reviewed
    // renderer flags. The previous draft can be restored by explicit undo.
    await custom.setInputFiles({name:"yeniden-acilan-portre.json",mimeType:"application/json",buffer:bytes});
    await card.getByText("Portre taslağı açıldı. İndirmeden önce tekrar incele.").waitFor();
    await card.getByLabel("Öykü karakteri",{exact:true}).selectOption("ipek");
    assert.equal(await gaze.isChecked(),false);
    assert.equal(await irisChoice.isChecked(),false);
    await card.getByLabel("Öykü karakteri",{exact:true}).selectOption("jale");
    assert.equal(await gaze.isChecked(),false);
    await review.click();
    await report.waitFor();
    assert.equal(await report.textContent(),originalHash);
    assert.equal(await options.count(),0);
    assert.equal(await gazeOptions.count(),0);
    await card.getByRole("button",{name:"Geri al",exact:true}).click();
    assert.equal(await gaze.isChecked(),true);
    assert.equal(await save.isDisabled(),true,"an undone flag choice still requires fresh review");
    await review.click();
    await gazeOptions.waitFor();
    assert.equal(await gazeOptions.inputValue(),"--bakis ipek --bakis jale");

    await card.getByRole("button",{name:"Portre atölyesini kapat"}).click();
    await open.click();
    assert.equal(await card.getByText("Henüz öykü seçilmedi.").isVisible(),true);
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    assert.equal(coreRequests,0);
    console.log("PASS",width,"v1/v2, consented migration/undo, strict actors/iris, exact local export, no network/activation");
    await page.close();
  }
} finally { await browser.close(); }
