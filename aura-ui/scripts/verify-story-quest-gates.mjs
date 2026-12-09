/** Author real route bytes in the packaged viewer; keep engine calls out of the browser. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against a local review build.");
const native = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({ executablePath: process.env.AURA_BROWSER_EXECUTABLE || await native?.executablePath(),
  args: native?.args.filter(arg => !["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"].includes(arg)),
  headless: true });
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const story = await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
const legacy = JSON.parse(await readFile(new URL("../../core/tests/fixtures/son-sefer-gorev-rotasi.json",import.meta.url),"utf8"));
const sourceRoute = { ...legacy, surum:2, oyuncu:"ipek" };
const asFile = (name, buffer) => ({ name, buffer, mimeType:"application/json" });
const endpoints = [
  ["1. geçit çıkışı","Avlunun çıkışı",171,195],
  ["1. geçit varışı","Atölye eşiği",-170,182],
  ["2. geçit çıkışı","Atölyenin çıkışı",188,190],
  ["2. geçit varışı","Çatı eşiği",-175,186],
];

try {
  const proofs=[];
  for(const width of [390,1280]){
    const page=await browser.newPage({viewport:{width,height:900},acceptDownloads:true,forcedColors:width===390?"active":"none"});
    const errors=[];
    let active=false;
    page.setDefaultTimeout(9_000);
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const req=route.request(), url = new URL(req.url());
      if(url.origin!==origin.origin){errors.push(url.origin); return route.abort();}
      if(!url.pathname.startsWith("/api/")) return route.continue();
      if(active&&req.method()!=="GET")errors.push(req.method()+" "+url.pathname);
      if(url.pathname==="/api/health")return route.fulfill({json:{status:"ok"}});
      return route.fulfill({status:503,json:{detail:"local UI-only verification"}});
    });
    try {
      await page.goto(origin.href);
      await page.getByRole("button",{name:"AURA kısayolları",exact:true}).click();
      const visual=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
      if(!await visual.isVisible())await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
      await visual.click();
      const panel=page.getByRole("region",{name:"Öykü görev rotası",exact:true});
      await panel.getByRole("button",{name:"Görev rotasını aç",exact:true}).click();
      active=true;
      await panel.getByLabel("Rota için öykü dosyası seç").setInputFiles(asFile("son-seferin-isigi.json",story));
      const toggle=panel.getByRole("checkbox",{name:"Duraklar arasına yürünebilir geçit ekle"});
      await toggle.waitFor();
      assert.equal(await toggle.isDisabled(),true);
      const routeInput=panel.getByLabel("Yerel görev rotasını aç",{exact:true});
      await routeInput.setInputFiles(asFile("old.json",Buffer.from(JSON.stringify(sourceRoute))));
      const guide=panel.getByRole("combobox",{name:"Oynanabilir karakter"});
      await guide.waitFor();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll("select")).some(input=>input.value==="ipek"));
      await toggle.check();
      await panel.locator("[data-quest-gate]").first().waitFor();
      const review=panel.getByRole("button",{name:"Görev rotasını incele",exact:true});
      const save=panel.getByRole("button",{name:"İncelenen rotayı indir",exact:true});
      const gate=(label,key)=>panel.getByRole("spinbutton",{name:`${label} ${key}`,exact:true});
      assert.equal(await review.isDisabled(),true);
      assert.equal(await guide.locator('option[value=""]').evaluate(el=>el.disabled),true);
      for(const [label,name,x,y] of endpoints){
        await panel.getByRole("textbox",{name:`${label} adı`,exact:true}).fill(name);
        await gate(label,"yatay konumu (cm)").fill(String(x));
        await gate(label,"derinliği (cm)").fill(String(y));
      }
      const map=panel.getByRole("img",{name:"1. geçit çıkışı yürüyüş şeridi"});
      const clickPoint=await map.evaluate(el=>{
        const position=new DOMPoint(164*1.28,(210-190)*1.28).matrixTransform(el.getScreenCTM());
        return {x:position.x,y:position.y};
      });
      // Map movement is optional; the same authored result is keyboard-editable.
      await map.scrollIntoViewIfNeeded();
      const clientPoint=await map.evaluate(el=>{
        const position=new DOMPoint(164*1.28,(210-190)*1.28).matrixTransform(el.getScreenCTM());
        return {x:position.x,y:position.y};
      });
      assert.ok(Number.isFinite(clickPoint.x));
      await page.mouse.click(clientPoint.x,clientPoint.y);
      assert.equal(await gate("1. geçit çıkışı","yatay konumu (cm)").inputValue(),"164");
      await panel.getByRole("button",{name:"1. geçit çıkışı 10 cm sağa al"}).press("Enter");
      assert.equal(await gate("1. geçit çıkışı","yatay konumu (cm)").inputValue(),"174");
      await gate("1. geçit çıkışı","yatay konumu (cm)").fill("171");
      await gate("1. geçit çıkışı","derinliği (cm)").fill("195");
      // Same room arrival/exit cannot be placed on top of each other.
      await gate("2. geçit çıkışı","yatay konumu (cm)").fill("-170");
      await gate("2. geçit çıkışı","derinliği (cm)").fill("182");
      await panel.getByText("2. durakta varış ile yeni çıkış arasında en az 85 cm bırak.",{exact:true}).waitFor();
      assert.equal(await review.isDisabled(),true);
      await gate("2. geçit çıkışı","yatay konumu (cm)").fill("188");
      await gate("2. geçit çıkışı","derinliği (cm)").fill("190");
      await review.click();
      await panel.locator("[data-quest=plan]").waitFor();
      const [copy]=await Promise.all([page.waitForEvent("download"),save.click()]);
      const data=await readFile(await copy.path());
      const route=JSON.parse(data);
      assert.equal(route.surum,4);
      assert.equal(route.oyuncu,"ipek");
      assert.deepEqual(route.gecitler.map(x=>[x.cikis.mekan,x.varis.mekan]),[["avlu","atolye"],["atolye","cati"]]);
      assert.deepEqual(route.gecitler.flatMap(x=>[x.cikis,x.varis]).map(x=>[x.ad,x.x_cm,x.derinlik_cm]),
        endpoints.map(([,ad,x,y])=>[ad,x,y]));
      assert.equal(sha(data),await panel.locator("[data-quest=plan]").textContent());
      if(process.env.AURA_GATE_NATIVE_PACKAGE){
        const manifest = await readFile(join(process.env.AURA_GATE_NATIVE_PACKAGE,"manifest.json"));
        const model = await readFile(join(process.env.AURA_GATE_NATIVE_PACKAGE,"karakter-ipek.glb"));
        await panel.getByRole("button",{name:"Oyuncu dosyasını denetle",exact:true}).click();
        const manifestInput=panel.getByLabel("Oyuncu için paket bildirimi",{exact:true});
        await manifestInput.setInputFiles(asFile("manifest.json",manifest));
        await panel.locator('[data-quest="verified-dialogue"]').getByText(sha(data),{exact:true}).waitFor();
        await panel.getByLabel("Seçili oyuncunun GLB dosyası",{exact:true}).setInputFiles({
          name:"karakter-ipek.glb",buffer:model,mimeType:"model/gltf-binary"});
        await panel.locator('[data-quest="verified-model"]').getByText("karakter-ipek.glb",{exact:true}).waitFor();
        const edited=JSON.parse(manifest);
        edited.local_quest_route.plan.gecitler[0].cikis.x_cm--;
        await manifestInput.setInputFiles(asFile("manifest.json",Buffer.from(JSON.stringify(edited))));
        await panel.getByRole("alert").filter({hasText:/rota|geçit/iu}).waitFor();
        assert.equal(await panel.locator('[data-quest="verified-model"]').count(),0);
        await panel.getByRole("button",{name:"Dosya denetimini kapat",exact:true}).click();
      }
      await panel.getByRole("button",{name:"Rotayı önizle",exact:true}).click();
      const next = panel.getByRole("button",{name:"Sonraki durağa geç",exact:true});
      await panel.getByRole("button",{name:"İpucunu incele",exact:true}).click();
      assert.equal(await next.isDisabled(),true);
      await panel.getByRole("button",{name:"Çıkış işaretini incele",exact:true}).press("Enter");
      await panel.getByText("Avlunun çıkışı → Atölye eşiği. Yürüyüşü ve geçişi Godot’ta ayrıca dene.",{exact:true}).waitFor();
      assert.equal(await next.evaluate(button=>button===document.activeElement),true);
      await next.press("Enter");
      assert.equal(await panel.locator('[aria-current="step"]').filter({hasText:"Atölye"}).count(),1);
      await panel.getByRole("button",{name:"1. durak: arkaya taşı",exact:true}).click();
      assert.equal(await save.isDisabled(),true);
      assert.equal(await gate("1. geçit çıkışı","yatay konumu (cm)").inputValue(),"");
      await panel.getByRole("button",{name:"Rotayı geri al",exact:true}).click();
      assert.equal(await gate("1. geçit çıkışı","yatay konumu (cm)").inputValue(),"171");
      const tampered=structuredClone(route);
      tampered.gecitler[0].varis.mekan="cati";
      await routeInput.setInputFiles(asFile("forged.json",Buffer.from(JSON.stringify(tampered))));
      await panel.getByText(/doğru mekâna bağlı olmalı/).last().waitFor();
      assert.equal(await save.isDisabled(),true);
      assert.deepEqual(errors,[]);
      proofs.push(sha(data));
      if(process.env.AURA_EVIDENCE_DIR){
        await mkdir(process.env.AURA_EVIDENCE_DIR,{recursive:true});
        await writeFile(join(process.env.AURA_EVIDENCE_DIR,`gecit-${width}.json`),data);
      }
      console.log(`PASS ${width}: two reviewed exits, gated preview and exact receipt ${sha(data)}`);
    } finally {await page.close();}
  }
  assert.equal(proofs[0],proofs[1]);
} finally {await browser.close();}
