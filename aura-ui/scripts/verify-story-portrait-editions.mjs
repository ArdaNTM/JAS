/** Two genuine native Blender exports, picked by hand in the built local AURA application. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sha } from "../tests/fixtures/portrait-sheet-files.mjs";

const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(origin.protocol!=="http:"||origin.hostname!=="127.0.0.1") throw Error("Use a loopback production preview.");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,headless:true,args:["--no-sandbox"]});
const source=await readFile(process.env.AURA_PORTRAIT_SHEET_STORY||
  new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
const manifestName="aura-portre-inceleme.json";
const front="01-on.png", profile="04-sol-profil.png";
const dirs={before:process.env.AURA_PORTRAIT_BEFORE_FIXTURE, after:process.env.AURA_PORTRAIT_AFTER_FIXTURE};
assert.ok(dirs.before&&dirs.after&&dirs.before!==dirs.after,"Two distinct actual Blender output folders are required.");
const editions={};
for(const [key,folder] of Object.entries(dirs)){
  const [receipt,first,side]=await Promise.all([manifestName,front,profile].map(file=>readFile(join(folder,file))));
  editions[key]={receipt,digest:sha(receipt),meta:JSON.parse(receipt),first,side};
}
assert.equal(editions.before.meta.kaynak.oyku_sha256,sha(source));
assert.deepEqual([editions.before.meta.kaynak.karakter,editions.before.meta.kaynak.oyku_sha256],
  [editions.after.meta.kaynak.karakter,editions.after.meta.kaynak.oyku_sha256]);
assert.notEqual(editions.before.meta.kaynak.glb_sha256,editions.after.meta.kaynak.glb_sha256);
assert.notEqual(sha(editions.before.first),sha(editions.after.first));
assert.notEqual(sha(editions.before.side),sha(editions.after.side));
const actor=editions.before.meta.kaynak.karakter;
const calibrationName="aura-portre-cifti.json";
const calibration=process.env.AURA_PORTRAIT_CALIBRATION_FIXTURE ?
  await readFile(process.env.AURA_PORTRAIT_CALIBRATION_FIXTURE):null;
if (calibration) {
  const value=JSON.parse(calibration);
  assert.equal(value.karakter,actor);
  assert.equal(value.oyku_sha256,sha(source));
  assert.equal(value.once.makbuz_sha256,editions.before.digest);
  assert.equal(value.sonra.makbuz_sha256,editions.after.digest);
}

const file=(name,buffer)=>({name,buffer,mimeType:name.endsWith(".png")?"image/png":"application/json"});
const dimensions=()=>Array.from(document.querySelectorAll(".story-portrait-sheet img"))
  .filter(node=>node.complete&&node.naturalWidth===320&&node.naturalHeight===320).length===2;
const scopes=[{width:1280,forcedColors:"none"},{width:390,forcedColors:"active"}];

async function paintedSplit(stage, comparison) {
  const slider=comparison.getByRole("slider",{name:"Önce karesinin görünen yüzdesi",exact:true});
  await stage.locator("img").nth(1).waitFor();
  await stage.evaluate(node=>Promise.all(Array.from(node.querySelectorAll("img"),img=>img.decode())));
  const grab=async()=>Buffer.from(await stage.screenshot({scale:"css"})).toString("base64");
  await slider.press("End");
  assert.equal(await slider.inputValue(),"100");
  const original=await grab();
  await slider.press("Home");
  assert.equal(await slider.inputValue(),"0");
  const next=await grab();
  const half=comparison.getByRole("button",{name:"Yarı yarıya",exact:true});
  await half.click();
  assert.equal(await slider.inputValue(),"50");
  assert.equal(await half.getAttribute("aria-pressed"),"true");
  const mixed=await grab();
  const proof=await stage.evaluate(async (_,frames)=>{
    const decode=async encoded=>{
      const bytes=Uint8Array.from(atob(encoded),char=>char.charCodeAt(0));
      const image=await createImageBitmap(new Blob([bytes],{type:"image/png"}));
      const canvas=new OffscreenCanvas(image.width,image.height);
      const context=canvas.getContext("2d");
      context.drawImage(image,0,0);
      image.close();
      return context.getImageData(0,0,canvas.width,canvas.height);
    };
    const [before,after,half]=await Promise.all(frames.map(decode));
    const {width,height}=half;
    if ([before,after].some(item=>item.width!==width||item.height!==height)) return null;
    const compare=(x0,x1,expected,other)=>{
      let count=0,same=0,different=0;
      for(let y=Math.floor(height*.09);y<height*.82;y+=3){
        for(let x=Math.floor(width*x0);x<width*x1;x+=3){
          const offset=4*(y*width+x);
          let sameDelta=0,otherDelta=0;
          for(let c=0;c<3;c++){
            sameDelta+=Math.abs(half.data[offset+c]-expected.data[offset+c]);
            otherDelta+=Math.abs(expected.data[offset+c]-other.data[offset+c]);
          }
          count++;
          if(sameDelta<=2)same++;
          if(otherDelta>20)different++;
        }
      }
      return {count,same,different};
    };
    return {width,height,left:compare(.07,.43,before,after),right:compare(.57,.93,after,before)};
  },[original,next,mixed]);
  assert.ok(proof.width<=322&&proof.height<=322&&proof.width>240);
  assert.ok(proof.left.same/proof.left.count>.99);
  assert.ok(proof.right.same/proof.right.count>.99);
  assert.ok(proof.left.different>80&&proof.right.different>80,JSON.stringify(proof));
  console.log("PASS actual A/B pixels",JSON.stringify(proof));
}


try {
  for(const {width,forcedColors} of scopes){
    const page=await browser.newPage({viewport:{width,height:900},forcedColors});
    const errors=[],external=[],posts=[];
    page.setDefaultTimeout(7500);
    page.on("pageerror",error=>errors.push(error.message));
    await page.addInitScript(()=>{
      const stats=window.__beforeAfter={made:[],retired:[],delayed:"",continue:null};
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
      await studio.getByLabel("Portre öyküsü dosyası seç",{exact:true}).setInputFiles(file("oyku.json",source));
      const picker=studio.getByRole("combobox",{name:"Öykü karakteri",exact:true});
      await picker.selectOption(actor);
      started=true;
      const panel=studio.getByRole("region",{name:"Kaydedilmiş portre kareleri",exact:true});
      const show=panel.getByRole("button",{name:"Kaydedilmiş kareleri incele",exact:true});
      await show.click();
      const single=panel.getByRole("radio",{name:"Bir teslimde iki açı",exact:true});
      const double=panel.getByRole("radio",{name:"İki teslimde önce ve sonra",exact:true});
      assert.equal(await single.isChecked(),true);
      await double.check();
      const deliver=panel.getByRole("region",{name:"Önce ve sonra portre teslimleri",exact:true});
      const input=label=>deliver.getByLabel(label+" portre teslim makbuzu",{exact:true});
      const pass=label=>deliver.getByLabel(label+" tesliminin kayıtlı izi",{exact:true});
      const approve=label=>deliver.getByRole("button",{name:label+" teslim izini denetle",exact:true});
      const compare=deliver.getByRole("region",{name:"Aynı açıda önce ve sonra",exact:true});
      const shared=compare.getByRole("combobox",{name:"Ortak karşılaştırma açısı",exact:true});
      const rig=compare.getByRole("region",{name:"Ortak kadraj makbuzu",exact:true});
      const rigAccepted=rig.getByRole("status").getByText("Ortak kadraj makbuzu eşleşiyor.",{exact:true});
      const rigInput=rig.getByLabel("Yerel ortak kadraj makbuzu",{exact:true});
      const rigSha=rig.getByLabel("Ortak kadraj için kayıtlı iz",{exact:true});
      const rigVerify=rig.getByRole("button",{name:"Ortak kadraj izini denetle",exact:true});
      const rigWarning=rig.getByText("Aynı isimli açılar farklı kırpılmış olabilir. Makbuz yoksa ortak kadraj doğrulanmış sayılmaz.",{exact:true});
      const png=label=>compare.getByLabel(label+" PNG dosyası",{exact:true});
      const img=(label,angle)=>compare.getByRole("img",{name:label+" · "+angle,exact:true});
      const record=async(label,edition,digest=editions[edition].digest)=>{
        await input(label).setInputFiles(file(manifestName,editions[edition].receipt));
        await pass(label).fill(digest);
        await approve(label).press("Enter");
      };
      await record("Önce","before");
      await deliver.getByRole("status").getByText("Önce teslimi seçili öykü ve karakterle eşleşiyor.",{exact:true}).waitFor();
      assert.equal(await shared.count(),0);
      assert.equal(await approve("Sonra").isDisabled(),true);
      await record("Sonra","before",editions.after.digest);
      await deliver.getByRole("alert").getByText("Seçilen portre makbuzu not aldığın teslim iziyle eşleşmiyor.",{exact:true}).waitFor();
      await record("Sonra","before");
      await deliver.getByRole("alert").getByText("Önce ve sonra için aynı üretimin kopyasını değil, iki ayrı portre üretimini seç.",{exact:true}).waitFor();
      assert.equal(await shared.count(),0);
      await record("Sonra","after");
      await shared.waitFor();
      await rigWarning.waitFor();
      assert.equal(await rigAccepted.count(),0);
      assert.equal(await shared.inputValue(),"on");
      assert.equal(await shared.locator("option").count(),6);
      const openWipe=compare.getByRole("button",{name:"İki kareyi tek çerçevede karşılaştır",exact:true});
      const closeWipe=compare.getByRole("button",{name:"Tek çerçeveyi kapat",exact:true});
      const wipe=compare.getByRole("region",{name:"Tek çerçevede portre farkı",exact:true});
      assert.equal(await openWipe.isDisabled(),true);
      await png("Önce").setInputFiles(file(front,editions.before.first));
      await png("Sonra").setInputFiles(file(front,editions.before.first));
      await compare.getByRole("alert").waitFor();
      assert.equal(await img("Sonra","Önden · ten ve ışık").count(),0);
      await png("Sonra").setInputFiles(file(front,editions.after.first));
      await page.waitForFunction(dimensions);
      const frontUrls=await Promise.all(["Önce","Sonra"].map(label=>img(label,"Önden · ten ve ışık").getAttribute("src")));
      const imageCount=await page.evaluate(()=>window.__beforeAfter.made.length);
      await openWipe.press("Enter");
      const slider=wipe.getByRole("slider",{name:"Önce karesinin görünen yüzdesi",exact:true});
      await slider.waitFor();
      assert.equal(await slider.evaluate(input=>input===document.activeElement),true);
      assert.equal(await slider.inputValue(),"50");
      await slider.press("ArrowRight");
      assert.equal(await slider.inputValue(),"75");
      assert.equal(await slider.getAttribute("aria-valuetext"),"Yüzde 75 önce, yüzde 25 sonra");
      const cleanFrame=wipe.locator("[data-portrait-wipe-pixels]");
      assert.deepEqual(await cleanFrame.locator("img").evaluateAll(items=>items.map(img=>img.getAttribute("src"))),
        [frontUrls[1],frontUrls[0]]);
      assert.equal(await page.evaluate(()=>window.__beforeAfter.made.length),imageCount);
      await paintedSplit(cleanFrame,wipe);
      assert.equal(await cleanFrame.locator(".story-portrait-wipe-divider").evaluate(node=>parseFloat(getComputedStyle(node).borderInlineStartWidth)>=3),true);
      await closeWipe.click();
      assert.equal(await wipe.count(),0);
      assert.equal(await openWipe.evaluate(node=>node===document.activeElement),true);
      if (calibration) {
        const inspect=async(raw,digest=sha(raw))=>{
          await rigInput.setInputFiles(file(calibrationName,raw));
          await rigSha.fill(digest);
          await rigVerify.press("Enter");
        };
        await rig.getByText("Ortak kadraj makbuzunu ekle (isteğe bağlı)",{exact:true}).click();
        assert.equal(await rigVerify.isDisabled(),true);
        await inspect(calibration,"0".repeat(64));
        await rig.getByRole("alert").getByText("Seçilen ortak kadraj makbuzu not aldığın izle eşleşmiyor.",{exact:true}).waitFor();
        const changed=JSON.parse(calibration);
        changed.sonra.glb_sha256=changed.once.glb_sha256;
        await inspect(Buffer.from(JSON.stringify(changed)));
        await rig.getByRole("alert").getByText("Sonra kadraj kaynağı seçilen ve ayrı doğrulanan teslimle eşleşmiyor.",{exact:true}).waitFor();
        await inspect(calibration);
        await rigAccepted.waitFor();
        assert.equal(await rigWarning.count(),0);
        await rigSha.fill("");
        await rigWarning.waitFor();
        assert.equal(await compare.getByRole("img").count(),2);
        await inspect(calibration);
        await rigAccepted.waitFor();
      }
      await openWipe.click();
      await wipe.waitFor();
      await png("Sonra").setInputFiles(file(front,editions.before.first));
      await compare.getByRole("alert").waitFor();
      assert.equal(await wipe.count(),0);
      assert.equal(await openWipe.isDisabled(),true);
      assert.ok(await page.evaluate(url=>window.__beforeAfter.retired.includes(url),frontUrls[1]));
      assert.equal(await img("Önce","Önden · ten ve ışık").getAttribute("src"),frontUrls[0]);
      await png("Sonra").setInputFiles(file(front,editions.after.first));
      await page.waitForFunction(dimensions);
      const refreshed=await img("Sonra","Önden · ten ve ışık").getAttribute("src");
      assert.notEqual(refreshed,frontUrls[1]);
      frontUrls[1]=refreshed;
      await openWipe.click();
      await wipe.waitFor();
      const grid=compare.locator(".story-portrait-sheet-compare");
      assert.equal(await grid.evaluate(node=>node.scrollWidth<=node.clientWidth+2),true);
      assert.equal(await grid.evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(" ").length),width===1280?2:1);
      await compare.getByText("Sonra üretim izleri",{exact:true}).click();
      await compare.getByText(editions.after.meta.kaynak.glb_sha256,{exact:true}).waitFor();
      await shared.focus();
      await shared.press("End");await shared.press("ArrowUp");await shared.press("ArrowUp");
      await shared.selectOption("sol-profil");
      if (calibration) await rigAccepted.waitFor();
      assert.equal(await compare.getByRole("img").count(),0);
      assert.equal(await wipe.count(),0);
      assert.equal(await openWipe.isDisabled(),true);
      assert.ok(await page.evaluate(urls=>urls.every(url=>window.__beforeAfter.retired.includes(url)),frontUrls));
      await png("Önce").setInputFiles(file(profile,editions.before.side));
      await png("Sonra").setInputFiles(file(profile,editions.after.side));
      await page.waitForFunction(dimensions);
      await openWipe.click();
      await wipe.waitFor();
      const profileUrls=await Promise.all(["Önce","Sonra"].map(label=>img(label,"Sol profil").getAttribute("src")));
      if (calibration) {
        await page.evaluate(name=>{window.__beforeAfter.continue=null;window.__beforeAfter.delayed=name;},calibrationName);
        await rigInput.setInputFiles(file(calibrationName,calibration));
        await rigSha.fill(sha(calibration));
        await rigVerify.click();
        await page.waitForFunction(()=>Boolean(window.__beforeAfter.continue));
      }
      await pass("Önce").fill("");
      assert.equal(await compare.count(),0);
      if (calibration) await page.evaluate(()=>window.__beforeAfter.continue());
      assert.ok(await page.evaluate(urls=>urls.every(url=>window.__beforeAfter.retired.includes(url)),profileUrls));
      await record("Önce","before");
      await shared.waitFor();
      await rigWarning.waitFor();
      assert.equal(await rigAccepted.count(),0);
      assert.equal(await shared.inputValue(),"on");
      const prior=await page.evaluate(()=>window.__beforeAfter.made.length);
      await page.evaluate(name=>{window.__beforeAfter.continue=null;window.__beforeAfter.delayed=name;},front);
      await png("Önce").setInputFiles(file(front,editions.before.first));
      await page.waitForFunction(()=>Boolean(window.__beforeAfter.continue));
      await single.check();
      await page.evaluate(()=>window.__beforeAfter.continue());
      await panel.getByLabel("Yerel portre teslim makbuzu",{exact:true}).waitFor();
      assert.equal(await deliver.count(),0);
      assert.equal(await panel.getByRole("img").count(),0);
      assert.equal(await page.evaluate(()=>window.__beforeAfter.made.length),prior);
      await double.check();
      assert.equal(await pass("Önce").inputValue(),"");
      assert.equal(await pass("Sonra").inputValue(),"");
      await record("Önce","before");
      await record("Sonra","after");
      await shared.waitFor();
      await png("Önce").setInputFiles(file(front,editions.before.first));
      const victim=await img("Önce","Önden · ten ve ışık").getAttribute("src");
      const other=await picker.locator("option").evaluateAll((choices,id)=>choices.find(item=>item.value!==id).value,actor);
      await picker.selectOption(other);
      assert.equal(await compare.count(),0);
      assert.ok(await page.evaluate(url=>window.__beforeAfter.retired.includes(url),victim));
      assert.deepEqual(posts,[]);
      assert.deepEqual(external,[]);
      assert.deepEqual(errors,[]);
      console.log(`PASS ${width}: independent approved Blender productions, same-angle PNGs, revoked stale actor/mode images.`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
