/** The actual browser authoring entry point imports genuine native closeups and signed mesh-motion tables. */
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
const receiptName="aura-portre-inceleme.json", rigName="aura-portre-cifti.json", reportName="aura-portre-agiz.json";
const native=process.env.AURA_NATIVE_MOUTH_FIXTURES;
assert.ok(native,"Actual sculpt and pigment-only Blender fixture pairs required.");
const readCase=async variant=>{
  const pairFolder=join(native,variant+"-pair"), reportFolder=join(native,variant+"-mouth");
  const [before,after,rig,report]=await Promise.all([
    join(pairFolder,"once",receiptName),join(pairFolder,"sonra",receiptName),join(pairFolder,rigName),join(reportFolder,reportName),
  ].map(path=>readFile(path)));
  const pins=JSON.parse(rig), mouth=JSON.parse(report);
  assert.equal(pins.oyku_sha256,sha(story));
  assert.equal(pins.once.makbuz_sha256,sha(before));
  assert.equal(pins.sonra.makbuz_sha256,sha(after));
  assert.equal(mouth.cift_sha256,sha(rig));
  return {before,after,rig,report,mouth,pins,reportFolder};
};
function file(name,buffer) {return {name,buffer,mimeType:name.endsWith(".png")?"image/png":
  name.endsWith(".i16")?"application/octet-stream":"application/json"};}
const sculpt=await readCase("sculpt"), pigment=await readCase("pigment");
const aSculpt=sculpt.mouth.bicimler[1], aPigment=pigment.mouth.bicimler[1];
assert.equal(aSculpt.kimlik,"a");
assert.notEqual(aSculpt.once.aglar["lip-upper"].vektor.sha256,aSculpt.sonra.aglar["lip-upper"].vektor.sha256);
assert.equal(aPigment.once.aglar["lip-upper"].vektor.sha256,aPigment.sonra.aglar["lip-upper"].vektor.sha256);

