/** The actual authoring portal consumes native, precomputed Blender swatches, not a local mock renderer. */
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
const receiptName="aura-portre-inceleme.json", rigName="aura-portre-cifti.json", reportName="aura-portre-malzeme.json";
const starter=process.env.AURA_NATIVE_MATERIAL_FIXTURES;
assert.ok(starter,"Two real Blender fixture pairs (pigment and sculpt controls) are required.");
const readCase=async variant=>{
  const pairFolder=join(starter,variant+"-pair"), reportFolder=join(starter,variant+"-report");
  const [before,after,rig,report]=await Promise.all([
    join(pairFolder,"once",receiptName),join(pairFolder,"sonra",receiptName),join(pairFolder,rigName),join(reportFolder,reportName),
  ].map(path=>readFile(path)));
  const pins=JSON.parse(rig), material=JSON.parse(report);
  assert.equal(pins.oyku_sha256,sha(story));
  assert.equal(pins.once.makbuz_sha256,sha(before));
  assert.equal(pins.sonra.makbuz_sha256,sha(after));
  assert.equal(material.cift_sha256,sha(rig));
  return {before,after,rig,report,material,pins,reportFolder};
};
function file(name,buffer) {return {name,buffer,mimeType:name.endsWith(".png")?"image/png":"application/json"};}
const realPigment=await readCase("pigment"), realSculpt=await readCase("sculpt");
assert.notEqual(realPigment.material.sonra_glb_sha256,realSculpt.material.sonra_glb_sha256);
assert.deepEqual(realPigment.material.alanlar.filter(row=>row.degisen.length).map(row=>row.kimlik),["hair","brow"]);
assert.equal(realSculpt.material.alanlar.every(row=>!row.degisen.length&&row.once.numune.sha256===row.sonra.numune.sha256),true);
assert.equal(realPigment.material.alanlar[1].numune_farki.esik_ustu,4096);

