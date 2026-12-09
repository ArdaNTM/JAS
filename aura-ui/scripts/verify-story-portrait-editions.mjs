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
const silhouettePath=process.env.AURA_PORTRAIT_SILHOUETTE_FIXTURE;
const silhouetteName="aura-portre-siluet.json";
const silhouette=silhouettePath?await readFile(join(silhouettePath,silhouetteName)):null;
if (silhouette) {
  assert.ok(calibration);
  const report=JSON.parse(silhouette);
  assert.equal(report.cift_sha256,sha(calibration));
  assert.equal(report.once_glb_sha256,editions.before.meta.kaynak.glb_sha256);
  assert.equal(report.sonra_glb_sha256,editions.after.meta.kaynak.glb_sha256);
}

const depthPath=process.env.AURA_PORTRAIT_DEPTH_FIXTURE;
const depthName="aura-portre-derinlik.json";
const depthRaw=depthPath?await readFile(join(depthPath,depthName)):null;
if (depthRaw) {
  assert.ok(calibration);
  const report=JSON.parse(depthRaw);
  assert.equal(report.cift_sha256,sha(calibration));
  assert.equal(report.once_glb_sha256,editions.before.meta.kaynak.glb_sha256);
  assert.equal(report.sonra_glb_sha256,editions.after.meta.kaynak.glb_sha256);
}


const file=(name,buffer)=>({name,buffer,mimeType:name.endsWith(".png")?"image/png":"application/json"});
const dimensions=()=>Array.from(document.querySelectorAll(".story-portrait-sheet-compare img"))
  .filter(node=>node.complete&&node.naturalWidth===320&&node.naturalHeight===320).length===2;
const scopes=[{width:1280,forcedColors:"none"},{width:390,forcedColors:"active"}];

