/** Loopback packaged AURA test; PORTRE fixture can be genuine native output or test PNGs. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { makeSheet, names, sha } from "../tests/fixtures/portrait-sheet-files.mjs";

const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Use a loopback production preview.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const executablePath=process.env.AURA_BROWSER_EXECUTABLE;
const browser=await chromium.launch({executablePath,headless:true,args:["--no-sandbox"]});
const storyPath=process.env.AURA_PORTRAIT_SHEET_STORY||
  new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url);
const source=await readFile(storyPath);
const normalActor="ipek", manifestName="aura-portre-inceleme.json";
const selectedNative=process.env.AURA_PORTRAIT_SHEET_FIXTURE;
const files=selectedNative?new Map(await Promise.all(
  [manifestName,...names.map(x=>x[1])].map(async name=>[name,await readFile(join(selectedNative,name))]))):
  makeSheet(source,normalActor).files;
const sourceLabel="Portre öyküsü dosyası seç";
const manifests=files.get(manifestName), expected=sha(manifests);
const actorId=JSON.parse(manifests).kaynak.karakter;
const file=(name,buffer=files.get(name))=>({name,buffer,mimeType:name.endsWith(".png")?"image/png":"application/json"});
const limits=[
  {width:1280,height:850,forcedColors:"none"},
  {width:390,height:900,forcedColors:"active"},
];
try {
  for (const {width,height,forcedColors} of limits){
    const page=await browser.newPage({viewport:{width,height},forcedColors});
    const errors=[],external=[],posts=[];
    page.setDefaultTimeout(7500);
    page.on("pageerror",error=>errors.push(error.message));
    await page.addInitScript(()=>{
      const stats=window.__portraitUrl={made:[],retired:[],delayed:"",continue:null};
      const make=URL.createObjectURL.bind(URL), clear=URL.revokeObjectURL.bind(URL);
      const read=File.prototype.arrayBuffer;
      URL.createObjectURL=blob=>{
        const url=make(blob);
        if(blob.type==="image/png")stats.made.push(url);
        return url;
      };
      URL.revokeObjectURL=url=>{
        if(stats.made.includes(url))stats.retired.push(url);
        return clear(url);
      };
      File.prototype.arrayBuffer=function(){
        if(this.name!==stats.delayed)return read.call(this);
        stats.delayed="";
        return new Promise(resolve=>{stats.continue=()=>resolve(read.call(this));});
      };
    });
    let started=false;
    await page.route("**/*",route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin!==origin.origin){external.push(url.href);return route.abort();}
      if(!url.pathname.startsWith("/api/"))return route.continue();
      if(started&&req.method()!=="GET")posts.push(req.method()+" "+url.pathname);
      if(url.pathname==="/api/health")return route.fulfill({json:{status:"ok"}});
      return route.fulfill({status:503,json:{detail:"local UI-only verification"}});
    });
    try {
      await page.goto(origin.href);
      const visual=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
      if(!await visual.isVisible())await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
      await visual.click();
      const studio=page.getByRole("region",{name:"Öykü portre atölyesi",exact:true});
      await studio.getByRole("button",{name:"Portre atölyesini aç",exact:true}).press("Enter");
      const sourceControl=studio.getByLabel(sourceLabel,{exact:true});
      await sourceControl.setInputFiles(file("oyku.json",source));
      const picker=studio.getByRole("combobox",{name:"Öykü karakteri",exact:true});
      await picker.selectOption(actorId);
      started=true;
      const panel=studio.getByRole("region",{name:"Kaydedilmiş portre kareleri",exact:true});
      const show=panel.getByRole("button",{name:"Kaydedilmiş kareleri incele",exact:true});
      await show.click();
      const manifest=panel.getByLabel("Yerel portre teslim makbuzu",{exact:true});
      const approval=panel.getByLabel("Yerel üretimden not aldığın teslim izi",{exact:true});
      const verify=panel.getByRole("button",{name:"Portre teslim izini denetle",exact:true});
      const angle=(side)=>panel.getByRole("combobox",{name:side+" açısı",exact:true});
      const png=(side)=>panel.getByLabel(side+" PNG dosyası",{exact:true});
      assert.equal(await verify.isDisabled(),true);
      await manifest.setInputFiles(file(manifestName));
      assert.equal(await verify.isDisabled(),true);
      await approval.fill("f".repeat(64));
      await verify.click();
      await panel.getByRole("alert").getByText("Seçilen portre makbuzu not aldığın teslim iziyle eşleşmiyor.",{exact:true}).waitFor();
      assert.equal(await angle("Birinci kare").count(),0);
      await approval.fill(expected);
      await verify.press("Enter");
      await panel.getByRole("status").getByText("Teslim izi seçili öyküye ve karaktere ait. Her PNG dosyasını ayrı seç.",{exact:true}).waitFor();
      assert.equal(await angle("Birinci kare").locator('option[value="on-bicim"]').evaluate(option=>option.disabled),true);
      assert.equal(await angle("İkinci kare").locator('option[value="on"]').evaluate(option=>option.disabled),true);
      await png("Birinci kare").setInputFiles(file("01-on.png"));
      await png("İkinci kare").setInputFiles(file("06-on-bicim.png"));
      const portrait1=panel.getByRole("img",{name:"Önden · ten ve ışık",exact:true});
      const portrait2=panel.getByRole("img",{name:"Önden · biçim ışığı",exact:true});
      await portrait1.waitFor();await portrait2.waitFor();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll(".story-portrait-sheet img"))
        .filter(node=>node.complete&&node.naturalWidth===320&&node.naturalHeight===320).length===2);
      const grid=panel.locator(".story-portrait-sheet-compare");
      assert.equal(await grid.evaluate(node=>node.scrollWidth<=node.clientWidth+2),true);
      const before=await portrait1.getAttribute("src");
      const still=await portrait2.getAttribute("src");
      await angle("Birinci kare").selectOption("sol-profil");
      assert.equal(await portrait1.count(),0);
      assert.equal(await portrait2.getAttribute("src"),still);
      assert.ok(await page.evaluate(url=>window.__portraitUrl.retired.includes(url),before));
      await png("Birinci kare").setInputFiles(file("01-on.png"));
      await panel.getByRole("alert").getByText("Yalnız 04-sol-profil.png dosyasını seç.",{exact:true}).waitFor();
      assert.equal(await panel.getByRole("img",{name:"Sol profil",exact:true}).count(),0);
      await page.evaluate(()=>{window.__portraitUrl.delayed="04-sol-profil.png";});
      await png("Birinci kare").setInputFiles(file("04-sol-profil.png"));
      await page.waitForFunction(()=>Boolean(window.__portraitUrl.continue));
      await angle("Birinci kare").selectOption("sag-profil");
      await page.evaluate(()=>window.__portraitUrl.continue());
      await png("Birinci kare").setInputFiles(file("05-sag-profil.png"));
      const profile=panel.getByRole("img",{name:"Sağ profil",exact:true});
      await profile.waitFor();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll(".story-portrait-sheet img"))
        .filter(node=>node.complete&&node.naturalWidth===320).length===2);
      assert.equal(await panel.getByRole("img",{name:"Sol profil",exact:true}).count(),0);
      const latest=await profile.getAttribute("src");
      const other=await picker.locator("option").evaluateAll((choices,id)=>choices.find(item=>item.value!==id).value,actorId);
      await picker.selectOption(other);
      assert.equal(await panel.getByRole("img").count(),0);
      assert.ok(await page.evaluate(urls=>urls.every(url=>window.__portraitUrl.retired.includes(url)),[latest,still]));
      await show.click();
      await manifest.setInputFiles(file(manifestName));
      await approval.fill(expected);
      await verify.click();
      await panel.getByRole("alert").getByText("Portre makbuzu seçili öykü ve karakterle eşleşmiyor.",{exact:true}).waitFor();
      await picker.selectOption(actorId);
      await show.click();
      await manifest.setInputFiles(file(manifestName));
      await approval.fill(expected);
      await verify.click();
      await angle("Birinci kare").waitFor();
      await png("Birinci kare").setInputFiles(file("01-on.png"));
      await portrait1.waitFor();
      const final=await portrait1.getAttribute("src");
      await panel.getByRole("button",{name:"Kare incelemesini kapat",exact:true}).click();
      assert.ok(await page.evaluate(url=>window.__portraitUrl.retired.includes(url),final));
      assert.deepEqual(posts,[]);
      assert.deepEqual(external,[]);
      assert.deepEqual(errors,[]);
      console.log(`PASS ${width}: ${selectedNative?"native Blender":"test PNG"} portrait sheets, verified pixels and cleanup; no outbound calls.`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