try {
  for(const width of [1280,390]) {
    const page=await browser.newPage({viewport:{width,height:800},hasTouch:width===390,serviceWorkers:"block",
      forcedColors:width===390?"active":"none",reducedMotion:"reduce"});
    try {
      page.setDefaultTimeout(7500);
      const outside=[],writes=[],errors=[];
      page.on("pageerror",error=>errors.push(error.message));
      await page.addInitScript(()=>{
        const stats=window.__material={made:[],retired:[],delayed:"",resume:null,reads:[]};
        const make=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL), nativeRead=File.prototype.arrayBuffer;
        URL.createObjectURL=blob=>{const url=make(blob);if(blob.type==="image/png")stats.made.push(url);return url;};
        URL.revokeObjectURL=url=>{if(stats.made.includes(url))stats.retired.push(url);revoke(url);};
        File.prototype.arrayBuffer=function(){
          stats.reads.push(this.name);
          if(this.name!==stats.delayed)return nativeRead.call(this);
          stats.delayed="";
          return new Promise(resolve=>{stats.resume=()=>resolve(nativeRead.call(this));});
        };
        navigator.mediaDevices.getUserMedia=()=>{throw Error("No hardware in the material test");};
        navigator.mediaDevices.getDisplayMedia=()=>{throw Error("No screen capture in the material test");};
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
      await actor.selectOption(realPigment.pins.karakter);
      const review=studio.getByRole("region",{name:"Kaydedilmiş portre kareleri",exact:true});
      await review.getByRole("button",{name:"Kaydedilmiş kareleri incele",exact:true}).click();
      await review.getByRole("radio",{name:"İki teslimde önce ve sonra",exact:true}).check();
      const delivery=review.getByRole("region",{name:"Önce ve sonra portre teslimleri",exact:true});
      const comparison=delivery.getByRole("region",{name:"Aynı açıda önce ve sonra",exact:true});
      const calibration=comparison.getByRole("region",{name:"Ortak kadraj makbuzu",exact:true});
      const panel=comparison.getByRole("region",{name:"Ortak kadrajda portre malzemesi",exact:true});
      const disclosure=panel.getByText("Portre malzemesi raporunu aç (isteğe bağlı)",{exact:true});
      const reportInput=panel.getByLabel("Yerel portre malzemesi raporu",{exact:true});
      const reportPin=panel.getByLabel("Malzeme raporu için kayıtlı iz",{exact:true});
      const approveReport=panel.getByRole("button",{name:"Malzeme raporu izini denetle",exact:true});
      const accepted=panel.getByRole("status").getByText("Malzeme raporu ortak kadraj ve iki üretimle eşleşiyor.",{exact:true});
      const selected=panel.getByRole("region",{name:"Seçili portre malzemesi",exact:true});
      const slot=panel.getByRole("combobox",{name:"Portre malzemesi bölgesi",exact:true});
      const filter=panel.getByRole("checkbox",{name:"Yalnız katsayısı değişen bölgeler",exact:true});
      const beforeImage=selected.getByLabel("Önceki malzeme PNG numunesi",{exact:true});
      const afterImage=selected.getByLabel("Sonraki malzeme PNG numunesi",{exact:true});
      const verifyPics=selected.getByRole("button",{name:"İki malzeme numunesini denetle",exact:true});
      const both=selected.getByRole("status").getByText("İki PNG’nin izi ve merkez ölçümleri raporla eşleşiyor.",{exact:true});
      const images=selected.getByRole("img");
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
      async function selectSwatches(record,index,check=true) {
        const row=record.material.alanlar[index];
        const [before,after]=await Promise.all([row.once.numune.dosya,row.sonra.numune.dosya].map(
          async name=>file(name,await readFile(join(record.reportFolder,name)))));
        await beforeImage.setInputFiles(before);
        await afterImage.setInputFiles(after);
        if(check) await verifyPics.press("Enter");
        return [before,after];
      }
      function waitRevoked(urls) {return page.waitForFunction(values=>values.every(src=>window.__material.retired.includes(src)),urls);}
      async function rendered() {
        await both.waitFor();
        assert.equal(await images.count(),2);
        return images.evaluateAll(nodes=>Promise.all(nodes.map(async item=>{
          await item.decode();
          if(item.naturalWidth!==128||item.naturalHeight!==128) throw Error("Unexpected native swatch size");
          return item.getAttribute("src");
        })));
      }

      await selectPair(realPigment);
      assert.equal(await approveReport.isDisabled(),true);
      await audit(realPigment.report,"0".repeat(64));
      await panel.getByRole("alert").getByText("Malzeme raporunun izi kayıtlı onayla eşleşmiyor.",{exact:true}).waitFor();
      await audit(realSculpt.report);
      await panel.getByRole("alert").getByText("Malzeme raporu onaylı ortak kadraj ve iki üretimle eşleşmiyor.",{exact:true}).waitFor();
      const forged=JSON.parse(realPigment.report);
      forged.alanlar[1].numune_farki.ortalama_q++;
      await audit(Buffer.from(JSON.stringify(forged)));
      await accepted.waitFor();
      assert.equal(await slot.inputValue(),"hair");
      assert.deepEqual(await slot.locator("option").evaluateAll(nodes=>nodes.map(option=>option.value)),["hair","brow"]);
      await selectSwatches(realPigment,1);
      await selected.getByRole("alert").getByText("Malzeme PNG merkez ölçümleri onaylı raporla eşleşmiyor.",{exact:true}).waitFor();
      assert.equal(await images.count(),0);
      await page.evaluate(()=>{window.__material.delayed="aura-portre-malzeme.json";window.__material.resume=null;});
      await audit(realPigment.report);
      await page.waitForFunction(()=>window.__material.resume!==null);
      const reportReads=await page.evaluate(()=>window.__material.reads.length);
      assert.equal(await approveReport.evaluate(button=>document.activeElement===button),true);
      assert.equal(await approveReport.getAttribute("aria-disabled"),"true");
      await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(()=>window.__material.reads.length),reportReads);
      await page.evaluate(()=>window.__material.resume());
      await accepted.waitFor();
      await panel.getByText("2/8 bölgede raporlanan malzeme katsayısı değişti.",{exact:true}).waitFor();
      const [,after]=await selectSwatches(realPigment,1,false);
      await afterImage.setInputFiles({...after,name:"malzeme-inceleme.html"});
      await verifyPics.press("Enter");
      await selected.getByRole("alert").waitFor();
      await afterImage.setInputFiles(after);
      await verifyPics.press("Enter");
      const pigmentUrls=await rendered();
      const swatch=selected.locator(".story-material-figures");
      assert.equal(await swatch.evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(" ").length),width===390?1:2);
      assert.ok(await swatch.evaluate(node=>node.scrollWidth<=node.clientWidth+2));
      await selected.getByRole("checkbox",{name:"Ölçülen 64 × 64 pikseli işaretle",exact:true}).check();
      const markers=swatch.locator(".story-material-image-center");
      assert.equal(await markers.count(),2);
      for(const marker of await markers.all()){
        assert.ok(await marker.evaluate(node=>{
          const outer=node.parentElement.getBoundingClientRect(), inner=node.getBoundingClientRect();
          return Math.abs(inner.width/outer.width-.5)<.015&&Math.abs((inner.left-outer.left)/outer.width-.25)<.015;
        }));
      }
      await slot.selectOption("brow");
      await waitRevoked(pigmentUrls);
      await selectSwatches(realPigment,2,false);
      await page.evaluate(()=>{window.__material.delayed="03-once.png";window.__material.resume=null;});
      await verifyPics.press("Enter");
      await page.waitForFunction(()=>window.__material.resume!==null);
      const reading=await page.evaluate(()=>window.__material.reads.length);
      assert.equal(await verifyPics.evaluate(button=>document.activeElement===button),true);
      assert.equal(await verifyPics.getAttribute("aria-disabled"),"true");
      await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(()=>window.__material.reads.length),reading);
      await filter.uncheck();
      await slot.selectOption("face");
      await page.evaluate(()=>window.__material.resume());
      await selectSwatches(realPigment,0);
      const unchangedFace=await rendered();
      assert.equal(await page.evaluate(()=>window.__material.reads.length),reading+2,
        "an old material must not read its second swatch after the region changes");
      await disclosure.evaluate(node=>{node.click();node.click();});
      await waitRevoked(unchangedFace);
      await slot.waitFor();
      assert.equal(await images.count(),0);
      assert.equal(await verifyPics.isDisabled(),true);

      await selectSwatches(realPigment,1);
      const closeScope=await rendered();
      const calibrationPin=calibration.getByLabel("Ortak kadraj için kayıtlı iz",{exact:true});
      await calibrationPin.fill("");
      await panel.waitFor({state:"detached"});
      await waitRevoked(closeScope);

      await selectPair(realSculpt);
      await audit(realSculpt.report);
      await accepted.waitFor();
      await panel.getByText("İncelenen sekiz bölgenin malzeme katsayıları aynı. Bu, yüz biçiminin değişmediği anlamına gelmez.",{exact:true}).waitFor();
      assert.equal(await filter.isDisabled(),true);
      assert.equal(await slot.locator("option").count(),8);
      await slot.selectOption("hair");
      await selectSwatches(realSculpt,1);
      const sculptUrls=await rendered();
      await selected.getByText("0 / 4.096",{exact:true}).waitFor();
      await selected.getByRole("button",{name:"Malzeme numunelerini temizle",exact:true}).press("Enter");
      await waitRevoked(sculptUrls);
      assert.equal(await beforeImage.evaluate(input=>document.activeElement===input),true);
      assert.deepEqual(outside,[]);
      assert.deepEqual(writes,[]);
      assert.deepEqual(errors,[]);
      console.log(`PASS ${width}: genuine Blender pigment differs; sculpt material unchanged; exact paired swatch pixels, clear/focus and stale-scope fencing.`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
