/** Packaged studio reads only one explicitly selected fictional character's local artifacts. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdir,mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
const origin=new URL(process.env.AURA_PREVIEW_URL);
assert.equal(origin.protocol,"http:");assert.equal(origin.hostname,"127.0.0.1");
const dir=process.env.AURA_NATIVE_SINGLE_CHARACTER;assert.ok(dir);
const read=name=>readFile(join(dir,name));
const manifestName="aura-karakter-yerel-inceleme.json";
const [manifest,story,png,glb]=await Promise.all([manifestName,"oyku.json","karakter.png","karakter.glb"].map(read));
const doc=JSON.parse(manifest),pin=bytes=>createHash("sha256").update(bytes).digest("hex");
assert.equal(doc.oyku_sha256,pin(story));
const delivery=["karakter.blend","karakter.glb","karakter.png"].map(name=>resolve(dir,name));
for(const [role,file] of [["blend",delivery[0]],["glb",delivery[1]],["goruntu",delivery[2]]])
  assert.equal(pin(await readFile(file)),doc.dosyalar[role].sha256);
const rawPortrait=JSON.parse(await readFile(new URL("../../core/tests/fixtures/son-seferin-portreleri.json",import.meta.url)));
const basePortrait=rawPortrait.portreler.find(row=>row.karakter===doc.karakter)??rawPortrait.portreler[0];
const actorPortrait={...basePortrait,karakter:doc.karakter,sac_dokusu:"duz",sac_ayrimi:"orta",sac_hacmi:105};
const draft=Buffer.from(JSON.stringify({surum:2,portreler:[actorPortrait]}));
const json=(name,buffer)=>({name,buffer,mimeType:"application/json"});
const {chromium}=await import(pathToFileURL(process.env.AURA_BROWSER_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});
const scratch=await mkdtemp(join(tmpdir(),"character-pick-regression-"));
const duplicate=join(scratch,"copy","karakter.png"), altered=join(scratch,"changed","karakter.glb");
try {
  await mkdir(join(scratch,"copy"));await mkdir(join(scratch,"changed"));
  await writeFile(duplicate,png);
  const tampered=Buffer.from(glb);tampered[tampered.length-1]^=1;
  await writeFile(altered,tampered);
  for(const width of [390,1280]){
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:"block",hasTouch:width===390,
      forcedColors:width===390?"active":"none",reducedMotion:"reduce"});
    try {
      const page=await context.newPage(), writes=[],external=[],errors=[];
      page.setDefaultTimeout(7500);
      page.on("pageerror",error=>errors.push(error.message));
      await page.addInitScript(()=>{
        const stats=window.__character={reads:[],made:[],retired:[],delayed:"",resume:null};
        const read=File.prototype.arrayBuffer,make=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
        File.prototype.arrayBuffer=function(){
          stats.reads.push(this.name);
          if(this.name!==stats.delayed)return read.call(this);
          stats.delayed="";
          return new Promise(resolve=>{stats.resume=()=>resolve(read.call(this));});
        };
        URL.createObjectURL=blob=>{const url=make(blob);if(blob.type==="image/png")stats.made.push(url);return url;};
        URL.revokeObjectURL=url=>{if(stats.made.includes(url))stats.retired.push(url);revoke(url);};
        navigator.mediaDevices.getUserMedia=()=>{throw Error("No hardware in the offline character fixture");};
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
      const visual=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
      if(!await visual.isVisible()){
        const dismiss=page.getByRole("button",{name:"Kısayolları kapat",exact:true});
        if(await dismiss.isVisible())await dismiss.press("Enter");
        await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).press("Enter");
      }
      await visual.click();
      const studio=page.getByRole("region",{name:"Öykü portre atölyesi",exact:true});
      await studio.getByRole("button",{name:"Portre atölyesini aç",exact:true}).click();
      await studio.getByLabel("Portre öyküsü dosyası seç",{exact:true}).setInputFiles(json("oyku.json",story));
      await studio.getByRole("status").getByText(/öykü karakteri bulundu/u).waitFor();
      await studio.getByLabel("Portre taslağı aç",{exact:true}).setInputFiles(json("portre.json",draft));
      await studio.getByRole("status").getByText(/Portre taslağı açıldı/u).waitFor();
      await studio.getByRole("combobox",{name:"Öykü karakteri",exact:true}).selectOption(doc.karakter);
      await studio.getByRole("button",{name:"Portre planını incele",exact:true}).click();
      const panel=studio.getByRole("region",{name:"Tek karakterin yerel dosyaları",exact:true});
      const toggle=panel.getByRole("button",{name:"Bir karakterin yerel teslimini incele",exact:true});
      const close=panel.getByRole("button",{name:"Yerel karakter incelemesini kapat",exact:true});
      const report=panel.getByLabel("Tek karakterin yerel bildirimi",{exact:true});
      const hash=panel.getByLabel("Yerel karakter bildiriminin kayıtlı izi",{exact:true});
      const accept=panel.getByRole("button",{name:"Yerel karakter bildirimini karşılaştır",exact:true});
      const assets=panel.getByLabel("Yerel Blender, GLB ve PNG dosyaları",{exact:true});
      const verify=panel.getByRole("button",{name:"Üç yerel dosyayı karşılaştır",exact:true});
      const output=panel.getByRole("region",{name:"Yerel karakter görüntüsü",exact:true});
      assert.equal(await report.count(),0);
      if(width===390)await toggle.tap();else await toggle.press("Enter");
      assert.equal(await report.evaluate(node=>document.activeElement===node),true);
      await panel.getByText(/üretim makbuzu yerine geçmez/u).waitFor();
      async function submit(data,digest=pin(data)){
        await report.setInputFiles(json(manifestName,data));await hash.fill(digest);await accept.press("Enter");
      }
      await submit(manifest,"0".repeat(64));
      await panel.getByRole("alert").getByText(/tam izi bildirimle eşleşmiyor/u).waitFor();
      await submit(Buffer.from(JSON.stringify({...doc,karakter:"baska"})));
      await panel.getByRole("alert").getByText(/bu seçili karakter ve öyküyle/u).waitFor();
      await submit(Buffer.from(JSON.stringify({...doc,oyku_sha256:"6".repeat(64)})));
      await panel.getByRole("alert").getByText(/bu seçili karakter ve öyküyle/u).waitFor();
      await submit(manifest);
      await assets.waitFor();
      const before=await page.evaluate(()=>window.__character.reads.length);
      await assets.setInputFiles([delivery[0],duplicate,delivery[2]]);
      await panel.getByRole("alert").getByText(/üç sabit adlı dosyayı/u).waitFor();
      assert.equal(await verify.isDisabled(),true);
      assert.equal(await page.evaluate(()=>window.__character.reads.length),before);
      await assets.setInputFiles([delivery[0],altered,delivery[2]]);
      await verify.press("Enter");
      await panel.getByRole("alert").getByText(/tam izi bildirimle eşleşmiyor/u).waitFor();
      assert.equal(await output.count(),0);
      await assets.setInputFiles(delivery);
      await verify.press("Enter");
      await output.getByRole("status").getByText(/Üç yerel dosyanın izleri eşleşti/u).waitFor();
      const displayed=await output.getByRole("img").evaluate(async item=>{
        await item.decode();return [item.src,item.naturalWidth,item.naturalHeight,item.width,item.height];
      });
      assert.deepEqual(displayed.slice(1,3),[doc.dosyalar.goruntu.genislik,doc.dosyalar.goruntu.yukseklik]);
      assert.match(displayed[0],/^blob:/u);
      assert.ok(Math.abs(displayed[3]/displayed[4]-displayed[1]/displayed[2])<.025);
      await output.getByText(/PNG’nin bu modelden üretildiğini/u).waitFor();
      assert.ok(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth+2));

      await page.evaluate(()=>{window.__character.delayed="karakter.blend";window.__character.resume=null;});
      await assets.setInputFiles(delivery);
      await page.waitForFunction(src=>window.__character.retired.includes(src),displayed[0]);
      await verify.press("Enter");
      await page.waitForFunction(()=>window.__character.resume!==null);
      const pending=await page.evaluate(()=>window.__character.reads.length);
      assert.equal(await verify.getAttribute("aria-disabled"),"true");
      assert.equal(await verify.evaluate(node=>document.activeElement===node),true);
      await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(()=>window.__character.reads.length),pending);
      await close.press("Enter");
      assert.equal(await toggle.evaluate(node=>document.activeElement===node),true);
      await page.evaluate(()=>window.__character.resume());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await page.evaluate(()=>window.__character.reads.length),pending);
      assert.equal(await output.count(),0);
      assert.deepEqual([errors,external,writes],[[],[],[]]);
      console.log(`PASS ${width}: real Blender/GLB/PNG selected locally for ${doc.karakter}, exact scope and data, no production or network writes.`);
    }finally{await context.close();}
  }
}finally{await browser.close();await rm(scratch,{recursive:true,force:true});}