async function verifiedMagnification(page,stage,comparison,width) {
  const scale=comparison.getByRole("combobox",{name:"İki kareyi birlikte yakınlaştır",exact:true});
  const slider=comparison.getByRole("slider",{name:"Önce karesinin görünen yüzdesi",exact:true});
  const pan=comparison.getByRole("button",{name:"Yakınlaştırılan alanı kare üzerinde taşı",exact:true});
  const focusText=comparison.locator("[data-portrait-wipe-position]");
  const mini=comparison.locator("[data-portrait-wipe-minimap]");
  const capture=async()=>Buffer.from(await stage.screenshot({scale:"css"})).toString("base64");
  assert.deepEqual(await scale.locator("option").evaluateAll(items=>items.map(item=>item.value)),["whole","near","detail","close"]);
  assert.equal(await pan.count(),0);
  await slider.press("End");
  const original=await capture();
  await scale.selectOption("detail");
  await focusText.getByText("Merkez: soldan %50, üstten %50. Kaynak karenin yaklaşık %50 genişliği görünür.",{exact:true}).waitFor();
  const geometry=await stage.evaluate(node=>{
    const ref=node.getBoundingClientRect();
    const images=Array.from(node.querySelectorAll("img"),img=>{
      const rect=img.getBoundingClientRect();
      return {style:img.getAttribute("style"),width:rect.width,height:rect.height,x:rect.left-ref.left,y:rect.top-ref.top};
    });
    const pane=node.querySelector("[data-portrait-wipe-reveal]").getBoundingClientRect();
    return {images,pane:{width:pane.width,height:pane.height}};
  });
  assert.deepEqual(geometry.images[0],geometry.images[1]);
  assert.ok(Math.abs(geometry.images[0].width/geometry.pane.width-2)<.01);
  assert.ok(Math.abs(geometry.images[0].height/geometry.pane.height-2)<.01);
  const zoomed=await capture();
  const sampled=await stage.evaluate(async (_,frames)=>{
    const decode=async encoded=>{
      const bytes=Uint8Array.from(atob(encoded),char=>char.charCodeAt(0));
      return createImageBitmap(new Blob([bytes],{type:"image/png"}));
    };
    const [whole,zoom]=await Promise.all(frames.map(decode));
    const canvas=new OffscreenCanvas(zoom.width,zoom.height);
    const context=canvas.getContext("2d");
    context.drawImage(zoom,0,0);
    const {width,height,data}=context.getImageData(0,0,canvas.width,canvas.height);
    context.clearRect(0,0,width,height);
    context.drawImage(whole,whole.width/4,whole.height/4,whole.width/2,whole.height/2,0,0,width,height);
    const expected=context.getImageData(0,0,width,height).data;
    context.clearRect(0,0,width,height);
    context.drawImage(whole,0,0);
    const unchanged=context.getImageData(0,0,width,height).data;
    const differences={zoom:0,unchanged:0,count:0};
    for(let y=Math.round(height*.19);y<height*.81;y+=3){
      for(let x=Math.round(width*.17);x<width*.83;x+=3){
        const index=4*(y*width+x);
        differences.count++;
        for(let c=0;c<3;c++){
          differences.zoom+=Math.abs(data[index+c]-expected[index+c]);
          differences.unchanged+=Math.abs(data[index+c]-unchanged[index+c]);
        }
      }
    }
    whole.close();
    zoom.close();
    return differences;
  },[original,zoomed]);
  assert.ok(sampled.count>3000,JSON.stringify(sampled));
  assert.ok(sampled.zoom<sampled.unchanged/4,JSON.stringify(sampled));
  await pan.press("ArrowRight");
  await pan.press("ArrowUp");
  await focusText.getByText("Merkez: soldan %55, üstten %45. Kaynak karenin yaklaşık %50 genişliği görünür.",{exact:true}).waitFor();
  assert.equal(await mini.getAttribute("x"),"30");
  assert.equal(await mini.getAttribute("y"),"20");
  if(width===390) {
    await pan.scrollIntoViewIfNeeded();
    const bounds=await pan.boundingBox();
    assert.ok(bounds.width>250 && bounds.height>250);
    await page.touchscreen.tap(bounds.x+bounds.width*.75,bounds.y+bounds.height*.3);
  } else {
    const bounds=await pan.boundingBox();
    await pan.click({position:{x:bounds.width*.75,y:bounds.height*.3}});
  }
  const position=await focusText.textContent();
  assert.match(position,/soldan %67,[0-9], üstten %35(?:,[0-3])?/);
  await pan.press("Home");
  await focusText.getByText("Merkez: soldan %50, üstten %50. Kaynak karenin yaklaşık %50 genişliği görünür.",{exact:true}).waitFor();
  for(let i=0;i<8;i++)await pan.press("ArrowRight");
  await focusText.getByText("Merkez: soldan %75, üstten %50. Kaynak karenin yaklaşık %50 genişliği görünür.",{exact:true}).waitFor();
  await scale.selectOption("near");
  await focusText.getByText("Merkez: soldan %66,7, üstten %50. Kaynak karenin yaklaşık %67 genişliği görünür.",{exact:true}).waitFor();
  await scale.selectOption("close");
  await comparison.getByRole("button",{name:"Ortala",exact:true}).click();
  await focusText.getByText("Merkez: soldan %50, üstten %50. Kaynak karenin yaklaşık %33 genişliği görünür.",{exact:true}).waitFor();
  await scale.selectOption("whole");
  assert.equal(await pan.count(),0);
  assert.equal(await focusText.count(),0);
  console.log("PASS actual synchronized 2D portrait magnification",width,JSON.stringify(sampled));
}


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
    const page=await browser.newPage({viewport:{width,height:900},forcedColors,hasTouch:width===390,
      reducedMotion:width===390?"reduce":"no-preference"});
    const errors=[],external=[],posts=[];
    page.setDefaultTimeout(7500);
    page.on("pageerror",error=>errors.push(error.message));
    await page.addInitScript(()=>{
      const stats=window.__beforeAfter={made:[],retired:[],reads:[],delayed:"",continue:null};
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
        stats.reads.push(this.name);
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
      const shape=compare.getByRole("region",{name:"Ortak kadrajda silüet farkı",exact:true});
      const shapeProof=shape.getByRole("status").getByText("Silüet raporu ortak kadraj ve iki üretimle eşleşiyor.",{exact:true});
      const shapeIn=shape.getByLabel("Yerel silüet raporu",{exact:true});
      const shapeSha=shape.getByLabel("Silüet raporu için kayıtlı iz",{exact:true});
      const shapeVerify=shape.getByRole("button",{name:"Silüet raporu izini denetle",exact:true});
      const shapeMeasure=shape.getByRole("region",{name:"Seçili açının silüet farkı",exact:true});
      const shapePng=shapeMeasure.getByLabel("Silüet farkı PNG dosyası",{exact:true});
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
      assert.equal(await shape.count(),0);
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
      await verifiedMagnification(page,cleanFrame,wipe,width);
      await wipe.getByRole("button",{name:"Yarı yarıya",exact:true}).click();
      assert.equal(await page.evaluate(()=>window.__beforeAfter.made.length),imageCount);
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
        if (silhouette) {
          const stageMask=async(widthKind="bas",fileName="01-"+widthKind+".png")=>{
            const bytes=await readFile(join(silhouettePath,fileName));
            await shapePng.setInputFiles(file(fileName,bytes));
          };
          const audit=async(raw,digest=sha(raw))=>{
            await shapeIn.setInputFiles(file(silhouetteName,raw));
            await shapeSha.fill(digest);
            await shapeVerify.press("Enter");
          };
          await shape.getByText("Silüet farkı raporunu aç (isteğe bağlı)",{exact:true}).click();
          assert.equal(await shapeVerify.isDisabled(),true);
          await audit(silhouette,"0".repeat(64));
          await shape.getByRole("alert").getByText("Seçilen silüet raporu not aldığın izle eşleşmiyor.",{exact:true}).waitFor();
          const wrong=JSON.parse(silhouette);
          wrong.sonra_glb_sha256=wrong.once_glb_sha256;
          await audit(Buffer.from(JSON.stringify(wrong)));
          await shape.getByRole("alert").getByText("Silüet raporu onaylı ortak kadraj ve iki üretimle eşleşmiyor.",{exact:true}).waitFor();
          const forged=JSON.parse(silhouette);
          forged.gorunumler[0].bas.eklenen++;
          forged.gorunumler[5].bas.eklenen++;
          await audit(Buffer.from(JSON.stringify(forged)));
          await shapeProof.waitFor();
          await stageMask();
          await shapeMeasure.getByRole("alert").getByText(
            "Silüet PNG piksel sayıları veya sınır kutuları onaylı raporla eşleşmiyor.",{exact:true}).waitFor();
          await audit(silhouette);
          await shapeProof.waitFor();
          const counts=JSON.parse(silhouette).gorunumler[0].bas;
          const digits=new Intl.NumberFormat("tr-TR");
          await shapeMeasure.getByText(digits.format(counts.eklenen)+" piksel",{exact:true}).waitFor();
          await stageMask();
          const mask=shapeMeasure.getByRole("img",{name:"Baş silüeti · Önden · ten ve ışık",exact:true});
          await mask.waitFor();
          assert.equal(await mask.evaluate(async node=>{await node.decode();return node.naturalWidth;}),320);
          const old=await mask.getAttribute("src");
          const kind=shapeMeasure.getByRole("combobox",{name:"Silüet ölçüm bölgesi",exact:true});
          await kind.selectOption("yuz");
          assert.equal(await mask.count(),0);
          await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),old);
          await stageMask("yuz");
          const face=shapeMeasure.getByRole("img",{name:"Yüz ağı silüeti · Önden · ten ve ışık",exact:true});
          await face.waitFor();
          assert.equal(await face.evaluate(async node=>{await node.decode();return node.naturalWidth;}),320);
          const previouslyOpen=await face.getAttribute("src");
          const disclose=shape.getByText("Silüet farkı raporunu aç (isteğe bağlı)",{exact:true});
          await disclose.press("Enter");
          await face.waitFor({state:"detached"});
          await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),previouslyOpen);
          await shapeProof.waitFor();
          await disclose.press("Enter");
          await shapeMeasure.waitFor();
          assert.equal(await face.count(),0);
          await stageMask("yuz");
          await face.waitFor();
          // Keep the accepted report across angle changes, but never its previous image.
          const stale=await face.getAttribute("src");
          await shared.selectOption("sol-profil");
          await shapeProof.waitFor();
          assert.equal(await face.count(),0);
          await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),stale);
          await kind.selectOption("bas");
          await stageMask("bas","01-bas.png");
          await shapeMeasure.getByRole("alert").getByText("Yalnız 04-bas.png dosyasını seç.",{exact:true}).waitFor();
          await stageMask("bas","04-bas.png");
          const profileMask=shapeMeasure.getByRole("img",{name:"Baş silüeti · Sol profil",exact:true});
          await profileMask.waitFor();
          const profileCounts=JSON.parse(silhouette).gorunumler[3].bas;
          await shapeMeasure.getByText(digits.format(profileCounts.cikarilan)+" piksel",{exact:true}).waitFor();
          const manualProfile=await profileMask.getAttribute("src");
          const selection=shape.getByRole("region",{name:"Silüet maskelerini birlikte denetle"});
          const batchInput=selection.getByLabel("Yerel silüet maskeleri",{exact:true});
          const listed=JSON.parse(silhouette).gorunumler.flatMap(item=>[item.bas.dosya,item.yuz.dosya]);
          const all=await Promise.all(listed.map(async name=>file(name,await readFile(join(silhouettePath,name)))));
          const [realFront, realFrontFace]=all;
          const bad=Buffer.from(realFront.buffer);
          bad[bad.length-1]^=1;
          const readOffset=await page.evaluate(()=>window.__beforeAfter.reads.length);
          await batchInput.setInputFiles([
            ...all.filter(item=>item.name!==realFront.name),realFrontFace,file(realFront.name,bad),
            file("dosyada-olmayan.png",Buffer.from("do not read")),
          ]);
          await selection.getByRole("status").getByText(/10\/12 maske doğrulandı/).waitFor();
          await selection.getByText("Açı ve bölgeye göre dosya durumu",{exact:true}).click();
          const slots=selection.getByRole("listitem");
          assert.equal(await slots.count(),12);
          await slots.filter({hasText:"Baş silüeti · Önden · ten ve ışık"}).getByText("Raporla eşleşmedi",{exact:true}).waitFor();
          await slots.filter({hasText:"Yüz ağı silüeti · Önden · ten ve ışık"}).getByText("Birden çok kopya, okunmadı",{exact:true}).waitFor();
          await selection.getByText(/Listede olmayan 1 dosya okunmadan atlandı/).waitFor();
          assert.deepEqual(await page.evaluate(offset=>window.__beforeAfter.reads.slice(offset),readOffset),
            listed.filter(name=>name!==realFrontFace.name));
          await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),manualProfile);
          await profileMask.waitFor();
          const checkedProfile=await profileMask.getAttribute("src");
          await shared.selectOption("on");
          await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),checkedProfile);
          assert.equal(await mask.count(),0);
          await batchInput.setInputFiles(all);
          await selection.getByRole("status").getByText("12/12 maske doğrulandı.",{exact:true}).waitFor();
          await mask.waitFor();
          const frontBatch=await mask.getAttribute("src");
          await kind.selectOption("yuz");
          await face.waitFor();
          assert.equal(await face.evaluate(async node=>{await node.decode();return node.naturalWidth;}),320);
          await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),frontBatch);
          await shared.selectOption("sol-profil");
          await kind.selectOption("bas");
          await profileMask.waitFor();
          assert.equal(await shapeMeasure.locator("img").count(),1);
          await selection.getByRole("button",{name:"Maske seçimini temizle",exact:true}).press("Enter");
          await profileMask.waitFor({state:"detached"});
          assert.equal(await shapePng.isVisible(),true);
          await batchInput.setInputFiles(all);
          await selection.getByRole("status").getByText("12/12 maske doğrulandı.",{exact:true}).waitFor();
          await profileMask.waitFor();
          const profilesBatch=await profileMask.getAttribute("src");
          await disclose.press("Enter");
          await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),profilesBatch);
          await disclose.press("Enter");
          assert.equal(await profileMask.count(),0);
          assert.equal(await selection.getByRole("status").count(),0);
          await page.evaluate(()=>{window.__beforeAfter.delayed="01-bas.png";window.__beforeAfter.continue=null;});
          await batchInput.setInputFiles(all);
          await page.waitForFunction(()=>window.__beforeAfter.continue!==null);
          await selection.getByRole("button",{name:"Maske seçimini temizle",exact:true}).press("Enter");
          const cancellations=await page.evaluate(()=>{window.__beforeAfter.continue();return window.__beforeAfter.reads.length;});
          // Let the already-started digest/decoder settle; none of the next 11 files may be read.
          await page.waitForFunction(()=>!document.querySelector(".story-portrait-mask-batch [role=status]"));
          assert.equal(await profileMask.count(),0);
          await stageMask("bas","04-bas.png");
          await profileMask.waitFor();
          assert.equal(await page.evaluate(()=>window.__beforeAfter.reads.length),cancellations+1);
          const profiled=await profileMask.getAttribute("src");
          console.log("PASS selected 12 genuine silhouette PNGs once; switched angles/regions, rejected tampered/duplicate, retired scope",width);
          // Editing the underlying calibration tears down the entire optional scope.
          await rigSha.fill("");
          assert.equal(await shape.count(),0);
          await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),profiled);
          await inspect(calibration);
          await rigAccepted.waitFor();
          assert.equal(await shapeProof.count(),0);
          await shared.selectOption("on");
          assert.equal(await shapeMeasure.count(),0);
          console.log("PASS actual matched silhouette pixels on both regions and profiles",width,
            {frontAdded:counts.eklenen,profileRemoved:profileCounts.cikarilan});
          // Switching angles retired both original photo PNG inputs as well.
          await png("Önce").setInputFiles(file(front,editions.before.first));
          await png("Sonra").setInputFiles(file(front,editions.after.first));
          await page.waitForFunction(dimensions);
          for(const [i,label] of ["Önce","Sonra"].entries())frontUrls[i]=await img(label,"Önden · ten ve ışık").getAttribute("src");
        }
      }
      if (depthRaw) {
        const panel=compare.getByRole("region",{name:"Ortak kadrajda yüz derinliği",exact:true});
        const disclosure=panel.getByText("Yüz derinliği raporunu aç (isteğe bağlı)",{exact:true});
        await disclosure.click();
        const depthReceipt=panel.getByLabel("Yerel yüz derinliği raporu",{exact:true});
        const depthPin=panel.getByLabel("Derinlik raporu için kayıtlı iz",{exact:true});
        const auditDepth=async (bytes,digest=sha(bytes))=>{
          await depthReceipt.setInputFiles(file(depthName,bytes));
          await depthPin.fill(digest);
          await panel.getByRole("button",{name:"Derinlik raporu izini denetle",exact:true}).press("Enter");
        };
        const acceptedDepth=panel.getByRole("status").getByText("Derinlik raporu ortak kadraj ve iki üretimle eşleşiyor.",{exact:true});
        const guard=ordered=>panel.getByRole("alert").getByText(ordered,{exact:true});
        const report=JSON.parse(depthRaw);
        const original=report.gorunumler[0];
        await auditDepth(depthRaw,"0".repeat(64));
        await guard("Derinlik dosyasının izi onaylı makbuzla eşleşmiyor.").waitFor();
        const unbound=JSON.parse(depthRaw); unbound.once_glb_sha256=unbound.sonra_glb_sha256;
        await auditDepth(Buffer.from(JSON.stringify(unbound)));
        await guard("Derinlik raporu onaylı ortak kadraj ve iki üretimle eşleşmiyor.").waitFor();
        const pngInput=panel.getByLabel("Derinlik farkı PNG dosyası",{exact:true});
        const dataInput=panel.getByLabel("İşaretli derinlik örnek tablosu",{exact:true});
        const checkFiles=panel.getByRole("button",{name:"Derinlik görüntüsünü ve örnekleri denetle",exact:true});
        const [frontPng,frontData,secondaryPng]=await Promise.all([original.goruntu.dosya,original.veri.dosya,
          report.gorunumler[3].goruntu.dosya].map(name=>readFile(join(depthPath,name))));
        const dataFile=(name,buffer)=>({name,buffer,mimeType:"application/octet-stream"});
        const check=async (image=frontPng,data=frontData)=>{
          await pngInput.setInputFiles(file(original.goruntu.dosya,image));
          await dataInput.setInputFiles(dataFile(original.veri.dosya,data));
          await checkFiles.press("Enter");
        };
        const forgedImage=JSON.parse(depthRaw);
        for(const viewIndex of [0,5]){
          forgedImage.gorunumler[viewIndex].goruntu.sha256=sha(secondaryPng);
          forgedImage.gorunumler[viewIndex].goruntu.bayt=secondaryPng.length;
        }
        await auditDepth(Buffer.from(JSON.stringify(forgedImage)));
        await acceptedDepth.waitFor();
        await check(secondaryPng);
        await guard("Derinlik PNG renkleri işaretli örnek tablosuyla eşleşmiyor.").waitFor();
        await auditDepth(depthRaw);
        await acceptedDepth.waitFor();
        const corrupt=Buffer.from(frontData);corrupt[0]^=1;
        await check(frontPng,corrupt);
        await guard("Derinlik dosyasının izi onaylı makbuzla eşleşmiyor.").waitFor();
        await check();
        const map=panel.getByRole("button",{name:"Derinlik haritasında piksel seç",exact:true});
        const plot=map.getByRole("img");
        await plot.waitFor();
        assert.equal(await plot.evaluate(async node=>{await node.decode();return node.naturalWidth;}),320);
        const reading=panel.locator("output");
        const prefix=(x,y)=>new RegExp(`^${x}, ${y} ·`);
        assert.match(await reading.textContent(),prefix(160,160));
        await map.press("ArrowRight");
        assert.match(await reading.textContent(),prefix(161,160));
        await map.press("Shift+ArrowUp");
        assert.match(await reading.textContent(),prefix(161,152));
        await map.press("Home");
        assert.match(await reading.textContent(),prefix(160,160));
        const signed=(x,y)=>frontData.readInt16LE(2*(y*320+x));
        const firstNear=Array.from({length:102400},(_,i)=>i).find(i=>{
          const x=i%320,y=Math.floor(i/320);
          if(x<1||x>=319||y<1||y>=319) return false;
          return [-1,0,1].every(dy=>[-1,0,1].every(dx=>{
            const value=signed(x+dx,y+dy);
            return value>=3&&value<=3200;
          }));
        });
        assert.ok(firstNear!==undefined,"Native fixture must contain an unobstructed near sample.");
        const target={x:firstNear%320,y:Math.floor(firstNear/320)};
        const bounds=await map.boundingBox();
        if (width===390) await map.tap({position:{x:(target.x+.5)*bounds.width/320,y:(target.y+.5)*bounds.height/320}});
        else await map.click({position:{x:(target.x+.5)*bounds.width/320,y:(target.y+.5)*bounds.height/320}});
        // A compressed map can round a touch coordinate to the adjacent source pixel.
        // Require an exact report value at the pixel the real input selected, not an arbitrary label.
        const observed=await reading.textContent();
        const match=/^(\d+), (\d+) · (.+)$/u.exec(observed);
        assert.ok(match);
        const x=Number(match[1]),y=Number(match[2]);
        assert.ok(Math.abs(x-target.x)<=1&&Math.abs(y-target.y)<=1);
        const actual=new Intl.NumberFormat("tr-TR",{minimumFractionDigits:1,maximumFractionDigits:1}).format(signed(x,y)/10);
        assert.equal(match[3],actual+" mm kameraya yakın.");
        const oldDepth=await plot.getAttribute("src");
        await disclosure.press("Enter");
        await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),oldDepth);
        await disclosure.press("Enter");
        assert.equal(await map.count(),0);
        assert.equal(await checkFiles.isDisabled(),true);
        await check();
        await plot.waitFor();
        const previousDepth=await plot.getAttribute("src");
        await shared.selectOption("sol-profil");
        await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),previousDepth);
        assert.equal(await map.count(),0);
        await shared.selectOption("on");
        assert.equal(await checkFiles.isDisabled(),true);
        await check();
        await plot.waitFor();
        const manualDepth=await plot.getAttribute("src");
        const batches=panel.getByRole("region",{name:"Derinlik dosyalarını birlikte denetle",exact:true});
        const multi=batches.getByLabel("Yerel derinlik dosyaları",{exact:true});
        const reset=batches.getByRole("button",{name:"Derinlik dosyası seçimini temizle",exact:true});
        const files=await Promise.all(report.gorunumler.flatMap(item=>[
          [item.goruntu.dosya,file],[item.veri.dosya,dataFile],
        ]).map(async ([name,make])=>make(name,await readFile(join(depthPath,name)))));
        const outcome=(n)=>batches.getByRole("status").getByText(new RegExp(`^${n}/6 açı doğrulandı\.`));
        const first=files[1], second=files[2], third=files[4], fourth=files[6];
        const damaged=Buffer.from(first.buffer);
        damaged[0]^=1;
        const readStart=await page.evaluate(()=>window.__beforeAfter.reads.length);
        await multi.setInputFiles([
          ...files.filter(item=>item!==first&&item!==second),dataFile(first.name,damaged),third,fourth,
          dataFile("bu-dosyayi-okuma.i16",Buffer.from("do not read")),
        ]);
        await outcome(2).waitFor();
        await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),manualDepth);
        assert.equal(await map.count(),0);
        const summary=batches.getByText("Derinlik dosyalarının açıya göre durumu",{exact:true});
        await summary.click();
        const statuses=batches.getByRole("listitem");
        await statuses.nth(0).getByText("Raporla eşleşmedi",{exact:true}).waitFor();
        await statuses.nth(1).getByText("PNG veya örnek tablosu eksik",{exact:true}).waitFor();
        await statuses.nth(2).getByText("Aynı isim birden çok kez seçildi",{exact:true}).waitFor();
        await statuses.nth(3).getByText("Aynı isim birden çok kez seçildi",{exact:true}).waitFor();
        await statuses.nth(4).getByText("İki dosya doğrulandı",{exact:true}).waitFor();
        assert.deepEqual(await page.evaluate(offset=>window.__beforeAfter.reads.slice(offset),readStart),
          [first.name,files[9].name,files[8].name,files[11].name,files[10].name]);
        await multi.setInputFiles(files);
        await outcome(6).waitFor();
        await plot.waitFor();
        await summary.click();
        const remembered=await plot.getAttribute("src");
        const strip=batches.getByRole("button",{name:"Yüz derinliği · Sol profil",exact:true});
        await strip.press("Enter");
        assert.equal(await strip.getAttribute("aria-current"),"true");
        assert.equal(await shared.inputValue(),"sol-profil");
        assert.equal(await strip.evaluate(button=>document.activeElement===button),true);
        await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),remembered);
        await plot.waitFor();
        const profiledDepth=await plot.getAttribute("src");
        assert.notEqual(profiledDepth,remembered);
        assert.equal(await panel.locator("img").count(),1);
        assert.equal(await batches.evaluate(node=>node.scrollWidth<=node.clientWidth+2),true);
        const observedRatio=new Intl.NumberFormat("tr-TR",{style:"percent",maximumFractionDigits:1})
          .format(report.gorunumler[3].yaklasan/report.gorunumler[3].ortak);
        await statuses.nth(3).getByText(new RegExp(`^Yaklaşan ${observedRatio}`)).waitFor();
        await reset.press("Enter");
        assert.equal(await multi.evaluate(picker=>document.activeElement===picker),true);
        await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),profiledDepth);
        await shared.selectOption("on");
        await page.evaluate(()=>{window.__beforeAfter.continue=null;window.__beforeAfter.delayed="01-derinlik.i16";});
        await multi.setInputFiles(files);
        await page.waitForFunction(()=>window.__beforeAfter.continue!==null);
        const blockedRead=await page.evaluate(()=>window.__beforeAfter.reads.length);
        await shared.selectOption("sol-profil");
        await batches.getByText("Açı değişti; bekleyen dosya denetimi durduruldu.",{exact:true}).waitFor();
        await page.evaluate(()=>window.__beforeAfter.continue());
        await shared.selectOption("on");
        await check();
        await plot.waitFor();
        assert.equal(await page.evaluate(()=>window.__beforeAfter.reads.length),blockedRead+2);
        assert.equal(await outcome(6).count(),0);
        const depthScope=await plot.getAttribute("src");
        await page.evaluate(()=>{window.__beforeAfter.continue=null;window.__beforeAfter.delayed="01-derinlik.i16";});
        await multi.setInputFiles(files);
        await page.waitForFunction(()=>window.__beforeAfter.continue!==null);
        const pendingPair=await page.evaluate(()=>window.__beforeAfter.reads.length);
        await rigSha.fill("");
        await panel.waitFor({state:"detached"});
        await page.evaluate(()=>window.__beforeAfter.continue());
        await page.waitForFunction(url=>window.__beforeAfter.retired.includes(url),depthScope);
        assert.equal(await page.evaluate(()=>window.__beforeAfter.reads.length),pendingPair);
        console.log("PASS six native PNG/table pairs in one selection, real angle navigation and stale read fencing",width);
        await rigInput.setInputFiles(file(calibrationName,calibration));
        await rigSha.fill(sha(calibration));
        await rigVerify.press("Enter");
        await rigAccepted.waitFor();
        await png("Önce").setInputFiles(file(front,editions.before.first));
        await png("Sonra").setInputFiles(file(front,editions.after.first));
        await page.waitForFunction(dimensions);
        for(const [i,label] of ["Önce","Sonra"].entries())frontUrls[i]=await img(label,"Önden · ten ve ışık").getAttribute("src");
        console.log("PASS genuine native depth: binary, per-pixel PNG, probe touch/keyboard and scope retirement",width,
          {near:original.yaklasan,far:original.uzaklasan});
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
