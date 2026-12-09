/** Packaged portal replays fixed local mouth-mark evidence without the originating story or Blender files. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sha } from "../tests/fixtures/portrait-sheet-files.mjs";

const origin=new URL(process.env.AURA_PREVIEW_URL);
assert.equal(origin.protocol,"http:");
assert.equal(origin.hostname,"127.0.0.1");
const native=process.env.AURA_NATIVE_MOUTH_DOCKETS;
assert.ok(native,"Actual Blender lip-color and pigment control dockets required.");
const receiptName="aura-portre-agiz-isaretleri.json";
const readCase=async variant=>{
  const folder=join(native,variant+"-marks");
  const receipt=await readFile(join(folder,receiptName));
  const parsed=JSON.parse(receipt);
  const pictures=await Promise.all(parsed.isaretler.map(({levha})=>readFile(join(folder,levha.dosya))));
  return {parsed,receipt,pictures};
};
const lip=await readCase("lip-color"), pigment=await readCase("pigment");
assert.equal(lip.parsed.karakter,"ipek");
assert.deepEqual(lip.parsed.isaretler.map(mark=>[mark.bicim,...mark.kare_xy,mark.merkez.notre_gore]),
  [["e",68,87,109],["a",68,87,63]]);
assert.ok(pigment.parsed.isaretler.every(({merkez})=>merkez.notre_gore<12));

const {chromium}=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});
const file=(name,buffer)=>({name,buffer,mimeType:name.endsWith(".png")?"image/png":name.endsWith(".html")?"text/html":"application/json"});
const photos=({parsed,pictures})=>parsed.isaretler.map(({levha},i)=>file(levha.dosya,pictures[i]));

try {
  for(const width of [1280,390]) {
    const page=await browser.newPage({viewport:{width,height:800},hasTouch:width===390,serviceWorkers:"block",
      forcedColors:width===390?"active":"none",reducedMotion:"reduce"});
    try {
      page.setDefaultTimeout(7500);
      const outside=[],writes=[],errors=[];
      page.on("pageerror",error=>errors.push(error.message));
      await page.addInitScript(()=>{
        const stats=window.__docket={made:[],retired:[],delayed:"",resume:null,reads:[]};
        const make=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL), read=File.prototype.arrayBuffer;
        URL.createObjectURL=blob=>{const url=make(blob);if(blob.type==="image/png")stats.made.push(url);return url;};
        URL.revokeObjectURL=url=>{if(stats.made.includes(url))stats.retired.push(url);revoke(url);};
        File.prototype.arrayBuffer=function(){
          stats.reads.push(this.name);
          if(this.name!==stats.delayed)return read.call(this);
          stats.delayed="";
          return new Promise(resolve=>{stats.resume=()=>resolve(read.call(this));});
        };
        navigator.mediaDevices.getUserMedia=()=>{throw Error("No hardware in the portable browser test");};
        navigator.mediaDevices.getDisplayMedia=()=>{throw Error("No display capture in the portable browser test");};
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
      const dock=studio.getByRole("region",{name:"Taşınabilir ağız işaretleri",exact:true});
      const toggle=dock.getByRole("button",{name:"Taşınabilir ağız işaretlerini incele",exact:true});
      const open=()=>width===390?toggle.tap():toggle.press("Enter");
      const close=dock.getByRole("button",{name:"Taşınabilir işaret incelemesini kapat",exact:true});
      const report=dock.getByLabel("Yerel ağız işareti makbuzu",{exact:true});
      const pin=dock.getByLabel("Taşınabilir işaret makbuzunun kayıtlı izi",{exact:true});
      const accept=dock.getByRole("button",{name:"İşaret makbuzu izini denetle",exact:true});
      const picked=dock.getByLabel("Yerel işaret PNG’leri",{exact:true});
      const verify=dock.getByRole("button",{name:"Küçük işaret örneklerini yeniden say",exact:true});
      const output=dock.getByRole("region",{name:"Doğrulanmış yerel işaret örnekleri",exact:true});
      const observed=dock.getByText("Yerel örneklerin merkez ve çevre ölçüleri PNG’lerden yeniden sayıldı. Kaynak kareler açılmadı.",{exact:true});
      const noStory=studio.getByText("Henüz öykü seçilmedi.",{exact:true});
      async function audit(receipt,expected=sha(receipt)) {
        await report.setInputFiles(file(receiptName,receipt));
        await pin.fill(expected);
        await accept.press("Enter");
      }
      async function decodeImages() {
        await observed.waitFor();
        return await output.getByRole("img").evaluateAll(async images=>Promise.all(images.map(async image=>{
          await image.decode();
          if(image.naturalWidth!==20||image.naturalHeight!==20)throw Error("Unexpected native sample dimensions");
          return image.src;
        })));
      }
      const waitRetired=urls=>page.waitForFunction(values=>values.every(url=>window.__docket.retired.includes(url)),urls);
      const rejected=text=>dock.getByRole("alert").getByText(text,{exact:true}).waitFor();
      const lipPhotos=photos(lip);
      await open();
      assert.equal(await report.evaluate(input=>document.activeElement===input),true);
      await noStory.waitFor();
      await dock.getByText(/örneklerin asıl Blender karelerinden çıkarıldığını kanıtlamaz/).waitFor();
      await audit(lip.receipt,"0".repeat(64));
      await rejected("İşaret makbuzu kayıtlı izle eşleşmiyor.");
      const corrupt=JSON.parse(lip.receipt);
      corrupt.isaretler[0].kare_xy[0]++;
      await audit(Buffer.from(JSON.stringify(corrupt)));
      await rejected("İşaretin yerel ve tam kare konumu uyuşmuyor.");
      const bad=JSON.parse(lip.receipt);bad.isaretler[0].cevre.ham.ortalama_q++;
      await audit(Buffer.from(JSON.stringify(bad)));
      await picked.waitFor();
      await picked.setInputFiles(lipPhotos);
      await verify.press("Enter");
      await rejected("Yerel işaretin pikselleri makbuzdaki merkez ve çevre ölçüleriyle eşleşmiyor.");
      assert.equal(await output.count(),0);
      const canonical=JSON.parse(lip.receipt), modified=Buffer.from(lip.pictures[0]);
      modified[modified.length-1]^=1;
      canonical.isaretler[0].levha.sha256=sha(modified);
      await audit(Buffer.from(JSON.stringify(canonical)));
      await picked.setInputFiles([file("01-isaret.png",modified),lipPhotos[1]]);
      await verify.press("Enter");
      await rejected("İşaret levhası dört 9 × 9 piksel örneğinden oluşan kanonik RGB PNG olmalı.");
      assert.equal(await output.count(),0);
      await audit(lip.receipt);
      await picked.waitFor();
      const pending=await page.evaluate(()=>window.__docket.reads.length);
      await picked.setInputFiles([lipPhotos[0]]);
      assert.equal(await verify.isDisabled(),true);
      await picked.setInputFiles([...lipPhotos,lipPhotos[0]]);
      await rejected("Beklenen aynı adlı işaret PNG’si birden çok kez seçildi.");
      assert.equal(await page.evaluate(()=>window.__docket.reads.length),pending);
      await picked.setInputFiles([...lipPhotos,file("agiz-isaretleri.html",Buffer.from("<script>throw 1</script>")),
        file("once-e.png",Buffer.from("original PNG not needed"))]);
      await dock.getByText(/Listede olmayan 2 dosya okunmayacak/).waitFor();
      await verify.press("Enter");
      const images=await decodeImages();
      assert.equal(images.length,2);
      assert.deepEqual(await page.evaluate(start=>window.__docket.reads.slice(start),pending),["01-isaret.png","02-isaret.png"]);
      const e=output.getByRole("article",{name:"İşaret 1: E · Malzeme",exact:true});
      const a=output.getByRole("article",{name:"İşaret 2: A · Dudak kapanışı",exact:true});
      await e.getByText("Tam kare pikseli (68, 87). Ham fark: 109. Nötre göre fark: 109 kanal kodu.",{exact:true}).waitFor();
      await a.getByText("Tam kare pikseli (68, 87). Ham fark: 63. Nötre göre fark: 63 kanal kodu.",{exact:true}).waitFor();
      assert.deepEqual(await e.getByRole("row",{name:/^Sonra · seçili biçim/}).getByRole("cell").allTextContents(),["183","64","78"]);
      assert.deepEqual(await e.getByRole("row",{name:/^Farkı en az 8 olan/}).getByRole("cell").allTextContents(),["65","65"]);
      assert.deepEqual(await a.getByRole("row",{name:/^Farkı en az 8 olan/}).getByRole("cell").allTextContents(),["53","53"]);
      const x=output.getByRole("slider",{name:"Örnekte yatay piksel",exact:true});
      const y=output.getByRole("slider",{name:"Örnekte dikey piksel",exact:true});
      await x.press("ArrowRight");
      await y.press("ArrowUp");
      await output.getByText(/Merkeze göre konum: \(1, 1\)/).waitFor();
      await e.getByText(/Tam kare pikseli \(69, 88\)/).waitFor();await a.getByText(/Tam kare pikseli \(69, 88\)/).waitFor();
      assert.equal(await e.locator(".story-mouth-docket-marker").first().evaluate(node=>node.style.left),"27.5%");
      if(width===390) {
        const rect=await x.boundingBox();
        await x.tap({position:{x:3,y:rect.height/2}});
        assert.ok(Number(await x.getAttribute("aria-valuetext"))<1);
      }
      await output.getByRole("button",{name:"İşaret merkezine dön",exact:true}).press("Enter");
      await e.getByText(/Tam kare pikseli \(68, 87\)/).waitFor();
      for(const card of [e,a])assert.ok(await card.evaluate(node=>node.scrollWidth<=node.clientWidth+2));
      const first=output.getByRole("combobox",{name:"İncelenen işaret",exact:true});
      const second=output.getByRole("combobox",{name:"Karşılaştırılan işaret",exact:true});
      await first.selectOption("2");
      assert.equal(await second.inputValue(),"1","choosing the existing second swaps the review columns");
      await second.selectOption("");
      assert.equal(await output.getByRole("article").count(),1);
      await dock.getByRole("button",{name:"İşaret PNG seçimini temizle",exact:true}).press("Enter");
      await waitRetired(images);
      assert.equal(await output.count(),0);
      assert.equal(await picked.evaluate(node=>document.activeElement===node),true);

      await page.evaluate(()=>{window.__docket.delayed="01-isaret.png";window.__docket.resume=null;});
      await picked.setInputFiles(lipPhotos);
      await verify.press("Enter");
      await page.waitForFunction(()=>window.__docket.resume!==null);
      const held=await page.evaluate(()=>window.__docket.reads.length);
      assert.equal(await verify.getAttribute("aria-disabled"),"true");
      assert.equal(await verify.evaluate(button=>document.activeElement===button),true);
      await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(()=>window.__docket.reads.length),held);
      await close.press("Enter");
      assert.equal(await toggle.evaluate(node=>document.activeElement===node),true);
      await page.evaluate(()=>window.__docket.resume());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await page.evaluate(()=>window.__docket.reads.length),held);
      assert.equal(await output.count(),0);

      await open();
      await audit(pigment.receipt);
      await picked.setInputFiles(photos(pigment));
      await verify.press("Enter");
      const controls=await decodeImages();
      const observedControl=pigment.parsed.isaretler[0].merkez.notre_gore;
      await output.getByText(new RegExp("Nötre göre fark: "+observedControl+" kanal kodu")).first().waitFor();
      await pin.fill("");
      await waitRetired(controls);
      assert.equal(await output.count(),0);
      await noStory.waitFor();
      assert.deepEqual(outside,[]);
      assert.deepEqual(writes,[]);
      assert.deepEqual(errors,[]);
      console.log(`PASS ${width}: portable native docket reviews both independently recounted E=109/A=63, synchronized sample/touch, no original story/HTML, stale cleanup.`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
