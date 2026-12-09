/** Packaged portal independently replays exact two-revision native mouth mark evidence. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sha } from "../tests/fixtures/portrait-sheet-files.mjs";

const origin=new URL(process.env.AURA_PREVIEW_URL);
assert.equal(origin.protocol,"http:");
assert.equal(origin.hostname,"127.0.0.1");
const native=process.env.AURA_NATIVE_MOUTH_FOLLOWUP;
assert.ok(native,"Two actual Blender dockets and the independently produced follow-up required.");
const receiptName="aura-portre-agiz-isaretleri.json",rgbName="aura-portre-agiz-rgb.json",followName="aura-portre-agiz-izlem.json";
const readCase=async variant=>{
  const folder=join(native,variant+"-marks");
  const receipt=await readFile(join(folder,receiptName));
  const parsed=JSON.parse(receipt);
  const pictures=await Promise.all(parsed.isaretler.map(({levha})=>readFile(join(folder,levha.dosya))));
  const rgb=await readFile(join(native,variant+"-rgb",rgbName)), parent=JSON.parse(rgb);
  assert.equal(sha(rgb),parsed.kaynak.rgb_sha256);
  return {parsed,receipt,pictures,rgb,parent};
};
const lip=await readCase("lip-color"), pigment=await readCase("pigment");
const follow=await readFile(join(native,"izlem",followName)), expected=JSON.parse(follow);
assert.equal(expected.onceki.isaret_sha256,sha(lip.receipt));
assert.equal(expected.yeni.isaret_sha256,sha(pigment.receipt));
assert.deepEqual(expected.isaretler.map(mark=>[mark.bicim,...mark.kare_xy,mark.notre_gore.merkez.onceki_uzaklik,
  mark.notre_gore.merkez.yeni_uzaklik]),[["e",68,87,109,0],["a",68,87,63,0]]);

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
        const stats=window.__follow={made:[],retired:[],delayed:"",resume:null,reads:[]};
        const make=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL), read=File.prototype.arrayBuffer;
        URL.createObjectURL=blob=>{const url=make(blob);if(blob.type==="image/png")stats.made.push(url);return url;};
        URL.revokeObjectURL=url=>{if(stats.made.includes(url))stats.retired.push(url);revoke(url);};
        File.prototype.arrayBuffer=function(){
          stats.reads.push(this.name);
          if(this.name!==stats.delayed)return read.call(this);
          stats.delayed="";
          return new Promise(resolve=>{stats.resume=()=>resolve(read.call(this));});
        };
        navigator.mediaDevices.getUserMedia=()=>{throw Error("No hardware in the offline follow-up test");};
        navigator.mediaDevices.getDisplayMedia=()=>{throw Error("No display capture in the offline follow-up test");};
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
      const dock=studio.getByRole("region",{name:"Ortak başlangıçtan ağız izlemi",exact:true});
      const toggle=dock.getByRole("button",{name:"İki ağız revizyonunu karşılaştır",exact:true});
      const open=()=>width===390?toggle.tap():toggle.press("Enter");
      const close=dock.getByRole("button",{name:"Ağız izleminden çık",exact:true});
      const previous=dock.getByRole("region",{name:"Önceki adayın yerel kanıtı",exact:true});
      const current=dock.getByRole("region",{name:"Yeni adayın yerel kanıtı",exact:true});
      const compare=dock.getByRole("button",{name:"İki adayı yeniden say ve karşılaştır",exact:true});
      const output=dock.getByRole("region",{name:"Doğrulanmış iki adayın izlemi",exact:true});
      const noStory=studio.getByText("Henüz öykü seçilmedi.",{exact:true});
      const stats=()=>page.evaluate(()=>window.__follow);
      const wantedParent=scope=>scope.getByLabel("Adayın yerel üst görüntü raporu",{exact:true});
      const approveParent=scope=>scope.getByRole("button",{name:"Üst görüntü raporunu işaretlerle eşleştir",exact:true});
      const parentReady=scope=>scope.getByText("Bu adayın görüntü raporu dört kare iziyle işaretlere bağlandı.",{exact:true});
      const images=output.getByRole("img");
      const verified=output.getByRole("status").getByText(/Kayıtlı izlem makbuzu/);
      const nativePanel=output.getByRole("button",{name:"Yerel izlem makbuzunu karşılaştır (isteğe bağlı)",exact:true});
      const nativeInput=output.getByLabel("Yerel ağız izlem makbuzu",{exact:true});
      const nativePin=output.getByLabel("İzlem makbuzunun kayıtlı izi",{exact:true});
      const nativeCheck=output.getByRole("button",{name:"İzlem makbuzunu yeniden sayımla karşılaştır",exact:true});
      const observe=output.getByRole("combobox",{name:"İzlem işareti",exact:true});
      async function loadBoards(scope,record,{open=true}={}){
        if(open)await scope.getByRole("button",{name:"Aday dosyalarını seç",exact:true}).press("Enter");
        const input=scope.getByLabel("Yerel ağız işareti makbuzu",{exact:true});
        await input.setInputFiles(file(receiptName,record.receipt));
        await scope.getByLabel("Taşınabilir işaret makbuzunun kayıtlı izi",{exact:true}).fill(sha(record.receipt));
        await scope.getByRole("button",{name:"İşaret makbuzu izini denetle",exact:true}).press("Enter");
        await scope.getByLabel("Yerel işaret PNG’leri",{exact:true}).setInputFiles([
          ...photos(record),file("agiz-isaretleri.html",Buffer.from("<script>throw 1</script>")),
        ]);
        await scope.getByRole("button",{name:"Küçük işaret örneklerini yeniden say",exact:true}).press("Enter");
        await scope.getByText("Bu adayın yerel PNG’leri makbuzdan yeniden sayıldı.",{exact:true}).waitFor();
      }
      async function loadParent(scope,source){
        await wantedParent(scope).setInputFiles(file(rgbName,source));
        await approveParent(scope).press("Enter");
      }
      const waitRetired=urls=>page.waitForFunction(values=>values.every(url=>window.__follow.retired.includes(url)),urls);
      const metric=(title,name)=>output.getByRole("region",{name:title,exact:true}).getByRole("row",{name:new RegExp("^"+name)})
        .getByRole("cell").textContent();
      const recomputed=output.getByText(/Başlangıç karelerinin tam izleri ve seçili tüm başlangıç pikselleri/);
      const checkNative=async(bytes,pin=sha(bytes))=>{
        await nativeInput.setInputFiles(file(followName,bytes));await nativePin.fill(pin);await nativeCheck.press("Enter");
      };
      await open();
      assert.equal(await dock.getByRole("heading",{name:"Aynı başlangıç, iki aday",exact:true}).evaluate(node=>document.activeElement===node),true);
      await noStory.waitFor();
      assert.equal(await compare.isDisabled(),true);
      await loadBoards(previous,lip);
      await loadParent(previous,pigment.rgb);
      await previous.getByRole("alert").getByText("Dosyanın tam izi kayıtlı onayla eşleşmiyor.",{exact:true}).waitFor();
      await loadParent(previous,lip.rgb);await parentReady(previous).waitFor();
      assert.equal(await compare.isDisabled(),true);
      await loadBoards(current,lip);
      await loadParent(current,lip.rgb);await parentReady(current).waitFor();
      await compare.press("Enter");
      await dock.getByRole("alert").getByText("İzlem için aynı başlangıçtan çıkan iki ayrı aday gerekli.",{exact:true}).waitFor();
      assert.equal(await output.count(),0);
      await loadBoards(current,pigment,{open:false});
      await loadParent(current,pigment.rgb);await parentReady(current).waitFor();
      await compare.press("Enter");await recomputed.waitFor();
      assert.equal(await output.getByRole("heading").evaluate(node=>document.activeElement===node),true);
      assert.equal(await metric("Nötre göre RGB farkı","Başlangıca merkez uzaklığı"),"109 → 0 ( −109 )");
      assert.equal(await metric("Nötre göre RGB farkı","İki adayın doğrudan merkez farkı"),"109");
      const e=expected.isaretler[0].notre_gore.odaga_uzaklik_degisimi;
      assert.equal(await metric("Nötre göre RGB farkı","Başlangıca yaklaşan"),e.yaklasan+" / 81 piksel");
      assert.equal(await metric("Nötre göre RGB farkı","Eşik içinde kalan"),e.esige_gore_ayni+" / 81 piksel");
      assert.equal(await images.count(),0);
      const view=output.getByRole("button",{name:"İki adayın küçük örneklerini gör",exact:true});
      if(width===390)await view.tap();else await view.press("Enter");
      const shown=await images.evaluateAll(nodes=>Promise.all(nodes.map(async node=>{
        await node.decode();assertDimensions(node);return node.src;
        function assertDimensions(image){if(image.naturalWidth!==20||image.naturalHeight!==20)throw Error("Wrong local sample size");}
      })));
      assert.equal(shown.length,2);
      await observe.selectOption("1");
      assert.equal(await metric("Nötre göre RGB farkı","Başlangıca merkez uzaklığı"),"63 → 0 ( −63 )");
      await waitRetired(shown);
      const alternative=await images.evaluateAll(nodes=>nodes.map(node=>node.src));
      assert.ok(alternative.every(url=>!shown.includes(url)));
      for(const table of await output.getByRole("table").all()) assert.ok(await table.evaluate(node=>node.scrollWidth<=node.clientWidth+2));

      await nativePanel.press("Enter");
      await checkNative(follow,"0".repeat(64));
      await output.getByRole("alert").getByText("Dosyanın tam izi kayıtlı onayla eşleşmiyor.",{exact:true}).waitFor();
      const fake=JSON.parse(follow);fake.isaretler[0].notre_gore.iki_aday_dogrudan.ortalama_q++;
      await checkNative(Buffer.from(JSON.stringify(fake)));
      await output.getByRole("alert").getByText("İzlem makbuzu onaylı iki incelemeden yeniden hesaplanan sonuçlarla eşleşmiyor.",{exact:true}).waitFor();
      await checkNative(follow);
      await verified.waitFor();

      await page.evaluate(name=>{window.__follow.delayed=name;window.__follow.resume=null;},followName);
      await nativeCheck.press("Enter");
      await page.waitForFunction(()=>window.__follow.resume!==null);
      assert.equal(await nativeCheck.evaluate(button=>document.activeElement===button),true);
      const held=(await stats()).reads.length;
      await page.keyboard.press("Enter");
      assert.equal((await stats()).reads.length,held);
      await current.getByLabel("Taşınabilir işaret makbuzunun kayıtlı izi",{exact:true}).fill("");
      await output.waitFor({state:"detached"});
      await waitRetired(alternative);
      await page.evaluate(()=>window.__follow.resume());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal((await stats()).reads.length,held);
      assert.ok(!(await stats()).reads.includes("agiz-isaretleri.html"));
      assert.deepEqual(outside,[]);
      assert.deepEqual(writes,[]);
      assert.deepEqual(errors,[]);
      await close.press("Enter");
      assert.equal(await toggle.evaluate(node=>document.activeElement===node),true);
      await noStory.waitFor();
      console.log(`PASS ${width}: real native E 109→0 and A 63→0; exact two marked dockets/parents/native replay agreed, pinned and stale states fail closed.`);
    } finally {await page.close();}
  }
} finally {await browser.close();}
