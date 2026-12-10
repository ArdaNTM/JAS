/** Packaged studio reads only one explicitly selected fictional character's local artifacts. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdir,mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
import {verifyDerinExpressionPair} from "./lib/verify-derin-expression-pair.mjs";
import {verifyDerinPreview,collectClothingCheckpoint,compareClothingPaint,isCorrectedClothingGlb} from "./lib/verify-inspected-derin-preview.mjs";
import {verifyDerinSkinStudy,SKIN_STUDY_SHA} from "./lib/verify-derin-skin-material-study.mjs";
import {pngChunk} from "../tests/fixtures/portrait-docket-png.mjs";
const origin=new URL(process.env.AURA_PREVIEW_URL);
assert.equal(origin.protocol,"http:");assert.equal(origin.hostname,"127.0.0.1");
const dir=process.env.AURA_NATIVE_SINGLE_CHARACTER;assert.ok(dir);
const read=name=>readFile(join(dir,name));
const manifestName="aura-karakter-yerel-inceleme.json";
const [manifest,story,png,glb]=await Promise.all([manifestName,"oyku.json","karakter.png","karakter.glb"].map(read));
const doc=JSON.parse(manifest),pin=bytes=>createHash("sha256").update(bytes).digest("hex");
const priorClothingDirectory=process.env.AURA_DERIN_CLOTHING_REFERENCE_DIR;
const stockClothing=priorClothingDirectory&&isCorrectedClothingGlb(glb) ? await (async()=>{
  const report=await readFile(join(priorClothingDirectory,manifestName));
  const stockNames=["karakter.blend","karakter.glb","karakter.png"].map(leaf=>resolve(priorClothingDirectory,leaf));
  assert.equal(pin(report),"b56ab1adc9b852192cdae232d8a127d21c604b3850594c19a8001791ce754d69");
  assert.equal(pin(await readFile(stockNames[1])),"e9caf34b7294d3da7a7be23a7d1a83a82f3d9d818496c2b7670d087f526a664d");
  return {report,stockNames};
})():null;
const priorSkinPath=process.env.AURA_DERIN_SKIN_REFERENCE_GLB;
const priorSkin=priorSkinPath&&pin(glb)===SKIN_STUDY_SHA ? await readFile(priorSkinPath):null;
const angleName="aura-karakter-aci-inceleme.json", secondName="uc-ceyrek.png";
const angleSource=process.env.AURA_NATIVE_CHARACTER_ANGLE_RECEIPT;
const angle=angleSource?await readFile(angleSource):null;
const anglePng=angle?await read(secondName):null;
function identicalPixelsDifferentPng(raw){
  const keep=[raw.subarray(0,8)];
  let resolution=false;
  for(let offset=8;offset<raw.length;){
    const end=offset+12+raw.readUInt32BE(offset),type=raw.toString("ascii",offset+4,offset+8);
    if(type==="pHYs")resolution=true;
    else keep.push(raw.subarray(offset,end));
    offset=end;
  }
  if(!resolution)keep.splice(2,0,pngChunk("pHYs",Buffer.from([0,0,14,196,0,0,14,196,1])));
  return Buffer.concat(keep);
}
if(angle&&anglePng) {
  const values=JSON.parse(angle);
  assert.equal(values.teslim_sha256,pin(manifest));
  assert.equal(values.uc_ceyrek.sha256,pin(anglePng));
}
const revisionDir=process.env.AURA_NATIVE_CHARACTER_REVISION;
const [laterDoc,laterPng]=revisionDir?await Promise.all([manifestName,"karakter.png"].map(leaf=>readFile(join(revisionDir,leaf)))):[null,null];
if(laterDoc&&laterPng){
  const revision=JSON.parse(laterDoc);
  assert.equal(revision.karakter,doc.karakter);
  assert.equal(revision.oyku_sha256,doc.oyku_sha256);
  assert.equal(revision.dosyalar.goruntu.sha256,pin(laterPng));
  assert.notEqual(pin(laterPng),pin(png));
}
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
  args:["--no-sandbox","--disable-background-networking","--mute-audio","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const scratch=await mkdtemp(join(tmpdir(),"character-pick-regression-"));
const duplicate=join(scratch,"copy","karakter.png"), altered=join(scratch,"changed","karakter.glb");
try {
  await mkdir(join(scratch,"copy"));await mkdir(join(scratch,"changed"));
  await writeFile(duplicate,png);
  const tampered=Buffer.from(glb);tampered[tampered.length-1]^=1;
  await writeFile(altered,tampered);
  for(const width of [390,1280]){
    const context=await browser.newContext({viewport:{width,height:width===390?640:900},serviceWorkers:"block",hasTouch:width===390,
      forcedColors:width===390?"active":"none",reducedMotion:"reduce"});
    try {
      const page=await context.newPage(), writes=[],external=[],errors=[];
      page.setDefaultTimeout(7500);
      page.on("pageerror",error=>errors.push(error.message));
      await page.addInitScript(()=>{
        const stats=window.__character={reads:[],made:[],retired:[],delayed:"",resume:null};
        if (window.createImageBitmap) {
          const bitmaps=window.__skinBitmaps={made:0,closed:0};
          const owned=new WeakSet();
          const create=window.createImageBitmap.bind(window),closeBitmap=ImageBitmap.prototype.close;
          window.createImageBitmap=async (image,...options)=>{
            const bitmap=await create(image,...options);
            if(image instanceof Blob&&[3810424,1087567].includes(image.size)){
              owned.add(bitmap);bitmaps.made++;
            }
            return bitmap;
          };
          ImageBitmap.prototype.close=function(){
            if(owned.delete(this))bitmaps.closed++;
            return closeBitmap.call(this);
          };
        }
        const read=File.prototype.arrayBuffer,make=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
        File.prototype.arrayBuffer=function(){
          stats.reads.push(this.name);
          if(this.name!==stats.delayed)return read.call(this);
          stats.delayed="";
          return new Promise(resolve=>{stats.resume=()=>resolve(read.call(this));});
        };
        URL.createObjectURL=blob=>{const url=make(blob);if(blob.type==="image/png")stats.made.push(url);return url;};
        URL.revokeObjectURL=url=>{if(stats.made.includes(url))stats.retired.push(url);revoke(url);};
        const statCanvas=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(kind,options){
          if (kind==="webgl2" || kind==="webgl")
            return statCanvas.call(this,kind,{...options,preserveDrawingBuffer:true});
          return statCanvas.call(this,kind,options);
        };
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
      await verifyDerinPreview(page,panel,output,glb,width===1280,
        async()=>{await assets.setInputFiles([delivery[0],altered,delivery[2]]);},
        async()=>{await assets.setInputFiles(delivery);await verify.press("Enter");});
      if (stockClothing) {
        const verified=output.getByRole("status").getByText(/Üç yerel dosyanın izleri eşleşti/u);
        await panel.getByText(/ayakkabı ve giysinin çizimi düzeltildi/u).waitFor();
        const corrected=await collectClothingCheckpoint(panel);
        await submit(stockClothing.report);
        await assets.setInputFiles(stockClothing.stockNames);await verify.press("Enter");await verified.waitFor();
        assert.equal(await panel.getByText(/ayakkabı ve giysinin çizimi düzeltildi/u).count(),0);
        const original=await collectClothingCheckpoint(panel);
        await compareClothingPaint(page,original,corrected,width);
        await submit(manifest);
        await assets.setInputFiles(delivery);await verify.press("Enter");await verified.waitFor();
      }
      if(priorSkin)await verifyDerinSkinStudy(page,panel,priorSkin,width===1280);
      await verifyDerinExpressionPair(page,panel,width===1280,dir,identicalPixelsDifferentPng);
      const displayed=await output.getByRole("img").evaluate(async item=>{
        await item.decode();return [item.src,item.naturalWidth,item.naturalHeight,item.width,item.height];
      });
      assert.deepEqual(displayed.slice(1,3),[doc.dosyalar.goruntu.genislik,doc.dosyalar.goruntu.yukseklik]);
      assert.match(displayed[0],/^blob:/u);
      assert.ok(Math.abs(displayed[3]/displayed[4]-displayed[1]/displayed[2])<.025);
      await output.getByText(/PNG’nin bu modelden üretildiğini/u).waitFor();
      assert.ok(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth+2));

      if(angle&&anglePng){
        const scope=panel.getByRole("region",{name:"Tek karakterin iki açısı",exact:true});
        const angleOpen=scope.getByRole("button",{name:"Ön ve üç çeyrek açıyı karşılaştır",exact:true});
        const angleClose=scope.getByRole("button",{name:"İki açı incelemesini kapat",exact:true});
        const angleInput=scope.getByLabel("Yerel ikinci açı bildirimi",{exact:true});
        const anglePin=scope.getByLabel("İkinci açı bildiriminin kayıtlı izi",{exact:true});
        const angleApprove=scope.getByRole("button",{name:"İkinci açı bildirimini karşılaştır",exact:true});
        const anglePicker=scope.getByLabel("Yerel üç çeyrek PNG",{exact:true});
        const angleVerify=scope.getByRole("button",{name:"Üç çeyrek görüntüyü karşılaştır",exact:true});
        const compare=scope.getByRole("region",{name:"Aynı teslimde iki yerel açı",exact:true});
        const agree=compare.getByRole("status").getByText(/PNG izleri eşleşti; pikseller birebir aynı değil/u);
        const confirmAngle=async(doc,digest=pin(doc))=>{
          await angleInput.setInputFiles(json(angleName,doc));await anglePin.fill(digest);await angleApprove.press("Enter");
        };
        assert.equal(await angleInput.count(),0);
        if(width===390)await angleOpen.tap();else await angleOpen.press("Enter");
        assert.equal(await angleInput.evaluate(node=>document.activeElement===node),true);
        await scope.getByText(/kamera açısını, eş kadrajı/u).waitFor();
        await confirmAngle(angle,"0".repeat(64));
        await scope.getByRole("alert").getByText(/tam izi bildirimle eşleşmiyor/u).waitFor();
        await confirmAngle(Buffer.from(JSON.stringify({...JSON.parse(angle),teslim_sha256:"6".repeat(64)})));
        await scope.getByRole("alert").getByText(/karakter, öykü ve teslimle eşleşmiyor/u).waitFor();
        const redundant=identicalPixelsDifferentPng(png),same=JSON.parse(angle);
        assert.notEqual(pin(redundant),pin(png));
        Object.assign(same.uc_ceyrek,{bayt:redundant.length,sha256:pin(redundant)});
        await confirmAngle(Buffer.from(JSON.stringify(same)));
        await anglePicker.setInputFiles({name:secondName,buffer:redundant,mimeType:"image/png"});
        await angleVerify.press("Enter");
        await scope.getByRole("alert").getByText(/iki açının pikselleri aynı/u).waitFor();
        assert.equal(await compare.count(),0);
        await confirmAngle(angle);
        const broken=Buffer.from(anglePng);broken[broken.length-1]^=1;
        await anglePicker.setInputFiles({name:secondName,buffer:broken,mimeType:"image/png"});
        await angleVerify.press("Enter");
        await scope.getByRole("alert").getByText(/tam izi bildirimle eşleşmiyor/u).waitFor();
        assert.equal(await compare.count(),0);
        await anglePicker.setInputFiles(resolve(dir,secondName));
        await angleVerify.press("Enter");
        await agree.waitFor();
        const imgs=compare.getByRole("img");
        const switcher=compare.getByRole("group",{name:"Açıya hızlı geç",exact:true});
        const fastFront=switcher.getByRole("button",{name:"Ön açı",exact:true});
        const fastQuarter=switcher.getByRole("button",{name:"Üç çeyrek açı",exact:true});
        const fastBoth=switcher.getByRole("button",{name:"İki açı",exact:true});
        // The studio drawer is narrower than the screen even at 1280.
        assert.equal(await fastFront.getAttribute("aria-pressed"),"true");
        assert.equal(await imgs.count(),1);
        await fastBoth.press("Enter");
        const frames=await imgs.evaluateAll(items=>Promise.all(items.map(async item=>{
          await item.decode();
          return [item.src,item.naturalWidth,item.naturalHeight,item.alt];
        })));
        assert.equal(frames.length,2);
        for(const [src,w,h] of frames) {
          assert.match(src,/^blob:/u);
          assert.deepEqual([w,h],[doc.dosyalar.goruntu.genislik,doc.dosyalar.goruntu.yukseklik]);
        }
        assert.match(frames[0][3],/ · Ön · /u);assert.match(frames[1][3],/ · Üç çeyrek · /u);
        await compare.getByRole("combobox",{name:"İki açının yakınlaştırması",exact:true}).selectOption("2");
        const pan=compare.getByRole("slider",{name:"Görüntü içi yatay konum",exact:true});
        await pan.press("Home");
        const transform=()=>imgs.evaluateAll(items=>items.map(item=>item.style.transform));
        assert.deepEqual(await transform(),["scale(2) translate(0%, -25%)","scale(2) translate(0%, -25%)"]);
        await pan.press("End");
        assert.deepEqual(await transform(),["scale(2) translate(-50%, -25%)","scale(2) translate(-50%, -25%)"]);
        const pane=compare.getByRole("combobox",{name:"Görüntülenen açı",exact:true});
        await pane.selectOption("quarter");
        assert.deepEqual(await transform(),["scale(2) translate(-50%, -25%)"]);
        assert.equal(await imgs.getAttribute("src"),frames[1][0]);
        await pane.selectOption("both");
        await compare.getByRole("button",{name:"İki görüntüyü ortala",exact:true}).press("Enter");
        assert.deepEqual(await transform(),["scale(2) translate(-25%, -25%)","scale(2) translate(-25%, -25%)"]);
        assert.ok(await compare.evaluate(node=>node.scrollWidth<=node.clientWidth+2));
        // A/B button is in the image stage: focus and crop survive both keyboard
        // and touch changes. Test fitted touch preserves browser scroll policy.
        assert.equal(await fastBoth.getAttribute("aria-pressed"),"true");
        await fastQuarter.press("Enter");
        assert.equal(await fastQuarter.evaluate(node=>node===document.activeElement),true);
        assert.equal(await fastQuarter.getAttribute("aria-pressed"),"true");
        assert.equal(await fastBoth.getAttribute("aria-pressed"),"false");
        assert.deepEqual(await transform(),["scale(2) translate(-25%, -25%)"]);
        const viewport=compare.locator(".character-angle-viewport");
        await viewport.scrollIntoViewIfNeeded();
        const box=await viewport.boundingBox();
        assert.ok(box);
        const firstPoint=[box.x+box.width*.50,box.y+box.height*.50];
        const lastPoint=[box.x+box.width*.33,box.y+box.height*.59];
        if(width===390){
          assert.match(await viewport.evaluate(node=>getComputedStyle(node).touchAction),/pinch-zoom/u);
          const input=await context.newCDPSession(page);
          async function touch(type,[x,y]=firstPoint){
            await input.send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"||type==="touchCancel"?[]:[{x,y,id:1}]});
          }
          await touch("touchStart");await touch("touchMove",lastPoint);await touch("touchEnd");
          await input.detach();
        }else{
          await page.mouse.move(...firstPoint);await page.mouse.down();await page.mouse.move(...lastPoint,{steps:4});
          await page.mouse.up();
        }
        await page.waitForFunction(()=>document.querySelector(".character-angle-viewport img")?.style.transform!=="scale(2) translate(-25%, -25%)");
        assert.equal(await viewport.getAttribute("data-dragging"),null);
        const moved=await transform();
        await fastFront.press("Enter");
        assert.equal(await fastFront.getAttribute("aria-pressed"),"true");
        assert.equal(await fastFront.evaluate(node=>node===document.activeElement),true);
        assert.deepEqual(await transform(),moved);
        const visibleImage=await viewport.boundingBox();
        assert.ok(visibleImage&&visibleImage.y+Math.min(visibleImage.height/2,80)<(width===390?640:900));
        await fastBoth.press("Enter");
        assert.deepEqual(await transform(),[...moved,...moved]);
        await compare.getByRole("combobox",{name:"İki açının yakınlaştırması",exact:true}).selectOption("1");
        assert.equal(await viewport.first().evaluate(node=>getComputedStyle(node).touchAction),"auto");
        assert.deepEqual(await transform(),["scale(1) translate(0%, 0%)","scale(1) translate(0%, 0%)"]);
        if(width===1280){
          await fastFront.press("Enter");
          const paneBox=await viewport.boundingBox();
          assert.ok(paneBox&&paneBox.width>100);
          await viewport.dblclick({position:{x:Math.floor(paneBox.width*.25),y:Math.floor(paneBox.height*.56)}});
          const zoomAtClick=await transform();
          assert.equal(zoomAtClick.length,1);
          assert.match(zoomAtClick[0],/^scale\(2\) translate\(-1[0-5]\.?.*%, -2[5-9]\.?.*%\)$/u);
          await fastQuarter.press("Enter");
          assert.deepEqual(await transform(),zoomAtClick);
        }

        await page.evaluate(name=>{window.__character.delayed=name;window.__character.resume=null;},secondName);
        await anglePicker.setInputFiles(resolve(dir,secondName));
        await page.waitForFunction(urls=>urls.every(src=>window.__character.retired.includes(src)),frames.map(frame=>frame[0]));
        await angleVerify.press("Enter");
        await page.waitForFunction(()=>window.__character.resume!==null);
        const oldReads=await page.evaluate(()=>window.__character.reads.length);
        assert.equal(await angleVerify.evaluate(node=>document.activeElement===node),true);
        await page.keyboard.press("Enter");
        assert.equal(await page.evaluate(()=>window.__character.reads.length),oldReads);
        await angleClose.press("Enter");
        assert.equal(await angleOpen.evaluate(node=>document.activeElement===node),true);
        const retired=await page.evaluate(()=>window.__character.made.length);
        await page.evaluate(()=>window.__character.resume());
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await page.evaluate(()=>window.__character.made.length),retired);
        assert.equal(await compare.count(),0);
        console.log(`PASS ${width}: exact native ${doc.karakter} front/quarter files, scoped match, synchronized crop and scoped cleanup.`);
      }

      if(laterDoc&&laterPng){
        const scope=panel.getByRole("region",{name:"Tek karakterin görsel sürümleri",exact:true});
        const toggle=scope.getByRole("button",{name:"Görsel düzeltmeyi kıyasla",exact:true});
        const done=scope.getByRole("button",{name:"Görsel sürüm kıyaslamasını kapat",exact:true});
        const picker=scope.getByLabel("Sonraki teslimin yerel bildirimi",{exact:true});
        const pinBox=scope.getByLabel("Sonraki bildirimin kayıtlı izi",{exact:true});
        const inspect=scope.getByRole("button",{name:"Sonraki bildirimi karşılaştır",exact:true});
        const choose=scope.getByLabel("Sonraki teslimin yerel PNG’si",{exact:true});
        const load=scope.getByRole("button",{name:"Sonraki PNG’yi doğrula",exact:true});
        const stage=scope.getByRole("region",{name:"Önceki ve sonraki yerel görsel",exact:true});
        assert.equal(await picker.count(),0);
        await toggle.press("Enter");
        assert.ok(await picker.evaluate(node=>document.activeElement===node));
        await scope.getByText(/yalnız sonraki PNG doğrulanır/u).waitFor();
        const manifestCheck=async(value,digest=pin(value))=>{
          await picker.setInputFiles(json(manifestName,value));
          await pinBox.fill(digest);
          await inspect.press("Enter");
        };
        const apparent=value=>Buffer.from(JSON.stringify(value));
        const sourceDoc=JSON.parse(laterDoc);
        for(const [raw,digest,why] of [
          [laterDoc,"a".repeat(64),/tam izi/],
          [manifest,pin(manifest),/temel teslimle aynı/],
          [apparent({...sourceDoc,karakter:"ayri-karakter"}),undefined,/karakter ve öyküyle/],
          [apparent({...sourceDoc,oyku_sha256:"6".repeat(64)}),undefined,/karakter ve öyküyle/],
          [apparent({...sourceDoc,dosyalar:{...sourceDoc.dosyalar,goruntu:{...sourceDoc.dosyalar.goruntu,genislik:421}}}),
            undefined,/görüntü ölçüleri eşit/],
          [apparent({...sourceDoc,dosyalar:{...sourceDoc.dosyalar,goruntu:doc.dosyalar.goruntu}}),undefined,/temel PNG’yi tekrar/],
        ]){
          await manifestCheck(raw,digest);
          await scope.getByRole("alert").getByText(why).waitFor();
          assert.equal(await choose.count(),0);
          assert.equal(await stage.count(),0);
        }
        const samePixels=identicalPixelsDifferentPng(png);
        const duplicateBytes=apparent({...sourceDoc,dosyalar:{...sourceDoc.dosyalar,goruntu:{
          ...doc.dosyalar.goruntu,sha256:pin(samePixels),bayt:samePixels.length,
        }}});
        await manifestCheck(duplicateBytes);
        await choose.setInputFiles({name:"karakter.png",buffer:samePixels,mimeType:"image/png"});
        await load.press("Enter");
        await scope.getByRole("alert").getByText(/iki sürümün pikselleri aynı/u).waitFor();
        assert.equal(await stage.count(),0);

        await manifestCheck(laterDoc);
        // Existing browser files are positively signed by the selected private
        // manifest only; selecting the old PNG under the new receipt cannot
        // appear to be a revision.
        await choose.setInputFiles(delivery[2]);
        await load.press("Enter");
        await scope.getByRole("alert").getByText(/tam izi|bayt/u).waitFor();
        const preReads=await page.evaluate(()=>window.__character.reads.length);
        await choose.setInputFiles(resolve(revisionDir,"karakter.png"));
        await load.press("Enter");
        await stage.getByRole("status").getByText(/pikselleri farklı/u).waitFor();
        assert.deepEqual(await page.evaluate(start=>window.__character.reads.slice(start),preReads),["karakter.png"]);
        const img=stage.getByRole("img");
        const bounds=()=>img.evaluate(async node=>{
          await node.decode();
          const rect=node.closest("figure").getBoundingClientRect();
          return [node.src,node.naturalWidth,node.naturalHeight,rect.x,rect.y,rect.width,rect.height,node.style.transform];
        });
        const before=await bounds();
        assert.deepEqual(before.slice(1,3),[doc.dosyalar.goruntu.genislik,doc.dosyalar.goruntu.yukseklik]);
        const zoom=stage.getByRole("combobox",{name:"Sürüm karşılaştırma yakınlaştırması",exact:true});
        await zoom.selectOption("3");
        await stage.getByRole("slider",{name:"Sürüm kıyaslamasında yatay konum",exact:true}).press("End");
        const later=stage.getByRole("button",{name:"Sonraki",exact:true});
        const earlier=stage.getByRole("button",{name:"Önceki",exact:true});
        const focusAndCrop=await bounds();
        await later.press("Enter");
        const after=await bounds();
        assert.equal(await later.getAttribute("aria-pressed"),"true");
        assert.ok(await later.evaluate(node=>node===document.activeElement));
        assert.equal(await earlier.getAttribute("aria-pressed"),"false");
        assert.notEqual(after[0],before[0]);
        // Keyboard focusing the button can scroll the overall page. The
        // frame itself never changes size, position within its group or crop.
        assert.deepEqual(after.slice(1,4),focusAndCrop.slice(1,4));
        assert.deepEqual(after.slice(5),focusAndCrop.slice(5));
        assert.equal(await img.count(),1);
        await earlier.press("Enter");
        assert.equal(await img.getAttribute("src"),before[0]);
        assert.equal(await earlier.getAttribute("aria-pressed"),"true");

        // A read already in flight must not introduce a late preview after close.
        await page.evaluate(()=>{window.__character.delayed="karakter.png";window.__character.resume=null;});
        await choose.setInputFiles(resolve(revisionDir,"karakter.png"));
        await page.waitForFunction(urls=>urls.every(src=>window.__character.retired.includes(src)),[before[0],after[0]]);
        await load.press("Enter");
        await page.waitForFunction(()=>window.__character.resume!==null);
        const beforeClose=await page.evaluate(()=>window.__character.made.length);
        assert.equal(await load.getAttribute("aria-disabled"),"true");
        await done.press("Enter");
        assert.ok(await toggle.evaluate(node=>node===document.activeElement));
        await page.evaluate(()=>window.__character.resume());
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await stage.count(),0);
        assert.equal(await page.evaluate(()=>window.__character.made.length),beforeClose);
        console.log(`PASS ${width}: real same-actor revision switch in a stable frame; exact pins, distinct PNG, no replacement or upload.`);
      }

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
