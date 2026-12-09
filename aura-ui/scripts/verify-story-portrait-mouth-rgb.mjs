/** Packaged portal independently checks native RGB atlas against explicit local source PNGs. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sha } from "../tests/fixtures/portrait-sheet-files.mjs";

const origin=new URL(process.env.AURA_PREVIEW_URL);
assert.equal(origin.protocol,"http:");
assert.equal(origin.hostname,"127.0.0.1");
const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});
const story=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
const receiptName="aura-portre-inceleme.json", rigName="aura-portre-cifti.json",
  mouthName="aura-portre-agiz.json", rgbName="aura-portre-agiz-rgb.json";
const native=process.env.AURA_NATIVE_RGB_FIXTURES;
assert.ok(native,"Actual sculpt and pigment-only Blender fixtures required.");
const readCase=async variant=>{
  const pairFolder=join(native,variant+"-pair"),mouthFolder=join(native,variant+"-mouth"),rgbFolder=join(native,variant+"-rgb");
  const [before,after,rig,mouth,report]=await Promise.all([
    join(pairFolder,"once",receiptName),join(pairFolder,"sonra",receiptName),join(pairFolder,rigName),
    join(mouthFolder,mouthName),join(rgbFolder,rgbName),
  ].map(path=>readFile(path)));
  const pins=JSON.parse(rig),rgb=JSON.parse(report);
  assert.equal(pins.oyku_sha256,sha(story));
  assert.equal(pins.once.makbuz_sha256,sha(before));
  assert.equal(pins.sonra.makbuz_sha256,sha(after));
  assert.equal(rgb.cift_sha256,sha(rig));
  assert.equal(rgb.agiz_sha256,sha(mouth));
  return {before,after,rig,mouth,report,rgb,pins,mouthFolder,rgbFolder};
};
function file(name,buffer) {return {name,buffer,mimeType:name.endsWith(".png")?"image/png":"application/json"};}
const sculpt=await readCase("sculpt"),pigment=await readCase("pigment");
assert.ok(sculpt.rgb.bicimler[1].notre_gore.odak.esik_ustu>1000);
assert.ok(pigment.rgb.bicimler[1].notre_gore.odak.esik_ustu<10);
const lipColor=process.env.AURA_NATIVE_RGB_LIP_COLOR==="1"?await readCase("lip-color"):null;
if(lipColor) {
  const closeups=JSON.parse(lipColor.mouth);
  for(const pose of closeups.bicimler.slice(1)) {
    for(const id of ["lip-upper","lip-lower","lip-seam"]) {
      assert.equal(pose.once.aglar[id].vektor.sha256,pose.sonra.aglar[id].vektor.sha256,
        "controlled lip pigment must preserve the signed deformation values");
    }
  }
  assert.ok(lipColor.rgb.bicimler[0].ham.odak.esik_ustu>1000);
  assert.equal(lipColor.rgb.bicimler[0].notre_gore.odak.tepe,0);
  assert.ok(lipColor.rgb.bicimler[1].notre_gore.odak.esik_ustu>1000,
    "baseline subtraction alone does not isolate a shape change");
}

try {
  for(const width of [1280,390]) {
    const page=await browser.newPage({viewport:{width,height:800},hasTouch:width===390,serviceWorkers:"block",
      forcedColors:width===390?"active":"none",reducedMotion:"reduce"});
    try {
      page.setDefaultTimeout(7500);
      const outside=[],writes=[],errors=[];
      page.on("pageerror",error=>errors.push(error.message));
      await page.addInitScript(()=>{
        const stats=window.__rgb={made:[],retired:[],delayed:"",resume:null,reads:[]};
        const make=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL), read=File.prototype.arrayBuffer;
        URL.createObjectURL=blob=>{const url=make(blob);if(blob.type==="image/png")stats.made.push(url);return url;};
        URL.revokeObjectURL=url=>{if(stats.made.includes(url))stats.retired.push(url);revoke(url);};
        File.prototype.arrayBuffer=function(){
          stats.reads.push(this.name);
          if(this.name!==stats.delayed)return read.call(this);
          stats.delayed="";
          return new Promise(resolve=>{stats.resume=()=>resolve(read.call(this));});
        };
        navigator.mediaDevices.getUserMedia=()=>{throw Error("No hardware in the RGB review test");};
        navigator.mediaDevices.getDisplayMedia=()=>{throw Error("No display capture in the RGB review test");};
      });
      await page.route("**/*",route=>{
        const req=route.request(),url=new URL(req.url());
        if (url.origin!==origin.origin) {outside.push(url.href);return route.abort();}
        if(!url.pathname.startsWith("/api/"))return route.continue();
        if(req.method()!=="GET")writes.push(req.method()+" "+url.pathname);
        if(url.pathname==="/api/health")return route.fulfill({json:{status:"ok"}});
        return route.fulfill({status:503,json:{detail:"local UI-only verification"}});
      });
      await page.goto(origin.href);
      const visual=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
      if(!await visual.isVisible())await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
      await visual.click();
      const studio=page.getByRole("region",{name:"Öykü portre atölyesi",exact:true});
      await studio.getByRole("button",{name:"Portre atölyesini aç",exact:true}).press("Enter");
      await studio.getByLabel("Portre öyküsü dosyası seç",{exact:true}).setInputFiles(file("oyku.json",story));
      await studio.getByRole("combobox",{name:"Öykü karakteri",exact:true}).selectOption(sculpt.pins.karakter);
      const review=studio.getByRole("region",{name:"Kaydedilmiş portre kareleri",exact:true});
      await review.getByRole("button",{name:"Kaydedilmiş kareleri incele",exact:true}).click();
      await review.getByRole("radio",{name:"İki teslimde önce ve sonra",exact:true}).check();
      const delivery=review.getByRole("region",{name:"Önce ve sonra portre teslimleri",exact:true});
      const comparison=delivery.getByRole("region",{name:"Aynı açıda önce ve sonra",exact:true});
      const calibration=comparison.getByRole("region",{name:"Ortak kadraj makbuzu",exact:true});
      const mouth=comparison.getByRole("region",{name:"Ortak yakın planda ağız biçimi",exact:true});
      const panel=mouth.getByRole("region",{name:"Ağız yakın planında görüntü farkı",exact:true});
      const disclosure=panel.getByText("Ağız görüntüsü farkını incele (isteğe bağlı)",{exact:true});
      const reportInput=panel.getByLabel("Yerel ağız görüntüsü raporu",{exact:true});
      const reportPin=panel.getByLabel("Ağız görüntüsü raporu için kayıtlı iz",{exact:true});
      const approveReport=panel.getByRole("button",{name:"Görüntü raporu izini denetle",exact:true});
      const accepted=panel.getByRole("status").getByText("Görüntü raporu onaylı ağız biçimi ve ortak kadrajla eşleşiyor.",{exact:true});
      const pose=panel.getByRole("combobox",{name:"Görüntü farkı ağız biçimi",exact:true});
      const atlas=panel.getByRole("region",{name:"Seçili biçimin görüntü levhası",exact:true});
      const files=atlas.getByLabel("Yerel görüntü levhası ve kaynak PNG’leri",{exact:true});
      const check=atlas.getByRole("button",{name:"Levhayı kaynak PNG’lerden denetle",exact:true});
      const image=atlas.getByRole("img");
      const counts=atlas.getByRole("region",{name:"Yeniden sayılan görüntü farkları",exact:true});
      const countRow=counts.getByRole("row",{name:/^Farkı en az 8 olan piksel/});
      const verifyStatus=atlas.getByRole("status").getByText("Levhayı ve sayımları onaylı kaynak karelerden doğruladım.",{exact:true});
      const mouthPin=mouth.getByLabel("Ağız biçimi raporu için kayıtlı iz",{exact:true});
      const audit=async(bytes,pin=sha(bytes))=>{
        await reportInput.setInputFiles(file(rgbName,bytes));
        await reportPin.fill(pin);
        await approveReport.press("Enter");
      };
      async function selectPair(record) {
        for(const [label,side] of [["Önce","before"],["Sonra","after"]]){
          const bytes=record[side];
          await delivery.getByLabel(label+" portre teslim makbuzu",{exact:true}).setInputFiles(file(receiptName,bytes));
          await delivery.getByLabel(label+" tesliminin kayıtlı izi",{exact:true}).fill(sha(bytes));
          await delivery.getByRole("button",{name:label+" teslim izini denetle",exact:true}).press("Enter");
        }
        await calibration.waitFor();
        assert.equal(await mouth.count(),0);
        await calibration.getByText("Ortak kadraj makbuzunu ekle (isteğe bağlı)",{exact:true}).click();
        await calibration.getByLabel("Yerel ortak kadraj makbuzu",{exact:true}).setInputFiles(file(rigName,record.rig));
        await calibration.getByLabel("Ortak kadraj için kayıtlı iz",{exact:true}).fill(sha(record.rig));
        await calibration.getByRole("button",{name:"Ortak kadraj izini denetle",exact:true}).press("Enter");
        await mouth.waitFor();
        assert.equal(await panel.count(),0);
        await mouth.getByText("Ağız biçimi raporunu aç (isteğe bağlı)",{exact:true}).press("Enter");
        await mouth.getByLabel("Yerel ağız biçimi raporu",{exact:true}).setInputFiles(file(mouthName,record.mouth));
        await mouthPin.fill(sha(record.mouth));
        await mouth.getByRole("button",{name:"Ağız biçimi raporu izini denetle",exact:true}).press("Enter");
        await panel.waitFor();
        assert.equal(await reportInput.isVisible(),false);
        await disclosure.press("Enter");
      }
      async function pngSet(record,id,extraBoard){
        const names=["once-dinlen.png","sonra-dinlen.png"];
        if(id!=="dinlen")names.push("once-"+id+".png","sonra-"+id+".png");
        const frames=await Promise.all(names.map(async name=>file(name,await readFile(join(record.mouthFolder,name)))));
        return [...frames,file(id+"-rgb.png",extraBoard??await readFile(join(record.rgbFolder,id+"-rgb.png")))];
      }
      function waitRevoked(url){return page.waitForFunction(value=>window.__rgb.retired.includes(value),url);}
      async function readyImage() {
        await verifyStatus.waitFor();
        return image.evaluate(async item=>{
          await item.decode();
          if(item.naturalWidth!==456||item.naturalHeight!==352) throw Error("Unexpected native atlas size");
          return item.getAttribute("src");
        });
      }
      async function assertCounts(record,id,zone) {
        const actual=record.rgb.bicimler.find(item=>item.kimlik===id), f=new Intl.NumberFormat("tr-TR");
        assert.deepEqual(await countRow.getByRole("cell").allTextContents(),["ham","notre_gore"].map(
          key=>f.format(actual[key][zone].esik_ustu)+" / "+f.format(actual[key][zone].piksel)));
      }

      await selectPair(sculpt);
      await audit(sculpt.report,"0".repeat(64));
      await panel.getByRole("alert").getByText("Görüntü raporunun izi kayıtlı onayla eşleşmiyor.",{exact:true}).waitFor();
      await audit(pigment.report);
      await panel.getByRole("alert").getByText("Görüntü raporu onaylı ağız biçimi, ortak kadraj ve iki üretimle eşleşmiyor.",{exact:true}).waitFor();
      const forgedRegion=JSON.parse(sculpt.report);
      forgedRegion.bolgeler.odak[0]++;
      await audit(Buffer.from(JSON.stringify(forgedRegion)));
      await panel.getByRole("alert").getByText("Görüntü bölgeleri onaylı kameranın yansıttığı ağız alanıyla eşleşmiyor.",{exact:true}).waitFor();
      const forgedMean=JSON.parse(sculpt.report);forgedMean.bicimler[1].ham.odak.ortalama_q++;
      await audit(Buffer.from(JSON.stringify(forgedMean)));
      await accepted.waitFor();
      await pose.selectOption("a");
      const five=await pngSet(sculpt,"a");
      await files.setInputFiles(five);
      await check.press("Enter");
      await atlas.getByRole("alert").getByText("Görüntü raporundaki sayımlar kaynak karelerle eşleşmiyor.",{exact:true}).waitFor();
      assert.equal(await image.count(),0);

      const wrongBoard=await readFile(join(sculpt.rgbFolder,"e-rgb.png"));
      const forgedPixels=JSON.parse(sculpt.report);
      Object.assign(forgedPixels.bicimler[1].levha,{sha256:sha(wrongBoard),bayt:wrongBoard.length});
      await audit(Buffer.from(JSON.stringify(forgedPixels)));
      await accepted.waitFor();
      await pose.selectOption("a");
      await files.setInputFiles(await pngSet(sculpt,"a",wrongBoard));
      await check.press("Enter");
      await atlas.getByRole("alert").getByText("Görüntü levhasının pikselleri onaylı kaynak karelerden yapılan sayımla eşleşmiyor.",{exact:true}).waitFor();
      assert.equal(await image.count(),0);

      await audit(sculpt.report);
      await accepted.waitFor();
      assert.equal(await pose.inputValue(),"dinlen");
      await files.setInputFiles(await pngSet(sculpt,"dinlen"));
      await check.press("Enter");
      const neutral=await readyImage();
      await assertCounts(sculpt,"dinlen","odak");
      await pose.selectOption("a");
      await waitRevoked(neutral);
      const originalReads=await page.evaluate(()=>window.__rgb.reads.length);
      await files.setInputFiles(five.slice(1));
      assert.equal(await check.isDisabled(),true);
      await files.setInputFiles([...five,five[0]]);
      await atlas.getByRole("alert").getByText("Beklenen aynı adlı PNG birden çok kez seçildi.",{exact:true}).waitFor();
      assert.equal(await check.isDisabled(),true);
      assert.equal(await page.evaluate(()=>window.__rgb.reads.length),originalReads);
      await files.setInputFiles([...five,file("agiz-rgb-inceleme.html",Buffer.from("not selected evidence"))]);
      await atlas.getByText(/Listede olmayan 1 dosya okunmayacak/).waitFor();
      await check.press("Enter");
      const poseA=await readyImage();
      await assertCounts(sculpt,"a","odak");
      assert.deepEqual(await page.evaluate(offset=>window.__rgb.reads.slice(offset),originalReads),five.map(f=>f.name));
      const selector=atlas.getByRole("combobox",{name:"Görüntü levhası paneli",exact:true});
      await selector.selectOption("relative");
      assert.equal(await image.getAttribute("src"),poseA,"individual panel uses the same verified atlas");
      const cropBounds=await image.evaluate(node=>{
        const frame=node.parentElement.getBoundingClientRect(), atlas=node.getBoundingClientRect();
        return [atlas.width/frame.width,(atlas.left-frame.left)/frame.width,(atlas.top-frame.top)/frame.height];
      });
      assert.ok(Math.abs(cropBounds[0]-456/224)<.015&&Math.abs(cropBounds[1]+232/224)<.015&&
        Math.abs(cropBounds[2]+180/172)<.015);
      await atlas.getByRole("combobox",{name:"Görüntü sayım bölgesi",exact:true}).selectOption("ring");
      await assertCounts(sculpt,"a","cevre");
      assert.ok(await atlas.evaluate(node=>node.scrollWidth<=node.clientWidth+2));

      const clear=atlas.getByRole("button",{name:"Görüntü dosyası seçimini temizle",exact:true});
      await clear.press("Enter");
      await waitRevoked(poseA);
      assert.equal(await files.evaluate(input=>document.activeElement===input),true);
      await page.evaluate(()=>{window.__rgb.delayed="once-dinlen.png";window.__rgb.resume=null;});
      await files.setInputFiles(five);
      await check.press("Enter");
      await page.waitForFunction(()=>window.__rgb.resume!==null);
      const pending=await page.evaluate(()=>window.__rgb.reads.length);
      assert.equal(await check.evaluate(button=>document.activeElement===button),true);
      assert.equal(await check.getAttribute("aria-disabled"),"true");
      await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(()=>window.__rgb.reads.length),pending);
      await pose.selectOption("m");
      await page.evaluate(()=>window.__rgb.resume());
      await files.setInputFiles(await pngSet(sculpt,"m"));
      await check.press("Enter");
      const poseM=await readyImage();
      await assertCounts(sculpt,"m","odak");
      assert.equal(await page.evaluate(()=>window.__rgb.reads.length),pending+5,
        "an old held read cannot continue to its next source PNG after switching pose");
      await disclosure.evaluate(node=>{node.click();node.click();});
      await waitRevoked(poseM);
      await pose.waitFor();
      assert.equal(await pose.inputValue(),"dinlen");
      assert.equal(await image.count(),0);
      await files.setInputFiles(await pngSet(sculpt,"dinlen"));
      await check.press("Enter");
      const mouthScope=await readyImage();
      await mouthPin.fill("");
      await panel.waitFor({state:"detached"});
      await waitRevoked(mouthScope);

      await selectPair(pigment);
      await audit(pigment.report);
      await accepted.waitFor();
      await pose.selectOption("a");
      await files.setInputFiles(await pngSet(pigment,"a"));
      await check.press("Enter");
      await readyImage();
      await assertCounts(pigment,"a","odak");
      if(lipColor) {
        const previous=await image.getAttribute("src");
        await selectPair(lipColor);
        await waitRevoked(previous);
        await audit(lipColor.report);
        await accepted.waitFor();
        await panel.getByText(/Biçime bağlı renk etkisi yine de kalabilir/).waitFor();
        await files.setInputFiles(await pngSet(lipColor,"dinlen"));
        await check.press("Enter");
        const neutralColor=await readyImage();
        await assertCounts(lipColor,"dinlen","odak");
        await pose.selectOption("a");
        await waitRevoked(neutralColor);
        await files.setInputFiles(await pngSet(lipColor,"a"));
        await check.press("Enter");
        await readyImage();
        await assertCounts(lipColor,"a","odak");
        console.log(`PASS ${width}: pronounced RGB change with identical signed lips confirms pigment can remain after neutral subtraction.`);
      }
      assert.deepEqual(outside,[]);
      assert.deepEqual(writes,[]);
      assert.deepEqual(errors,[]);
      console.log(`PASS ${width}: exact native mouth RGB atlas and independent source-pixel recount, sculpt vs pigment control and stale reads fenced.`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