try {
  for(const width of [1280,390]) {
    const page=await browser.newPage({viewport:{width,height:800},hasTouch:width===390,serviceWorkers:"block",
      forcedColors:width===390?"active":"none",reducedMotion:"reduce"});
    try {
      page.setDefaultTimeout(7500);
      const outside=[],writes=[],errors=[];
      page.on("pageerror",error=>errors.push(error.message));
      await page.addInitScript(()=>{
        const stats=window.__mouth={made:[],retired:[],delayed:"",resume:null,reads:[]};
        const make=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL), nativeRead=File.prototype.arrayBuffer;
        URL.createObjectURL=blob=>{const url=make(blob);if(blob.type==="image/png")stats.made.push(url);return url;};
        URL.revokeObjectURL=url=>{if(stats.made.includes(url))stats.retired.push(url);revoke(url);};
        File.prototype.arrayBuffer=function(){
          stats.reads.push(this.name);
          if(this.name!==stats.delayed)return nativeRead.call(this);
          stats.delayed="";
          return new Promise(resolve=>{stats.resume=()=>resolve(nativeRead.call(this));});
        };
        navigator.mediaDevices.getUserMedia=()=>{throw Error("No hardware in the mouth review test");};
        navigator.mediaDevices.getDisplayMedia=()=>{throw Error("No display capture in the mouth review test");};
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
      const actor=studio.getByRole("combobox",{name:"Öykü karakteri",exact:true});
      await actor.selectOption(sculpt.pins.karakter);
      const review=studio.getByRole("region",{name:"Kaydedilmiş portre kareleri",exact:true});
      await review.getByRole("button",{name:"Kaydedilmiş kareleri incele",exact:true}).click();
      await review.getByRole("radio",{name:"İki teslimde önce ve sonra",exact:true}).check();
      const delivery=review.getByRole("region",{name:"Önce ve sonra portre teslimleri",exact:true});
      const comparison=delivery.getByRole("region",{name:"Aynı açıda önce ve sonra",exact:true});
      const calibration=comparison.getByRole("region",{name:"Ortak kadraj makbuzu",exact:true});
      const panel=comparison.getByRole("region",{name:"Ortak yakın planda ağız biçimi",exact:true});
      const disclosure=panel.getByText("Ağız biçimi raporunu aç (isteğe bağlı)",{exact:true});
      const reportInput=panel.getByLabel("Yerel ağız biçimi raporu",{exact:true});
      const reportPin=panel.getByLabel("Ağız biçimi raporu için kayıtlı iz",{exact:true});
      const approveReport=panel.getByRole("button",{name:"Ağız biçimi raporu izini denetle",exact:true});
      const accepted=panel.getByRole("status").getByText("Ağız biçimi raporu ortak kadraj ve iki üretimle eşleşiyor.",{exact:true});
      const current=panel.getByRole("region",{name:"Seçili ağız biçimi",exact:true});
      const pose=panel.getByRole("combobox",{name:"İncelenen ağız biçimi",exact:true});
      const movement=panel.getByRole("region",{name:"Nötr ağa göre ağız hareketi",exact:true});
      const part=movement.getByRole("combobox",{name:"İncelenen ağız ağı",exact:true});
      const beforeImage=current.getByLabel("Önceki ağız PNG karesi",{exact:true});
      const afterImage=current.getByLabel("Sonraki ağız PNG karesi",{exact:true});
      const beforeVector=movement.getByLabel("Önceki ağız hareketi tablosu",{exact:true});
      const afterVector=movement.getByLabel("Sonraki ağız hareketi tablosu",{exact:true});
      const verifyPics=current.getByRole("button",{name:"İki ağız karesini denetle",exact:true});
      const verifyVectors=movement.getByRole("button",{name:"İki ağız hareketi tablosunu denetle",exact:true});
      const imageStatus=current.getByRole("status").getByText("İki ağız karesi raporla eşleşiyor.",{exact:true});
      const vectorStatus=movement.getByRole("status").getByText("İki ağız hareketi tablosunun sayımı ve ölçüleri raporla eşleşiyor.",{exact:true});
      const images=current.getByRole("img");
      const audit=async(bytes,pin=sha(bytes))=>{
        await reportInput.setInputFiles(file(reportName,bytes));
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
        assert.equal(await panel.count(),0);
        await calibration.getByText("Ortak kadraj makbuzunu ekle (isteğe bağlı)",{exact:true}).click();
        await calibration.getByLabel("Yerel ortak kadraj makbuzu",{exact:true}).setInputFiles(file(rigName,record.rig));
        await calibration.getByLabel("Ortak kadraj için kayıtlı iz",{exact:true}).fill(sha(record.rig));
        await calibration.getByRole("button",{name:"Ortak kadraj izini denetle",exact:true}).press("Enter");
        await panel.waitFor();
        assert.equal(await reportInput.isVisible(),false);
        await disclosure.press("Enter");
      }
      async function selectFiles(record,poseIndex,role,check=true) {
        const row=record.mouth.bicimler[poseIndex];
        const names=["once","sonra"].map(side=>role?row[side].aglar[role].vektor.dosya:row[side].kare.dosya);
        const [before,after]=await Promise.all(names.map(async name=>file(name,await readFile(join(record.reportFolder,name)))));
        await (role?beforeVector:beforeImage).setInputFiles(before);
        await (role?afterVector:afterImage).setInputFiles(after);
        if(check) await (role?verifyVectors:verifyPics).press("Enter");
        return [before,after];
      }
      function waitRevoked(urls){return page.waitForFunction(values=>values.every(src=>window.__mouth.retired.includes(src)),urls);}
      async function rendered() {
        await imageStatus.waitFor();
        assert.equal(await images.count(),2);
        return images.evaluateAll(nodes=>Promise.all(nodes.map(async item=>{
          await item.decode();
          if(item.naturalWidth!==224||item.naturalHeight!==172) throw Error("Unexpected native mouth frame size");
          return item.getAttribute("src");
        })));
      }

      await selectPair(sculpt);
      assert.equal(await approveReport.isDisabled(),true);
      await audit(sculpt.report,"0".repeat(64));
      await panel.getByRole("alert").getByText("Ağız inceleme dosyasının izi kayıtlı onayla eşleşmiyor.",{exact:true}).waitFor();
      await audit(pigment.report);
      await panel.getByRole("alert").getByText("Ağız raporu onaylı ortak kadraj ve iki üretimle eşleşmiyor.",{exact:true}).waitFor();
      const crop=JSON.parse(sculpt.report);
      crop.kadraj.hedef_um[1]++;
      await audit(Buffer.from(JSON.stringify(crop)));
      await panel.getByRole("alert").getByText("Ağız yakın planı onaylı ortak baş bölgesi ve kutularla eşleşmiyor.",{exact:true}).waitFor();

      const forged=JSON.parse(sculpt.report);
      forged.bicimler[1].once.aglar["lip-upper"].ortanca_q++;
      await audit(Buffer.from(JSON.stringify(forged)));
      await accepted.waitFor();
      await pose.selectOption("a");
      await selectFiles(sculpt,1,"lip-upper");
      await movement.getByRole("alert").getByText("İşaretli ağız vektörlerinin ölçümleri onaylı raporla eşleşmiyor.",{exact:true}).waitFor();
      await audit(sculpt.report);
      await accepted.waitFor();
      assert.equal(await pose.inputValue(),"dinlen");
      assert.deepEqual(await pose.locator("option").evaluateAll(nodes=>nodes.map(option=>option.value)),["dinlen","a","e","m"]);
      assert.equal(await movement.count(),0);
      const [,after]=await selectFiles(sculpt,0,null,false);
      await afterImage.setInputFiles({...after,name:"agiz-inceleme.html"});
      await verifyPics.press("Enter");
      await current.getByRole("alert").waitFor();
      await afterImage.setInputFiles(after);
      await verifyPics.press("Enter");
      const neutral=await rendered();
      const figures=current.locator(".story-mouth-figures");
      assert.equal(await figures.evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(" ").length),width===390?1:2);
      assert.ok(await figures.evaluate(node=>node.scrollWidth<=node.clientWidth+2));

      await pose.selectOption("a");
      await waitRevoked(neutral);
      assert.equal(await images.count(),0);
      await selectFiles(sculpt,1,null);
      const poseA=await rendered();
      await selectFiles(sculpt,1,"lip-upper");
      await vectorStatus.waitFor();
      const peak=movement.getByRole("row",{name:/^En büyük yer değiştirme /});
      const oldPeak=aSculpt.once.aglar["lip-upper"].tepe_q, nextPeak=aSculpt.sonra.aglar["lip-upper"].tepe_q;
      const mm=new Intl.NumberFormat("tr-TR",{minimumFractionDigits:1,maximumFractionDigits:1});
      assert.deepEqual(await peak.getByRole("cell").allTextContents(),[mm.format(oldPeak/10)+" mm",mm.format(nextPeak/10)+" mm"]);
      await part.selectOption("lip-lower");
      await page.evaluate(()=>{window.__mouth.delayed="once-a-lip-lower.i16";window.__mouth.resume=null;});
      await selectFiles(sculpt,1,"lip-lower");
      await page.waitForFunction(()=>window.__mouth.resume!==null);
      const beforeRead=await page.evaluate(()=>window.__mouth.reads.length);
      assert.equal(await verifyVectors.evaluate(button=>document.activeElement===button),true);
      assert.equal(await verifyVectors.getAttribute("aria-disabled"),"true");
      await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(()=>window.__mouth.reads.length),beforeRead);
      await part.selectOption("lip-seam");
      await page.evaluate(()=>window.__mouth.resume());
      await selectFiles(sculpt,1,"lip-seam");
      await vectorStatus.waitFor();
      assert.equal(await page.evaluate(()=>window.__mouth.reads.length),beforeRead+2);
      assert.equal(await images.count(),2,"switching only the mesh measurement should keep the selected pose images");

      await disclosure.evaluate(node=>{node.click();node.click();});
      await waitRevoked(poseA);
      await pose.waitFor();
      assert.equal(await pose.inputValue(),"dinlen");
      assert.equal(await images.count(),0);
      await selectFiles(sculpt,0,null);
      const oldScope=await rendered();
      await calibration.getByLabel("Ortak kadraj için kayıtlı iz",{exact:true}).fill("");
      await panel.waitFor({state:"detached"});
      await waitRevoked(oldScope);

      await selectPair(pigment);
      await audit(pigment.report);
      await accepted.waitFor();
      await pose.selectOption("a");
      await selectFiles(pigment,1,null);
      const colorOnly=await rendered();
      await selectFiles(pigment,1,"lip-upper");
      await vectorStatus.waitFor();
      const control=await peak.getByRole("cell").allTextContents();
      assert.equal(control[0],control[1],"native pigment-only control preserves the signed motion");
      await current.getByRole("button",{name:"Ağız karelerini temizle",exact:true}).press("Enter");
      await waitRevoked(colorOnly);
      assert.equal(await beforeImage.evaluate(input=>document.activeElement===input),true);
      assert.deepEqual(outside,[]);
      assert.deepEqual(writes,[]);
      assert.deepEqual(errors,[]);
      console.log(`PASS ${width}: real Blender neutral and posed images, changed signed sculpt movement and pigment-only control, no stale bytes or images.`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
