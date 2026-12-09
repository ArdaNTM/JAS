import {inspectStationTrim} from "./verify-story-station-trim.mjs";
/** Use the actual authorized native result; never send source or package data to Core. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { inspectDiamondCorrection } from "./verify-story-diamond-correction.mjs";
import { inspectLedgerAuthoring } from "./verify-story-ledger-decor.mjs";
import { inspectLightingAuthoring } from "./verify-story-lighting-decor.mjs";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only on the local build.");
const folder = process.env.AURA_REVIEWED_STORY_PROJECT;
if (!folder) throw Error("Provide verified files issued by story_cast_project.py.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const system = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const excluded = new Set(["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"]);
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await system?.executablePath(),
  args: system?.args.filter(value => !excluded.has(value.split("=")[0])),
});
const passageOutput = process.env.AURA_PROJECT_PASSAGE_EVIDENCE;
const passageHashes=[];
const correctionOutput=process.env.AURA_PROJECT_CORRECTION_EVIDENCE;
const correctionHashes=[];
const clueCorrectionOutput=process.env.AURA_PROJECT_CLUE_EVIDENCE;
const clueCorrectionHashes=[];
const routeOutput = process.env.AURA_PROJECT_ROUTE_EVIDENCE;
const routeHashes=[];
const observationOutput=process.env.AURA_PROJECT_OBSERVATION_EVIDENCE;
const observationHashes=[];
const decisionOutput=process.env.AURA_PROJECT_DECISION_EVIDENCE;
const decisionHashes=[];
const branchOutput=process.env.AURA_PROJECT_BRANCH_EVIDENCE;
const branchHashes=[];
const diamondOutput=process.env.AURA_PROJECT_DIAMOND_EVIDENCE;
const diamondHashes=[];
const diamondCorrectionHashes=[];
const ledgerOutput=process.env.AURA_PROJECT_LEDGER_EVIDENCE;
const ledgerHashes=[];
const trimOutput=process.env.AURA_PROJECT_STATION_TRIM_EVIDENCE;
const trimHashes=[];
const lightingOutput=process.env.AURA_PROJECT_LIGHTING_EVIDENCE;
const lightingHashes=[];


const revisionOutput=process.env.AURA_PROJECT_REVISION_EVIDENCE;
const revisionHashes=[];
const sha = value => createHash("sha256").update(value).digest("hex");
const file = (name, buffer) => ({ name, buffer, mimeType: "application/json" });
const source = await readFile(join(folder, "proje-kaynagi-onayli.json"));
const index = await readFile(join(folder, "kadro-dizini.json"));
const files = await Promise.all((await readdir(folder)).filter(name => /^kadro-\d{4}\.json$/u.test(name)).sort()
  .map(async name => file(name, await readFile(join(folder, name)))));
const plan = JSON.parse(source);
const expected = JSON.parse(index);
assert.ok(plan.characters.length > 25 && files.length > 1, "Use a genuinely split native project.");
const nativeRoot = process.env.AURA_REVIEWED_NATIVE_PROJECT;
const manifests = nativeRoot
  ? await Promise.all(files.map((_, i) => readFile(join(nativeRoot, `meshes-${i+1}`, "manifest.json"))))
  : null;
const studioRoot = process.env.AURA_REVIEWED_NATIVE_STUDIO;
const studio = studioRoot ? {
  basis: await readFile(join(studioRoot,"aura-proje-aktarim-kaynagi.json")),
  receipt: await readFile(join(studioRoot,"aura-proje-dosyalari.json")),
} : null;
async function reopenLinearRoute(page,panel,width,raw,download,review,result,permits,lastArrival,where,basename) {
  const opening=panel.getByLabel("Önceden indirilen rota taslağını aç",{exact:true});
  await opening.setInputFiles({name:`aura-${basename}.json`,buffer:raw,mimeType:"application/json"});
  await panel.getByRole("status").filter({hasText:"Rota taslağı yeniden açıldı."}).waitFor();
  assert.equal(await download.count(),0);
  for(const item of permits) assert.equal(await item.isChecked(),false);
  assert.equal(await lastArrival.inputValue(),JSON.parse(raw).baglantilar.at(-1).varis.ad);
  for(const item of permits) await item.check();
  await review.click();
  await result.waitFor();
  const [unmodified]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.deepEqual(await readFile(await unmodified.path()),raw);
  const updated="Düzenlenen avluya giriş";
  await lastArrival.fill(updated);
  assert.equal(await download.count(),0);
  for(const item of permits) {
    assert.equal(await item.isChecked(),false);
    await item.check();
  }
  await review.click();
  await result.waitFor();
  const [revised]=await Promise.all([page.waitForEvent("download"),download.click()]);
  const edited=await readFile(await revised.path());
  const expected=JSON.parse(raw);
  expected.baglantilar.at(-1).varis.ad=updated;
  assert.deepEqual(JSON.parse(edited),expected);
  assert.notEqual(sha(edited),sha(raw));
  await writeFile(join(where,`${basename}-duzenlenen-${width}.json`),edited);
  console.log(`PASS ${width}: reopen V${expected.surum}, preserved original bytes; edited and freshly approved ${sha(edited)}`);
}

async function inspectClueCorrection(page,width,editor) {
  const raw=await readFile(process.env.AURA_PROJECT_CLUE_NOTE);
  const old=JSON.parse(raw);
  assert.equal(old.sonraki_kadro_sha256,sha(source));
  assert.equal(old.sonraki_teslim_sha256,sha(studio.receipt));
  await editor.getByRole("button",{name:"İpuçlu rota düzeltmesini aç",exact:true}).click();
  const region=editor.getByRole("region",{name:"İpuçlu rota düzeltmesi",exact:true});
  const input=region.getByLabel("Yerel ipuçlu rota notu",{exact:true});
  const key=region.getByLabel("Saklanan ipuçlu rota notu izi",{exact:true});
  const load=region.getByRole("button",{name:"İpuçlu notu aç",exact:true});
  const route=region.getByRole("region",{name:"İpuçlu rota taslağı",exact:true});
  const download=region.getByRole("button",{name:"İncelenen ipuçlu rotayı indir",exact:true});
  const from = (leg,part)=>route.getByRole("group",{name:`${leg}. geçit · ${part}`,exact:true});
  const field=(part,label)=>part.getByLabel(label,{exact:true});
  assert.equal(await load.isDisabled(),true);
  await input.setInputFiles(file("ipt-not.json",raw));
  await key.fill("0".repeat(64));
  await load.click();
  await region.getByRole("alert").getByText(/kesin iz ile eşleşmiyor/u).waitFor();
  assert.equal(await route.count(),0);
  const foreign=Buffer.from(JSON.stringify({...old,sonraki_teslim_sha256:"d".repeat(64)}));
  await input.setInputFiles(file("yanlis-teslim.json",foreign));
  await key.fill(sha(foreign));await load.click();
  await region.getByRole("alert").getByText(/aynı doğrulanmış yeni teslimde/u).waitFor();
  await input.setInputFiles(file("ipt-not.json",raw));
  await key.fill(sha(raw));await load.click();
  const heading=region.getByRole("heading",{name:"İpuçlu not açık; yeni tüm seçimler boş",exact:true});
  await heading.waitFor();
  await route.waitFor();
  const player=route.getByLabel("Rotanın ilk çıkışındaki oyuncu",{exact:true});
  const portable=route.getByRole("checkbox",{name:"Seçili oyuncunun yalnız bu rota boyunca taşınmasına izin ver",exact:true});
  const cluesPermit=route.getByRole("checkbox",{name:"Yeni ipuçlarının yalnız bu dilimlere, gösterilen sırayla eklenmesine izin ver",exact:true});
  const legs=[1,2].map(leg=>route.getByRole("checkbox",{name:`${leg}. yeni geçidi öncekiyle karşılaştırdım`,exact:true}));
  const review=route.getByRole("button",{name:"İpuçlu rotayı incele",exact:true});
  assert.equal(await player.inputValue(),"");
  for(const toggle of [portable,cluesPermit,...legs]) assert.equal(await toggle.isChecked(),false);
  for(const [leg,part,pack,room,name,x,z] of [
    [1,"Çıkış","1","giris","Çatı girişi çıkışı","168","189"],
    [1,"Varış","2","giris","İkinci çatı dilimi varışı","-172","191"],
    [2,"Çıkış","2","giris","İkinci çatının çıkışı","174","190"],
    [2,"Varış","1","atolye","Atölye defteri varışı","-174","187"],
  ]) {
    const group=from(leg,part),label=`${leg}. geçit · ${part}`;
    assert.equal(await field(group,label+" paketi").inputValue(),"");
    assert.equal(await field(group,label+" işareti adı").inputValue(),"");
    await field(group,label+" paketi").selectOption(pack);
    await field(group,label+" mekân dilimi").selectOption(room);
    await field(group,label+" işareti adı").fill(name);
    await field(group,label+" yatay konumu").fill(x);
    await field(group,label+" derinliği").fill(z);
  }
  await route.getByText("Başka bir mekân dilimi seçildi.",{exact:false}).first().waitFor();
  await player.selectOption("rol-1");
  for(const [i,resident] of [[1,"rol-2"],[2,""],[3,"rol-3"]]) {
    const reference=route.getByRole("region",{name:`${i}. önceki ipucu`,exact:true});
    await reference.getByText(`Eski defterin ${i}. işaretini hatırla.`,{exact:true}).waitFor();
    assert.equal(await reference.locator("input").count(),0);
    const label=`${i}. mekân ipucu`;
    assert.equal(await field(route,label+" adı").inputValue(),"");
    assert.equal(await field(route,label+" metni").inputValue(),"");
    assert.equal(await field(route,label+" ile ilişkili kişi").inputValue(),"");
    await field(route,label+" adı").fill(`Yeni gözlem ${i}`);
    await field(route,label+" metni").fill(`Yeni çizimdeki ${i}. ölçümü not et.`);
    await field(route,label+" yatay konumu").fill("0");
    await field(route,label+" derinliği").fill("145");
    await field(route,label+" ile ilişkili kişi").selectOption(resident);
    assert.equal(await reference.evaluate(node=>node.scrollWidth>node.clientWidth+2),false);
  }
  const scratch=route.getByRole("region",{name:"Yarım ipuçlu rotayı sakla veya aç",exact:true});
  {
    const save=scratch.getByRole("button",{name:"Yarım ipuçlu rotayı indir",exact:true});
    await field(route,"2. mekân ipucu metni").fill("");
    const [downloaded]=await Promise.all([page.waitForEvent("download"),save.click()]);
    assert.equal(downloaded.suggestedFilename(),"aura-ipuclu-rota-yarim-taslagi.json");
    const bytes=await readFile(await downloaded.path());
    const partial=JSON.parse(bytes);
    assert.equal(partial.not_sha256,sha(raw));
    assert.equal(partial.taslak_ipuclari[1].metin,"");
    assert.equal(Object.keys(partial).includes("baglantilar"),false);
    assert.equal(Object.hasOwn(partial,"tasima"),false);
    const input=scratch.getByLabel("Yerel yarım ipuçlu rota dosyası",{exact:true});
    await field(route,"2. mekân ipucu metni").fill("Bu açık değişiklik yabancı dosyayla kaybolmaz.");
    const wrong=Buffer.from(JSON.stringify({...partial,not_sha256:"f".repeat(64)}));
    await input.setInputFiles(file("yabanci.json",wrong));
    await scratch.getByRole("alert").getByText(/açık düzeltme notuna/u).waitFor();
    assert.equal(await field(route,"2. mekân ipucu metni").inputValue(),"Bu açık değişiklik yabancı dosyayla kaybolmaz.");
    await input.setInputFiles(file("taslak.json",bytes));
    await scratch.getByRole("status").getByText(/Yarım rota açıldı/u).waitFor();
    assert.equal(await field(route,"2. mekân ipucu metni").inputValue(),"");
    await page.evaluate(()=>{
      const read=File.prototype.arrayBuffer;
      window.auraReleaseClueTest=null;
      window.auraOriginalClueReader=Object.getOwnPropertyDescriptor(File.prototype,"arrayBuffer");
      File.prototype.arrayBuffer=function(){
        if(this.name!=="yavas-taslak.json")return read.call(this);
        return new Promise(resolve=>{window.auraReleaseClueTest=()=>resolve(read.call(this));});
      };
    });
    try {
      await input.setInputFiles(file("yavas-taslak.json",bytes));
      await scratch.getByRole("status").getByText("Yarım rota okunuyor…",{exact:true}).waitFor();
      await field(route,"2. mekân ipucu metni").fill("Daha yeni düzenleme geciken dosyadan önce gelir.");
      await page.evaluate(()=>window.auraReleaseClueTest());
      await scratch.getByRole("status").getByText(/açık taslak korundu/u).waitFor();
      assert.equal(await field(route,"2. mekân ipucu metni").inputValue(),"Daha yeni düzenleme geciken dosyadan önce gelir.");
    } finally { await page.evaluate(()=>{
      const descriptor=window.auraOriginalClueReader;
      if(descriptor)Object.defineProperty(File.prototype,"arrayBuffer",descriptor);
      else delete File.prototype.arrayBuffer;
      delete window.auraOriginalClueReader;
      delete window.auraReleaseClueTest;
    }); }
    await field(route,"2. mekân ipucu metni").fill("Yeni çizimdeki 2. ölçümü not et.");
    await mkdir(clueCorrectionOutput,{recursive:true});
    await writeFile(join(clueCorrectionOutput,`yarim-ipuclu-rota-${width}.json`),bytes,{flag:"wx"});
  }
  await review.click();
  await route.getByRole("alert").getByText(/geçidi öncekiyle karşılaştırıp ayrı işaretle/u).waitFor();
  for(const leg of legs) await leg.check();
  await portable.check();
  await review.click();
  await route.getByRole("alert").getByText(/ayrıca onayla/u).waitFor();
  await cluesPermit.check();
  await review.click();
  await download.waitFor();
  const [first]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.equal(first.suggestedFilename(),"aura-ipuclu-paket-rotasi.json");
  const bytes=await readFile(await first.path());
  assert.equal(JSON.parse(bytes).surum,3);
  assert.equal(JSON.parse(bytes).calisma_sha256,sha(studio.receipt));
  assert.equal(await route.locator("[data-story-route-digest]").textContent(),sha(bytes));
  for(const pair of [["Eski rota",process.env.AURA_PROJECT_CLUE_OLD],["Geçerli yeni rota",null]]) {
    const toOpen=pair[1]?await readFile(pair[1]):bytes;
    await route.getByLabel("Önceden indirilen rota taslağını aç",{exact:true}).setInputFiles(file("yeniden.json",toOpen));
    assert.equal(await download.count(),0);
    for(const toggle of [portable,cluesPermit,...legs]) assert.equal(await toggle.isChecked(),false);
    if(pair[1])await route.getByRole("alert").getByText(/açık Godot teslimine ait/u).waitFor();
    else await route.getByRole("status").getByText(/Rota taslağı yeniden açıldı/u).waitFor();
    assert.equal(await field(route,"1. mekân ipucu adı").inputValue(),"Yeni gözlem 1");
  }
  await field(route,"2. mekân ipucu derinliği").fill("146");
  await route.getByRole("button",{name:"Rota değişikliğini geri al",exact:true}).click();
  assert.equal(await field(route,"2. mekân ipucu derinliği").inputValue(),"145");
  for(const leg of legs) await leg.check();
  await portable.check();await cluesPermit.check();await review.click();
  const [again]=await Promise.all([page.waitForEvent("download"),download.click()]);
  const checked=await readFile(await again.path());
  assert.deepEqual(checked,bytes);
  await mkdir(clueCorrectionOutput,{recursive:true});
  await writeFile(join(clueCorrectionOutput,`duzeltilmis-ipuclu-rota-${width}.json`),checked,{flag:"wx"});
  clueCorrectionHashes.push(sha(checked));
  // The independent V3 author mode can reopen this exact reviewed new source,
  // but does not silently activate it or change version / previous workspace.
  const standalone=editor.getByRole("button",{name:"İpuçlu rotayı tasarla",exact:true});
  await standalone.click();
  const free=editor.getByRole("region",{name:"İpuçlu rota taslağı",exact:true});
  const freeDownload=free.getByRole("button",{name:"İncelenen ipuçlu rotayı indir",exact:true});
  assert.equal(await freeDownload.count(),0);
  assert.equal(await free.getByLabel("Rotanın ilk çıkışındaki oyuncu",{exact:true}).inputValue(),"");
  await free.getByLabel("Önceden indirilen rota taslağını aç",{exact:true}).setInputFiles(file("yeni-ipuclari.json",bytes));
  await free.getByRole("status").getByText(/Rota taslağı yeniden açıldı/u).waitFor();
  assert.equal(await free.getByRole("checkbox",{name:/bu rota boyunca taşınmasına/u}).isChecked(),false);
  assert.equal(await free.getByRole("checkbox",{name:/Yeni ipuçlarının/u}).isChecked(),false);
  assert.equal(await freeDownload.count(),0);
  console.log(`PASS ${width}: exact V3 two separately reviewed thresholds, 3 new local clues, no copied permissions: ${sha(checked)}`);
}

async function inspectCorrectionAuthoring(page,width,editor) {
  const raw=await readFile(process.env.AURA_PROJECT_CORRECTION_NOTE);
  const old=JSON.parse(raw);
  assert.equal(old.sonraki_kadro_sha256,sha(source));
  assert.equal(old.sonraki_teslim_sha256,sha(studio.receipt));
  const open=editor.getByRole("button",{name:"Önceki geçit düzeltmesini aç",exact:true});
  await open.click();
  const region=editor.getByRole("region",{name:"Önceki geçidin yeni teslimde düzeltilmesi",exact:true});
  const input=region.getByLabel("Yerel geçit düzeltme notu",{exact:true});
  const key=region.getByLabel("Önceden kaydedilen düzeltme notu izi",{exact:true});
  const load=region.getByRole("button",{name:"Notu yeni teslimde aç",exact:true});
  const note=region.getByRole("region",{name:"Önceki eşikler ve yeni dilim seçimi",exact:true});
  const download=region.getByRole("button",{name:"İncelenen geçidi indir",exact:true});
  assert.equal(await load.isDisabled(),true);
  await input.setInputFiles(file("aura-rota-duzeltme-notu.json",raw));
  assert.equal(await load.isDisabled(),true);
  await key.fill("f".repeat(64));
  await load.click();
  await region.getByRole("alert").getByText(/seçilen iz ile eşleşmiyor/u).waitFor();
  assert.equal(await note.count(),0);
  const wrong=Buffer.from(JSON.stringify({...old,sonraki_teslim_sha256:"d".repeat(64)}));
  await input.setInputFiles(file("yanlis-teslim.json",wrong));
  await key.fill(sha(wrong));
  await load.click();
  await region.getByRole("alert").getByText(/açık yeni Godot teslimi ve kadro dizinine ait değil/u).waitFor();
  assert.equal(await note.count(),0);
  await input.setInputFiles(file("aura-rota-duzeltme-notu.json",raw));
  await key.fill(sha(raw));
  await load.click();
  await note.waitFor();
  const loaded=region.getByRole("heading",{name:"Düzeltme notu açık; yeni geçit taslağı boş",exact:true});
  assert.equal(await loaded.evaluate(node=>node===document.activeElement),true);
  const actor=region.getByLabel("Çıkış diliminin oyuncusu",{exact:true});
  const permit=region.getByRole("checkbox",{name:"Seçili karakterin yalnız bu varış dilimine taşınmasına izin ver",exact:true});
  const comparison=region.getByRole("checkbox",{name:"Yeni eşik adlarını ve konumlarını önceki işaretlerle karşılaştırdım",exact:true});
  const field=(side,name)=>region.getByLabel(side+" "+name,{exact:true});
  for(const side of ["Çıkış","Varış"]) {
    for(const entry of ["paketi","işareti adı","yatay konumu","derinliği"]) {
      assert.equal(await field(side,entry).inputValue(),"");
    }
  }
  assert.equal(await actor.isDisabled(),true);
  assert.equal(await permit.isChecked(),false);
  assert.equal(await download.count(),0);
  await note.getByRole("button",{name:"Oyuncunun doğrulanan yeni çıkışını seç",exact:true}).click();
  assert.equal(await field("Çıkış","paketi").inputValue(),"1");
  assert.equal(await field("Çıkış","mekân dilimi").inputValue(),"giris");
  assert.equal(await actor.inputValue(),"rol-1");
  assert.equal(await field("Çıkış","yatay konumu").inputValue(),"");
  const arrival=note.getByLabel("İncelenecek yeni varış dilimi",{exact:true});
  assert.equal(await arrival.locator('option[value="p0001-giris"]').evaluate(option=>option.disabled),true);
  await arrival.selectOption("p0002-giris");
  await note.getByRole("button",{name:"Seçili yeni varış dilimini kullan",exact:true}).click();
  assert.equal(await field("Varış","paketi").inputValue(),"2");
  assert.equal(await field("Varış","mekân dilimi").inputValue(),"giris");
  assert.equal(await field("Varış","yatay konumu").inputValue(),"");
  assert.equal(await permit.isChecked(),false);
  const check=region.getByRole("button",{name:"Geçidi incele",exact:true});
  await check.click();
  await region.getByRole("alert").waitFor();
  assert.equal(await download.count(),0);
  const planned=[["Çıkış","Düzeltilmiş çıkış",168,189],["Varış","Düzeltilmiş varış",-172,191]];
  await field("Çıkış","işareti adı").fill(planned[0][1]);
  await field("Çıkış","yatay konumu").fill("168");
  const saveDraft=region.getByRole("button",{name:"Yarım geçit taslağını kaydet",exact:true});
  const [progress]=await Promise.all([page.waitForEvent("download"),saveDraft.click()]);
  assert.equal(progress.suggestedFilename(),"aura-gecit-duzeltme-taslagi.json");
  const partial=await readFile(await progress.path());
  const carried=JSON.parse(partial);
  assert.equal(carried.not_sha256,sha(raw));
  assert.equal(carried.cikis.x,"168");
  assert.equal(carried.cikis.derinlik,"");
  assert.equal(carried.varis.ad,"");
  assert.equal(Object.hasOwn(carried,"tasima"),false);
  assert.equal(Object.hasOwn(carried,"baglantilar"),false);
  await editor.getByRole("button",{name:"Geçit düzeltmesini kapat",exact:true}).click();
  await open.click();
  await input.setInputFiles(file("aura-rota-duzeltme-notu.json",raw));
  await key.fill(sha(raw));
  await load.click();
  await note.waitFor();
  assert.equal(await field("Çıkış","yatay konumu").inputValue(),"");
  const reopen=region.getByLabel("Yarım kalan yeni geçit dosyası",{exact:true});
  await reopen.setInputFiles(file("aura-gecit-duzeltme-taslagi.json",partial));
  await region.getByRole("status").getByText(/Yarım taslak açıldı/u).waitFor();
  assert.equal(await actor.inputValue(),"rol-1");
  assert.equal(await field("Çıkış","yatay konumu").inputValue(),"168");
  assert.equal(await field("Çıkış","derinliği").inputValue(),"");
  assert.equal(await permit.isChecked(),false);
  const stale=Buffer.from(JSON.stringify({...carried,not_sha256:"d".repeat(64)}));
  await reopen.setInputFiles(file("eski-yarim-taslak.json",stale));
  await region.getByRole("alert").getByText(/açık düzeltme notuna ve yeni Godot teslimine ait değil/u).waitFor();
  assert.equal(await field("Çıkış","yatay konumu").inputValue(),"168");
  assert.equal(await download.count(),0);
  // A slow read from the same authorized note still cannot overwrite a
  // newer explicit edit, and its old checkbox state cannot become review.
  await page.evaluate(()=>{
    const read=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){
      if(this.name!=="geciken-yarim-gecit.json")return read.call(this);
      const item=this;
      return new Promise(resolve=>{
        window.__finishCorrectionRead=async()=>{
          const bytes=await read.call(item);
          File.prototype.arrayBuffer=read;
          resolve(bytes);
          await new Promise(ready=>requestAnimationFrame(()=>requestAnimationFrame(ready)));
        };
      });
    };
  });
  await reopen.setInputFiles(file("geciken-yarim-gecit.json",partial));
  await page.waitForFunction(()=>typeof window.__finishCorrectionRead==="function");
  await field("Çıkış","yatay konumu").fill("170");
  await field("Çıkış","derinliği").fill("189");
  await page.evaluate(()=>window.__finishCorrectionRead());
  assert.equal(await field("Çıkış","yatay konumu").inputValue(),"170");
  assert.equal(await field("Çıkış","derinliği").inputValue(),"189");
  assert.equal(await comparison.isChecked(),false);
  assert.equal(await permit.isChecked(),false);
  assert.equal(await download.count(),0);
  assert.equal(await region.getByRole("status").filter({hasText:"Yarım taslak açıldı"}).count(),0);
  for(const [side,title,x,depth] of planned) {
    await field(side,"işareti adı").fill(title);
    await field(side,"yatay konumu").fill(String(x));
    await field(side,"derinliği").fill(String(depth));
  }
  await check.click();
  await region.getByRole("alert").getByText(/konumlarını önce karşılaştır/u).waitFor();
  assert.equal(await permit.isDisabled(),true);
  assert.equal(await download.count(),0);
  const oldNew=region.getByRole("region",{name:"Yeni eşik konumlarının karşılaştırması",exact:true});
  const originPair=oldNew.getByRole("region",{name:"Çıkışın önceki ve yeni konumu",exact:true});
  const arrivalPair=oldNew.getByRole("region",{name:"Varışın önceki ve yeni konumu",exact:true});
  await originPair.getByText("Yeni işaret başka bir mekânda.",{exact:true}).waitFor();
  await originPair.getByText(/Düzeltilmiş çıkış.*168 \/ 189 cm/u).waitFor();
  await arrivalPair.getByText("Mekân dilimi kimliği aynı; teslim farklı.",{exact:true}).waitFor();
  assert.equal(await comparison.isEnabled(),true);
  await comparison.check();
  await check.click();
  await region.getByRole("alert").getByText(/açıkça izin/u).waitFor();
  assert.equal(await download.count(),0);
  await permit.check();
  await check.click();
  const verified=region.getByRole("region",{name:"İncelenen paket geçidi",exact:true});
  await verified.waitFor();
  const [picked]=await Promise.all([page.waitForEvent("download"),download.click()]);
  const rawPlan=await readFile(await picked.path());
  const revised=JSON.parse(rawPlan);
  assert.equal(revised.calisma_sha256,old.sonraki_teslim_sha256);
  assert.deepEqual(revised.oyuncu,{paket:1,kimlik:"rol-1",tasima:true});
  const [piece]=revised.baglantilar;
  assert.deepEqual(piece.cikis,{paket:1,mekan:"giris",ad:"Düzeltilmiş çıkış",x_cm:168,derinlik_cm:189});
  assert.deepEqual(piece.varis,{paket:2,mekan:"giris",ad:"Düzeltilmiş varış",x_cm:-172,derinlik_cm:191});
  assert.notEqual(sha(rawPlan),old.onceki_rota_sha256);
  assert.notEqual(sha(rawPlan),sha(raw));
  assert.equal(await verified.locator("[data-story-passage-digest]").textContent(),sha(rawPlan));
  await mkdir(correctionOutput,{recursive:true});
  await writeFile(join(correctionOutput,`duzeltilmis-gecit-${width}.json`),rawPlan);
  await writeFile(join(correctionOutput,`yarim-gecit-${width}.json`),partial);
  correctionHashes.push(sha(rawPlan));
  await field("Varış","yatay konumu").fill("-171");
  assert.equal(await permit.isChecked(),false);
  assert.equal(await comparison.isChecked(),false);
  assert.equal(await download.count(),0);
  await key.fill("e".repeat(64));
  assert.equal(await note.count(),0);
  await editor.getByRole("button",{name:"Geçit düzeltmesini kapat",exact:true}).click();
  console.log(`PASS ${width}: revised exact note → explicit new placement and corrected route ${sha(rawPlan)}`);
}

async function inspectRouteAuthoring(page,width,editor) {
  assert.ok(files.length>=3, "Use a native checked studio with at least three reviewed batches.");
  const actor=plan.characters[0];
  const [middle,final]=[1,2].map(index=>JSON.parse(files[index].buffer).locations);
  assert.ok(middle.length>=2&&final.length>=1);
  const mid=middle[0].id,end=final[0].id;
  const show=editor.getByRole("button",{name:"Paket rotasını tasarla",exact:true});
  await show.click();
  const route=editor.getByRole("region",{name:"Sıralı paket rotası taslağı",exact:true});
  await route.getByRole("heading",{name:"Sıralı paket rotası · Sürüm 2",exact:true}).waitFor();
  assert.equal(await route.getByRole("heading",{name:"Sıralı paket rotası · Sürüm 2",exact:true})
    .evaluate(node=>node===document.activeElement),true);
  assert.equal(await editor.getByRole("button",{name:"İncelenen geçidi indir",exact:true}).count(),0);
  const review=route.getByRole("button",{name:"Rotayı incele",exact:true});
  const result=route.getByRole("region",{name:"İncelenen paket rotası",exact:true});
  const download=route.getByRole("button",{name:"İncelenen rotayı indir",exact:true});
  const pickActor=route.getByLabel("Rotanın ilk çıkışındaki oyuncu",{exact:true});
  const permit=route.getByRole("checkbox");
  const add=route.getByRole("button",{name:"Rotaya geçit ekle",exact:true});
  const remove=route.getByRole("button",{name:"Son geçidi çıkar",exact:true});
  const label=(index,end)=>index+". geçit · "+end;
  const field=(i,end,role)=>route.getByLabel(label(i,end)+" "+role,{exact:true});
  function fieldGroup(index,end){return route.getByRole("group",{name:label(index,end),exact:true});}
  const named=(i,end)=>field(i,end,"işareti adı");
  const coord=(index,end,axis)=>fieldGroup(index,end).getByRole("spinbutton",{name:label(index,end)+" "+axis,exact:true});
  async function place(i,side,pack,room,name,x,z){
    await field(i,side,"paketi").selectOption(String(pack));
    await field(i,side,"mekân dilimi").selectOption(room);
    await named(i,side).fill(name);
    await coord(i,side,"yatay konumu").fill(String(x));
    await coord(i,side,"derinliği").fill(String(z));
  }
  assert.equal(await pickActor.isDisabled(),true);
  assert.equal(await permit.isDisabled(),true);
  assert.equal(await remove.isDisabled(),true);
  const descriptions=await route.locator("input[aria-describedby]").evaluateAll(nodes=>nodes.map(node=>node.getAttribute("aria-describedby")));
  assert.equal(descriptions.length,8);
  assert.equal(new Set(descriptions).size,8);
  await review.click();
  await route.getByRole("alert").getByText(/1\. geçidin çıkışı için bir paket seç/u).waitFor();
  await place(1,"Çıkış",1,actor.location,"Avludan çıkış",165,190);
  await place(1,"Varış",2,mid,"İkinci avluya giriş",-165,188);
  assert.equal(await field(2,"Çıkış","paketi").inputValue(),"");
  assert.equal(await field(2,"Çıkış","mekân dilimi").inputValue(),"");
  await place(2,"Çıkış",2,middle[1].id,"İkinci avludan çıkış",-106,188);
  await place(2,"Varış",3,end,"Üçüncü avluya giriş",-171,186);
  await pickActor.selectOption(actor.id);
  await permit.check();
  await review.click();
  await route.getByRole("alert").getByText(/önceki varışla aynı paket ve mekân/u).waitFor();
  await field(2,"Çıkış","mekân dilimi").selectOption(mid);
  assert.equal(await named(2,"Çıkış").inputValue(),"");
  assert.equal(await coord(2,"Çıkış","derinliği").inputValue(),"");
  assert.equal(await permit.isChecked(),false);
  await place(2,"Çıkış",2,mid,"İkinci avludan çıkış",-106,188);
  await permit.check();
  await review.click();
  await route.getByRole("alert").getByText(/en az 60 cm/u).waitFor();
  await coord(2,"Çıkış","yatay konumu").fill("171");
  await coord(2,"Çıkış","derinliği").fill("191");
  await review.click();
  await route.getByRole("alert").getByText(/açıkça izin/u).waitFor();
  await permit.check();
  await review.press("Enter");
  await result.waitFor();
  assert.equal(await result.evaluate(node=>node===document.activeElement),true);
  await add.click();
  await route.getByText(/^3 geçit taslağı/u).waitFor();
  assert.equal(await field(3,"Çıkış","paketi").inputValue(),"");
  assert.equal(await download.count(),0);
  assert.equal(await permit.isChecked(),false);
  await remove.click();
  await route.getByText(/^2 geçit taslağı/u).waitFor();
  assert.equal(await named(2,"Varış").inputValue(),"Üçüncü avluya giriş");

  // Test actual async digest ordering: don't let a stale just-engineered
  // revision restore a download after the user edits its final stop.
  await page.evaluate(()=>{
    const subtle=crypto.subtle;
    const digest=subtle.digest.bind(subtle);
    const gate=Promise.withResolvers(),settled=Promise.withResolvers();
    window.__routeDigestRelease=gate.resolve;
    window.__routeDigestSettled=settled.promise;
    window.__routeDigestRestore=()=>{subtle.digest=digest;};
    subtle.digest=async (...args)=>{
      await gate.promise;
      try { return await digest(...args); }
      finally { settled.resolve(); }
    };
  });
  try {
    await permit.check();
    await review.click();
    await route.getByRole("button",{name:"Rota izi hesaplanıyor…",exact:true}).waitFor();
    await named(2,"Varış").fill("Üçüncü avlu sonu");
    await page.evaluate(async ()=>{
      window.__routeDigestRelease();
      await window.__routeDigestSettled;
      // Allow the production digest continuation and any React commit.
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    assert.equal(await download.count(),0);
    assert.equal(await permit.isChecked(),false);
  } finally { await page.evaluate(()=>{window.__routeDigestRelease();window.__routeDigestRestore();}); }
  await named(2,"Varış").fill("Üçüncü avluya giriş");
  await permit.check();
  await review.click();
  await result.waitFor();
  const finalEdges=result.getByRole("list",{name:"Onaylanan sıralı geçitler"}).getByRole("listitem");
  assert.equal(await finalEdges.count(),2);
  assert.match(await finalEdges.first().textContent(),new RegExp(actor.location+"[\\s\\S]*"+mid));
  assert.match(await finalEdges.last().textContent(),new RegExp(mid+"[\\s\\S]*"+end));
  assert.equal(await result.evaluate(node=>node.scrollWidth>node.clientWidth+2),false);
  const [saved]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.equal(saved.suggestedFilename(),"aura-paket-rotasi.json");
  const raw=await readFile(await saved.path());
  const digest=sha(raw);
  assert.equal(digest,await result.locator("[data-story-route-digest]").textContent());
  assert.deepEqual(JSON.parse(raw),{
    surum:2,calisma_sha256:sha(studio.receipt),oyuncu:{paket:1,kimlik:actor.id,tasima:true},baglantilar:[
      {kimlik:"rota-gecidi-1",cikis:{paket:1,mekan:actor.location,ad:"Avludan çıkış",x_cm:165,derinlik_cm:190},
        varis:{paket:2,mekan:mid,ad:"İkinci avluya giriş",x_cm:-165,derinlik_cm:188}},
      {kimlik:"rota-gecidi-2",cikis:{paket:2,mekan:mid,ad:"İkinci avludan çıkış",x_cm:171,derinlik_cm:191},
        varis:{paket:3,mekan:end,ad:"Üçüncü avluya giriş",x_cm:-171,derinlik_cm:186}},
    ],
  });
  await mkdir(routeOutput,{recursive:true});
  await writeFile(join(routeOutput,`rota-${width}.json`),raw);
  routeHashes.push(digest);
  await reopenLinearRoute(page,route,width,raw,download,review,result,[permit],named(2,"Varış"),routeOutput,"rota");
  await editor.getByRole("button",{name:"Rota taslağını kapat",exact:true}).click();
  await result.waitFor({state:"detached"});
  await show.click();
  await route.waitFor();
  assert.equal(await field(1,"Çıkış","paketi").inputValue(),"");
  assert.equal(await download.count(),0);
  await editor.getByRole("button",{name:"Rota taslağını kapat",exact:true}).click();
  console.log(`PASS ${width}: exact explicit package route ${digest}`);
}

async function inspectRouteHistory({page,panel,width,review,result,download,raw,lastRoom,alternateRoom,lastObservation,middleFirst,middleSecond}) {
  const undoes=panel.getByRole("button",{name:"Rota değişikliğini geri al",exact:true});
  const redoes=panel.getByRole("button",{name:"Rota değişikliğini yinele",exact:true});
  const permits=await panel.getByRole("checkbox").all();
  const original=JSON.parse(raw);
  const oldRoom=original.baglantilar.at(-1).varis.mekan;
  const oldObservation=original.ipuclari.at(-1).gozlemler[0].ad;
  const checkReviewRevoked=async()=>{
    assert.equal(await download.count(),0);
    for(const consent of permits) assert.equal(await consent.isChecked(),false);
  };
  assert.equal(await redoes.isDisabled(),true);
  await lastRoom.selectOption(alternateRoom);
  assert.notEqual(await lastObservation.inputValue(),oldObservation);
  await undoes.click();
  await panel.getByRole("status").filter({hasText:"geri alındı"}).waitFor();
  assert.equal(await lastRoom.inputValue(),oldRoom);
  assert.equal(await lastObservation.inputValue(),oldObservation);
  await checkReviewRevoked();
  await redoes.click();
  assert.equal(await lastRoom.inputValue(),alternateRoom);
  assert.notEqual(await lastObservation.inputValue(),oldObservation);
  await undoes.click();

  await panel.getByRole("button",{name:"Rota taslağını temizle",exact:true}).click();
  assert.equal(await lastRoom.inputValue(),"");
  await undoes.click();
  assert.equal(await lastObservation.inputValue(),oldObservation);
  await checkReviewRevoked();
  for(const consent of permits) await consent.check();
  await review.click();
  await result.waitFor();
  const [restored]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.deepEqual(await readFile(await restored.path()),raw);

  const first=await middleFirst.inputValue(),second=await middleSecond.inputValue();
  const order=panel.getByRole("button",{name:"2. mekân · 2. gözlem önceye taşı",exact:true});
  await order.click();
  assert.equal(await redoes.isDisabled(),true);
  assert.equal(await middleFirst.inputValue(),second);
  await undoes.click();
  assert.equal(await middleFirst.inputValue(),first);
  await checkReviewRevoked();
  await redoes.click();
  assert.equal(await middleFirst.inputValue(),second);
  assert.equal(await middleSecond.inputValue(),first);
  await checkReviewRevoked();
  for(const consent of permits) await consent.check();
  await review.click();
  await result.waitFor();
  const [revised]=await Promise.all([page.waitForEvent("download"),download.click()]);
  const edited=await readFile(await revised.path());
  const reordered=original.ipuclari[1].gozlemler;
  [reordered[0],reordered[1]]=[reordered[1],reordered[0]];
  assert.deepEqual(JSON.parse(edited),original);
  assert.notEqual(sha(edited),sha(raw));
  revisionHashes.push(sha(edited));
  await mkdir(revisionOutput,{recursive:true});
  await writeFile(join(revisionOutput,`rotayi-yinele-${width}.json`),edited);
  console.log(`PASS ${width}: real three-room undo/redo restored pruned story and removed approvals; reordered receipt ${sha(edited)}`);
}

async function inspectObservationAuthoring(page,width,editor,withDecisions=false,withBranches=false) {
  const subject=withBranches?"Sonuç":withDecisions?"Karar":"Gözlem";
  const version=withBranches?6:withDecisions?5:4;
  const modeName=subject+" rotasını tasarla";
  const closer=subject+" rotasını kapat";
  const lower=subject.toLocaleLowerCase("tr-TR");
  assert.ok(files.length>=3, "Use three native reviewed scene slices.");
  const first=plan.characters[0];
  const mid=JSON.parse(files[1].buffer).locations[0].id;
  const last=JSON.parse(files[2].buffer).locations[0].id;
  await editor.getByRole("button",{name:modeName,exact:true}).click();
  const panel=editor.getByRole("region",{name:subject+" rotası taslağı",exact:true});
  const heading=panel.getByRole("heading",{name:subject+" rotası · Sürüm "+version,exact:true});
  await heading.waitFor();
  assert.equal(await heading.evaluate(node=>document.activeElement===node),true);
  assert.equal(await panel.getByRole("region",{name:"1. mekân gözlemleri",exact:true}).count(),0);
  const field=(i,end,label)=>panel.getByLabel(i+". geçit · "+end+" "+label,{exact:true});
  async function place(i,end,pack,room,name,x,z){
    await field(i,end,"paketi").selectOption(String(pack));
    await field(i,end,"mekân dilimi").selectOption(room);
    await field(i,end,"işareti adı").fill(name);
    await field(i,end,"yatay konumu").fill(String(x));
    await field(i,end,"derinliği").fill(String(z));
  }
  await place(1,"Çıkış",1,first.location,"Avludan çıkış",165,190);
  await place(1,"Varış",2,mid,"İkinci avluya giriş",-165,188);
  await place(2,"Çıkış",2,mid,"İkinci avludan çıkış",171,191);
  await place(2,"Varış",3,last,"Üçüncü avluya giriş",-171,186);
  const player=panel.getByLabel("Rotanın ilk çıkışındaki oyuncu",{exact:true});
  await player.selectOption(first.id);
  const allowActor=panel.getByRole("checkbox",{name:"Seçili oyuncunun yalnız bu rota boyunca taşınmasına izin ver",exact:true});
  const allowObservations=panel.getByRole("checkbox",{name:"Bu gözlemlerin yalnız onaylı dilimlere, gösterilen sırayla eklenmesine izin ver",exact:true});
  const review=panel.getByRole("button",{name:subject+" rotasını incele",exact:true});
  const result=panel.getByRole("region",{name:"İncelenen "+lower+" rotası",exact:true});
  const download=panel.getByRole("button",{name:"İncelenen "+lower+" rotasını indir",exact:true});
  const observation=(room,index,name)=>panel.getByLabel(room+". mekân · "+index+". gözlem "+name,{exact:true});
  const local=(batch,room,excluded)=>
    JSON.parse(files[batch-1].buffer).characters.find(actor=>actor.location===room&&actor.id!==excluded)?.id;
  const data=[
    [
      {ad:"Kenar notu",metin:"Defterin kenarındaki iki çizgiyi not et.",x_cm:-75,derinlik_cm:145,karakter:local(1,first.location,first.id),tur:"defter"},
      {ad:"Okuma merceği",metin:"İnce çizginin dıştaki ölçü olduğunu gözle.",x_cm:75,derinlik_cm:145,karakter:null,tur:"mercek"},
    ],
    [
      {ad:"Renk izleri",metin:"Üç numunenin rengi aynı yönde.",x_cm:-75,derinlik_cm:145,karakter:local(2,mid,""),tur:"numune"},
      {ad:"Yedek defter",metin:"İkinci sayfada avluya ait iki ölçü var.",x_cm:0,derinlik_cm:145,karakter:null,tur:"defter"},
      {ad:"Tezgâh merceği",metin:"Son işaret merceğin altında belirgin.",x_cm:75,derinlik_cm:145,karakter:null,tur:"mercek"},
    ],
    [{ad:"Son örnek",metin:"Gözlem güvenli yerde sona eriyor.",x_cm:0,derinlik_cm:145,karakter:null,tur:"numune"}],
  ];
  for (const [i,rows] of data.entries()){
    const stage=i+1;
    for (const [j,draft] of rows.entries()){
      const order=j+1;
      if(j>0) await panel.getByRole("button",{name:stage+". mekâna gözlem ekle",exact:true}).click();
      await observation(stage,order,"adı").fill(draft.ad);
      await observation(stage,order,"metni").fill(draft.metin);
      await observation(stage,order,"nesnesi").selectOption(draft.tur);
      await observation(stage,order,"yatay konumu").fill(String(draft.x_cm));
      await observation(stage,order,"derinliği").fill(String(draft.derinlik_cm));
      if(draft.karakter)await observation(stage,order,"ile ilişkili kişi").selectOption(draft.karakter);
    }
  }
  assert.equal(await observation(1,1,"ile ilişkili kişi").locator("option").evaluateAll(
    (options,id)=>options.some(option=>option.value===id),first.id),false);
  assert.equal(await panel.getByRole("button",{name:"2. mekâna gözlem ekle",exact:true}).isDisabled(),true);
  assert.equal(await panel.getByRole("button",{name:"3. mekân · 1. gözlem çıkar",exact:true}).isDisabled(),true);
  await allowActor.check();
  await review.click();
  await panel.getByRole("alert").getByText(/açıkça onayla/u).waitFor();
  await observation(2,2,"yatay konumu").fill("-6");
  await allowObservations.check();
  await review.click();
  await panel.getByRole("alert").getByText(/en az 70 cm/u).waitFor();
  assert.equal(await download.count(),0);
  await observation(2,2,"yatay konumu").fill("0");
  assert.equal(await allowObservations.isChecked(),false);
  await observation(2,1,"yatay konumu").fill("-160");
  await allowObservations.check();
  await review.click();
  await panel.getByRole("alert").getByText(/en az 80 cm/u).waitFor();
  await observation(2,1,"yatay konumu").fill("-75");
  const reorder=panel.getByRole("button",{name:"1. mekân · 2. gözlem önceye taşı",exact:true});
  await reorder.click();
  assert.equal(await observation(1,1,"adı").inputValue(),data[0][1].ad);
  await reorder.click();
  assert.equal(await observation(1,1,"adı").inputValue(),data[0][0].ad);
  await allowObservations.check();
  const decision=(room,name)=>panel.getByLabel(room+". mekân kararı "+name,{exact:true});
  const allowDecisions=panel.getByRole("checkbox",{name:"Bu mekân kararlarını ve iki yanıtını yerel rota dosyasına eklemeye izin ver",exact:true});
  const choices=[
    {soru:"İlk çizgi hangi kaynaktan okunur?",secenekler:["Yerel defter","Rastgele kutu"],dogru:0,
      yanlis_yanit:"Kutuda çizginin dayanağı yok. Defterdeki gözlemini düşün.",
      dogru_yanit:"Defterin kenar notu çizgiyi doğruluyor; sonraki eşik açık."},
    {soru:"Numunelerin yönünü ne doğrular?",secenekler:["Pencerenin ışığı","Tezgâh merceği"],dogru:1,
      yanlis_yanit:"Işık tek başına yeterli değil. Mercekteki çizgiyi hatırla.",
      dogru_yanit:"Tezgâh merceği son çizgiyi doğruluyor; eşik açık."},
    {soru:"Son kayıt nerede saklanmalı?",secenekler:["Uzak geçit","Onaylı çalışma defteri"],dogru:1,
      yanlis_yanit:"Uzak geçide ait bir dayanak yok. Son örneği hatırla.",
      dogru_yanit:"Son örnek kaydı çalışma defterinde doğrulandı."},
  ];
  if(withDecisions){
    await review.click();
    await panel.getByRole("alert").getByText(/karar sorusu/u).waitFor();
    for (const [i,choice] of choices.entries()) {
      const room=i+1;
      await decision(room,"sorusu").fill(choice.soru);
      await decision(room,"birinci seçeneği").fill(choice.secenekler[0]);
      await decision(room,"ikinci seçeneği").fill(choice.secenekler[1]);
      await decision(room,"tekrar yanıtı").fill(choice.yanlis_yanit);
      await decision(room,"dayanaklı yanıtı").fill(choice.dogru_yanit);
      await decision(room,"dayanaklı seçeneği").selectOption(String(choice.dogru));
    }
    await decision(1,"ikinci seçeneği").fill("YEREL DEFTER");
    await review.click();
    await panel.getByRole("alert").getByText(/iki seçenek birbirinden farklı/u).waitFor();
    await decision(1,"ikinci seçeneği").fill(choices[0].secenekler[1]);
    await decision(2,"dayanaklı seçeneği").selectOption("");
    await review.click();
    await panel.getByRole("alert").getByText(/dayanaklı seçeneği açıkça işaretle/u).waitFor();
    await decision(2,"dayanaklı seçeneği").selectOption("1");
    await review.click();
    await panel.getByRole("alert").getByText(/iki yanıtına yerel dosya için açıkça izin/u).waitFor();
    assert.equal(await download.count(),0);
    await allowDecisions.check();
  }
  const branch=(room,name)=>panel.getByLabel(room+". mekân sonucu "+name,{exact:true});
  const allowBranches=panel.getByRole("checkbox",{name:"Seçim sonuçlarını ve gösterilen geçmiş dayanaklarını yerel dosyaya eklemeye izin ver",exact:true});
  const outcomes=choices.map(({soru,secenekler},i)=>({soru,secenekler,
    sonuclar:[`${i+1}. mekânın kaydı ilk gözlem yoluyla devam eder.`,`${i+1}. mekânın kaydı ikinci gözlem yoluyla devam eder.`],
    hatirla:i===0?null:{paket:1,mekan:first.location,yanitlar:[
      `${i+1}. mekânda ilk defter tercihinin etkisi anılıyor.`,`${i+1}. mekânda ikinci numune tercihinin etkisi anılıyor.`]}}));
  if(withBranches){
    assert.equal(await branch(1,"önceki mekânı").isDisabled(),true);
    assert.deepEqual(await branch(2,"önceki mekânı").locator("option").evaluateAll(options=>options.map(option=>option.value)),
      ["","1:"+first.location]);
    assert.deepEqual(await branch(3,"önceki mekânı").locator("option").evaluateAll(options=>options.map(option=>option.value)),
      ["","1:"+first.location,"2:"+mid]);
    await review.click();
    await panel.getByRole("alert").getByText(/sonuç sorusu/u).waitFor();
    for(const [i,outcome] of outcomes.entries()){
      const room=i+1;
      await branch(room,"sorusu").fill(outcome.soru);
      await branch(room,"birinci seçeneği").fill(outcome.secenekler[0]);
      await branch(room,"ikinci seçeneği").fill(outcome.secenekler[1]);
      await branch(room,"birinci sonucu").fill(outcome.sonuclar[0]);
      await branch(room,"ikinci sonucu").fill(outcome.sonuclar[1]);
      if(outcome.hatirla){
        await branch(room,"önceki mekânı").selectOption("1:"+first.location);
        await branch(room,"önceki birinci seçim anısı").fill(outcome.hatirla.yanitlar[0]);
        await branch(room,"önceki ikinci seçim anısı").fill(outcome.hatirla.yanitlar[1]);
      }
    }
    await branch(1,"ikinci sonucu").fill(outcomes[0].sonuclar[0]);
    await review.click();
    await panel.getByRole("alert").getByText(/iki metin birbirinden farklı/u).waitFor();
    await branch(1,"ikinci sonucu").fill(outcomes[0].sonuclar[1]);
    await review.click();
    await panel.getByRole("alert").getByText(/geçmiş dayanağına.*açıkça izin/u).waitFor();
    await allowBranches.check();
  }
  await review.press("Enter");
  await result.waitFor();
  assert.equal(await result.evaluate(node=>node===document.activeElement),true);
  assert.equal(await result.evaluate(node=>node.scrollWidth>node.clientWidth+2),false);
  assert.match(await result.getByRole("list",{name:"Onaylanan sıralı mekân gözlemleri"}).textContent(),/Kenar notu[\s\S]*Yedek defter[\s\S]*Son örnek/u);
  await observation(3,1,"metni").fill("Daha önce onaylanmamış ek metin");
  assert.equal(await download.count(),0);
  assert.equal(await allowObservations.isChecked(),false);
  await observation(3,1,"metni").fill(data[2][0].metin);
  await allowObservations.check();
  if(withDecisions) {
    assert.equal(await allowDecisions.isChecked(),false);
    await allowDecisions.check();
    await review.click();
    await result.waitFor();
    assert.equal(await result.getByRole("region",{name:"Onaylanan yerel karar",exact:true}).count(),3);
    await decision(3,"dayanaklı yanıtı").fill("Henüz onaylanmayan yanıt");
    assert.equal(await allowDecisions.isChecked(),false);
    assert.equal(await download.count(),0);
    await decision(3,"dayanaklı yanıtı").fill(choices[2].dogru_yanit);
    await allowDecisions.check();
  }
  if(withBranches){
    assert.equal(await allowBranches.isChecked(),false);
    await allowBranches.check();
    await review.click();
    await result.waitFor();
    assert.equal(await result.getByRole("region",{name:"Onaylanan öykü sonucu",exact:true}).count(),3);
    await branch(3,"önceki mekânı").selectOption("2:"+mid);
    assert.equal(await branch(3,"önceki birinci seçim anısı").inputValue(),"");
    assert.equal(await branch(3,"önceki ikinci seçim anısı").inputValue(),"");
    assert.equal(await allowBranches.isChecked(),false);
    assert.equal(await download.count(),0);
    await branch(3,"önceki mekânı").selectOption("1:"+first.location);
    await branch(3,"önceki birinci seçim anısı").fill(outcomes[2].hatirla.yanitlar[0]);
    await branch(3,"önceki ikinci seçim anısı").fill(outcomes[2].hatirla.yanitlar[1]);
    await allowBranches.check();
  }
  await review.click();
  await result.waitFor();
  const [saved]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.equal(saved.suggestedFilename(),withBranches?"aura-sonuc-rotasi.json":withDecisions?"aura-karar-rotasi.json":"aura-gozlem-rotasi.json");
  const raw=await readFile(await saved.path());
  const digest=sha(raw);
  assert.equal(digest,await result.locator("[data-story-route-digest]").textContent());
  assert.deepEqual(JSON.parse(raw),{
    surum:version,calisma_sha256:sha(studio.receipt),oyuncu:{paket:1,kimlik:first.id,tasima:true},baglantilar:[
      {kimlik:"rota-gecidi-1",cikis:{paket:1,mekan:first.location,ad:"Avludan çıkış",x_cm:165,derinlik_cm:190},
        varis:{paket:2,mekan:mid,ad:"İkinci avluya giriş",x_cm:-165,derinlik_cm:188}},
      {kimlik:"rota-gecidi-2",cikis:{paket:2,mekan:mid,ad:"İkinci avludan çıkış",x_cm:171,derinlik_cm:191},
        varis:{paket:3,mekan:last,ad:"Üçüncü avluya giriş",x_cm:-171,derinlik_cm:186}},
    ],ipuclari:data.map((gozlemler,i)=>({paket:i+1,mekan:[first.location,mid,last][i],gozlemler,
      ...(withBranches?{karar:outcomes[i]}:withDecisions?{karar:choices[i]}:{})})),
  });
  assert.equal(raw.at(-1),10);
  const where=withBranches?branchOutput:withDecisions?decisionOutput:observationOutput;
  await mkdir(where,{recursive:true});
  await writeFile(join(where,`${withBranches?"sonuc":withDecisions?"karar":"gozlem"}-${width}.json`),raw);
  (withBranches?branchHashes:withDecisions?decisionHashes:observationHashes).push(digest);
  if(withBranches&&revisionOutput) {
    const alternateRoom=JSON.parse(files[2].buffer).locations.find(room=>room.id!==last).id;
    await inspectRouteHistory({page,panel,width,review,result,download,raw,
      lastRoom:field(2,"Varış","mekân dilimi"),alternateRoom,lastObservation:observation(3,1,"adı"),
      middleFirst:observation(2,1,"adı"),middleSecond:observation(2,2,"adı")});
    // Return to the exact baseline before testing the existing load path.
    await panel.getByRole("button",{name:"Rota değişikliğini geri al",exact:true}).click();
  }
  await reopenLinearRoute(page,panel,width,raw,download,review,result,
    await panel.getByRole("checkbox").all(),field(2,"Varış","işareti adı"),where,
    withBranches?"sonuc":withDecisions?"karar":"gozlem");
  await editor.getByRole("button",{name:closer,exact:true}).click();
  await result.waitFor({state:"detached"});
  await editor.getByRole("button",{name:modeName,exact:true}).click();
  assert.equal(await field(1,"Çıkış","paketi").inputValue(),"");
  assert.equal(await download.count(),0);
  await editor.getByRole("button",{name:closer,exact:true}).click();
  console.log(`PASS ${width}: exact explicit package ${withBranches?"branches":withDecisions?"decisions":"observations"} ${digest}`);
}

async function inspectDiamondAuthoring(page,width,editor) {
  assert.ok(files.length>=3, "Use three actual reviewed native packages.");
  const first=plan.characters[0];
  const [east,west]=JSON.parse(files[1].buffer).locations.map(room=>room.id);
  const joinRoom=JSON.parse(files[2].buffer).locations[0].id;
  await editor.getByRole("button",{name:"Ayrım rotasını tasarla",exact:true}).click();
  await editor.getByText(/Devam ederken o mekânın gözlemleri baştan başlar/u).waitFor({state:"visible"});
  const panel=editor.getByRole("region",{name:"Ayrım rotası taslağı",exact:true});
  const heading=panel.getByRole("heading",{name:"Ayrım rotası · Sürüm 7",exact:true});
  await heading.waitFor();
  assert.equal(await heading.evaluate(node=>document.activeElement===node),true);
  assert.equal(await panel.getByRole("button",{name:"Rotaya geçit ekle",exact:true}).count(),0);
  assert.equal(await panel.getByRole("region",{name:"1. mekân gözlemleri",exact:true}).count(),0);
  const field=(i,end,label)=>panel.getByLabel(i+". geçit · "+end+" "+label,{exact:true});
  const point=(paket,mekan,ad,x_cm)=>({paket,mekan,ad,x_cm,derinlik_cm:190});
  const edges=[
    {cikis:point(1,first.location,"Doğu çıkışı",165),varis:point(2,east,"Doğu varışı",-165)},
    {cikis:point(1,first.location,"Batı çıkışı",-165),varis:point(2,west,"Batı varışı",165)},
    {cikis:point(2,east,"Doğu dönüşü",165),varis:point(3,joinRoom,"Doğu birleşimi",-165)},
    {cikis:point(2,west,"Batı dönüşü",-165),varis:point(3,joinRoom,"Batı birleşimi",165)},
  ];
  async function place(i,end,part) {
    await field(i,end,"paketi").selectOption(String(part.paket));
    await field(i,end,"mekân dilimi").selectOption(part.mekan);
    await field(i,end,"işareti adı").fill(part.ad);
    await field(i,end,"yatay konumu").fill(String(part.x_cm));
    await field(i,end,"derinliği").fill(String(part.derinlik_cm));
  }
  for(const [i,edge] of edges.entries()){
    await place(i+1,"Çıkış",edge.cikis);
    await place(i+1,"Varış",edge.varis);
  }
  await panel.getByLabel("Rotanın ilk çıkışındaki oyuncu",{exact:true}).selectOption(first.id);
  const allowActor=panel.getByRole("checkbox",{name:"Seçili oyuncunun yalnız bu rota boyunca taşınmasına izin ver",exact:true});
  const allowObservations=panel.getByRole("checkbox",{name:"Bu gözlemlerin yalnız onaylı dilimlere, gösterilen sırayla eklenmesine izin ver",exact:true});
  const allowBranches=panel.getByRole("checkbox",{name:"Seçim sonuçlarını ve gösterilen geçmiş dayanaklarını yerel dosyaya eklemeye izin ver",exact:true});
  const review=panel.getByRole("button",{name:"Ayrım rotasını incele",exact:true});
  const result=panel.getByRole("region",{name:"İncelenen ayrım rotası",exact:true});
  const download=panel.getByRole("button",{name:"İncelenen ayrım rotasını indir",exact:true});
  const roomNames=[first.location,east,west,joinRoom];
  const titles=["İlk defter","Doğu numunesi","Batı merceği","Ortak kayıt defteri"];
  const modes=["defter","numune","mercek","defter"];
  const packs=[1,2,2,3];
  const branches=[];
  const clues=[];
  const observation=(room,label)=>panel.getByLabel(room+". mekân · 1. gözlem "+label,{exact:true});
  const branch=(room,label)=>panel.getByLabel(room+". mekân sonucu "+label,{exact:true});
  assert.equal(await branch(1,"önceki mekânı").isDisabled(),true);
  for(const [i,name] of titles.entries()){
    const ordinal=i+1;
    const clue={ad:name,metin:name+" çalışma kaydını doğrular.",x_cm:0,derinlik_cm:145,karakter:null,tur:modes[i]};
    clues.push(clue);
    await observation(ordinal,"adı").fill(clue.ad);
    await observation(ordinal,"metni").fill(clue.metin);
    await observation(ordinal,"nesnesi").selectOption(clue.tur);
    await observation(ordinal,"yatay konumu").fill("0");
    await observation(ordinal,"derinliği").fill("145");
    const result={soru:name+" hangi yolu destekliyor?",secenekler:["İlk seçenek","İkinci seçenek"],
      sonuclar:[name+" ilk seçimi destekledi.",name+" ikinci seçimi destekledi."],
      hatirla:i===0?null:{paket:1,mekan:first.location,yanitlar:["Doğu seçimini hatırladın.","Batı seçimini hatırladın."]}};
    branches.push(result);
    await branch(ordinal,"sorusu").fill(result.soru);
    await branch(ordinal,"birinci seçeneği").fill(result.secenekler[0]);
    await branch(ordinal,"ikinci seçeneği").fill(result.secenekler[1]);
    await branch(ordinal,"birinci sonucu").fill(result.sonuclar[0]);
    await branch(ordinal,"ikinci sonucu").fill(result.sonuclar[1]);
    if (result.hatirla) {
      const selector=branch(ordinal,"önceki mekânı");
      assert.deepEqual(await selector.locator("option").evaluateAll(options=>options.map(option=>option.value)),["","1:"+first.location]);
      await selector.selectOption("1:"+first.location);
      await branch(ordinal,"önceki birinci seçim anısı").fill(result.hatirla.yanitlar[0]);
      await branch(ordinal,"önceki ikinci seçim anısı").fill(result.hatirla.yanitlar[1]);
    }
  }
  await field(2,"Çıkış","yatay konumu").fill("114");
  await allowActor.check();
  await allowObservations.check();
  await allowBranches.check();
  await review.click();
  await panel.getByRole("alert").getByText(/iki onaylı işaret en az 60 cm/u).waitFor();
  assert.equal(await download.count(),0);
  await field(2,"Çıkış","yatay konumu").fill("-165");
  assert.equal(await allowActor.isChecked(),false);
  assert.equal(await allowBranches.isChecked(),false);
  await allowActor.check();
  await allowObservations.check();
  await review.click();
  await panel.getByRole("alert").getByText(/geçmiş dayanağına.*açıkça izin/u).waitFor();
  await allowBranches.check();
  await review.press("Enter");
  await result.waitFor();
  assert.equal(await result.evaluate(node=>document.activeElement===node),true);
  assert.equal(await result.evaluate(node=>node.scrollWidth>node.clientWidth+2),false);
  assert.equal(await result.getByRole("region",{name:"Onaylanan öykü sonucu"}).count(),4);
  await branch(3,"birinci sonucu").fill("Henüz onaylanmayan yeni sonuç");
  assert.equal(await download.count(),0);
  assert.equal(await allowBranches.isChecked(),false);
  await branch(3,"birinci sonucu").fill(branches[2].sonuclar[0]);
  await allowBranches.check();
  await review.click();
  await result.waitFor();
  const [saved]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.equal(saved.suggestedFilename(),"aura-ayrim-rotasi.json");
  const raw=await readFile(await saved.path());
  const digest=sha(raw);
  assert.equal(digest,await result.locator("[data-story-route-digest]").textContent());
  assert.deepEqual(JSON.parse(raw),{
    surum:7,calisma_sha256:sha(studio.receipt),oyuncu:{paket:1,kimlik:first.id,tasima:true},
    baglantilar:edges.map((edge,i)=>({kimlik:"ayrim-gecidi-"+(i+1),...edge})),
    ipuclari:clues.map((clue,i)=>({paket:packs[i],mekan:roomNames[i],gozlemler:[clue],karar:branches[i]})),
    yol:{secimler:["ayrim-gecidi-1","ayrim-gecidi-2"],donusler:["ayrim-gecidi-3","ayrim-gecidi-4"]},
  });
  assert.equal(raw.at(-1),10);
  await mkdir(diamondOutput,{recursive:true});
  await writeFile(join(diamondOutput,`ayrim-${width}.json`),raw);
  diamondHashes.push(digest);
  await editor.getByRole("button",{name:"Ayrım rotasını kapat",exact:true}).click();
  await result.waitFor({state:"detached"});
  await editor.getByRole("button",{name:"Ayrım rotasını tasarla",exact:true}).click();
  assert.equal(await field(1,"Çıkış","paketi").inputValue(),"");
  assert.equal(await download.count(),0);
  const reopened=panel.getByLabel("Önceden indirilen ayrım taslağını aç",{exact:true});
  const wrong=JSON.parse(raw);
  wrong.calisma_sha256="d".repeat(64);
  await reopened.setInputFiles(file("yanlis-teslim.json",Buffer.from(JSON.stringify(wrong))));
  await panel.getByRole("alert").getByText(/açık Godot teslimine ait/u).waitFor();
  assert.equal(await field(1,"Çıkış","paketi").inputValue(),"");
  await reopened.setInputFiles(file("aura-ayrim-rotasi.json",raw));
  await panel.getByRole("status").getByText(/Ayrım taslağı yeniden açıldı/u).waitFor();
  assert.equal(await field(1,"Çıkış","paketi").inputValue(),"1");
  assert.equal(await branch(3,"birinci sonucu").inputValue(),branches[2].sonuclar[0]);
  assert.deepEqual(await Promise.all([allowActor,allowObservations,allowBranches].map(value=>value.isChecked())),[false,false,false]);
  assert.equal(await download.count(),0);
  await review.click();
  await panel.getByRole("alert").waitFor();
  assert.equal(await download.count(),0);
  await allowActor.check();
  await allowObservations.check();
  await allowBranches.check();
  await review.click();
  await result.waitFor();
  const [reissued]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.deepEqual(await readFile(await reissued.path()),raw);

  // Delayed local file read cannot replace a newer visible edit or make
  // an old approval downloadable after the author changed a decision.
  await page.evaluate(()=>{
    const previous=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){
      if(this.name==="geciken-ayrim.json"){
        const value=this;
        return new Promise(resolve=>{window.__finishDiamondRead=async()=>resolve(await previous.call(value));});
      }
      return previous.call(this);
    };
  });
  await reopened.setInputFiles(file("geciken-ayrim.json",raw));
  await page.waitForFunction(()=>typeof window.__finishDiamondRead==="function");
  await branch(3,"birinci sonucu").fill("Kullanıcının daha yeni yerel taslağı");
  await page.evaluate(()=>window.__finishDiamondRead());
  assert.equal(await branch(3,"birinci sonucu").inputValue(),"Kullanıcının daha yeni yerel taslağı");
  assert.deepEqual(await Promise.all([allowActor,allowObservations,allowBranches].map(value=>value.isChecked())),[false,false,false]);
  assert.equal(await download.count(),0);
  await editor.getByRole("button",{name:"Ayrım rotasını kapat",exact:true}).click();
  console.log(`PASS ${width}: exact explicit package diamond ${digest}; local reopen needs fresh approval and ignores stale file reads`);
}

try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true,
      forcedColors: width === 390 ? "active" : "none" });
    page.setDefaultTimeout(7500);
    const violations = [];
    let review = false;
    page.on("pageerror", error => violations.push(error.message));
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.hostname); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (review && request.method() !== "GET") violations.push("Unexpected Core request: " + url.pathname);
      if (url.pathname === "/api/health") return route.fulfill({ json: { status: "ok" } });
      return route.fulfill({ status: 503, json: { detail: "local UI-only verification" } });
    });
    try {
      await page.goto(origin.href);
      await page.getByRole("button", { name: "AURA kısayolları", exact: true }).click();
      const visual = page.getByRole("button", { name: "Görüntü stüdyosu", exact: true });
      if (!await visual.isVisible()) await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).click();
      await visual.click();
      const story = page.getByRole("region", { name: "Öykü ve karakter kadrosu", exact: true });
      await story.getByRole("button", { name: "Öykü taslağını aç", exact: true }).click();
      await story.getByText("Çok paketli proje kadrosunu incele", { exact: true }).click();
      review = true;
      const panel = story.getByRole("region", { name: "Çok paketli proje kadrosu", exact: true });
      const src = panel.getByLabel("Projenin onaylı kaynak dosyası", { exact: true });
      const catalog = panel.getByLabel("Projenin kadro dizini", { exact: true });
      const assets = panel.getByLabel("Projenin bütün inceleme paketleri", { exact: true });
      const verify = panel.getByRole("button", { name: "Proje paketlerini doğrula", exact: true });
      const download = panel.getByRole("button", { name: "İncelenen proje paketini indir", exact: true });
      assert.equal(await verify.isDisabled(), true);
      await src.setInputFiles(file("proje-kaynagi-onayli.json", source));
      await catalog.setInputFiles(file("kadro-dizini.json", index));
      await assets.setInputFiles(files.slice(1));
      await verify.click();
      await panel.getByRole("alert").getByText("Dizindeki paketlerin tamamını tek seçimde ekle.").waitFor();
      assert.equal(await download.count(), 0);

      await assets.setInputFiles([...files].reverse());
      await verify.click();
      await panel.getByText(`${plan.characters.length} karakter, ${plan.locations.length} mekân, ${files.length} ayrı inceleme paketi doğrulandı.`).waitFor();
      await panel.getByText(sha(source), { exact: true }).waitFor();
      await panel.getByText(sha(index), { exact: true }).waitFor();
      await panel.getByLabel("İncelenen paket", { exact: true }).selectOption(String(files.length - 1));
      const last = expected.paketler.at(-1), actor = plan.characters.at(-1);
      const names = panel.getByRole("list", { name: "Seçilen paketin karakterleri" });
      await names.getByText(actor.name, { exact: true }).waitFor();
      assert.equal(await names.getByRole("listitem").count(), last.karakter_sayisi);
      await panel.getByText(last.sha256, { exact: true }).waitFor();
      const [copy] = await Promise.all([page.waitForEvent("download"), download.click()]);
      assert.equal(copy.suggestedFilename(), last.dosya);
      assert.equal(sha(await readFile(await copy.path())), last.sha256);
      if (manifests) {
        const assembly = panel.getByRole("region", { name: "Tek Godot projesi için üretim bildirimi" });
        const packageChoice = assembly.getByRole("combobox", { name: "Godot için üretim paketi" });
        const productionFile = assembly.getByLabel("Seçilen paketin üretim bildirimi");
        const reveal = assembly.getByRole("button", { name: "Godot aktarım girdilerini göster" });
        assert.equal(await reveal.isDisabled(), true);
        await productionFile.setInputFiles(file("manifest.json", manifests.at(-1)));
        await assembly.getByRole("alert").getByText("Bu üretim bildirimi seçilen onaylı paketten gelmiyor.").waitFor();
        for (const [i,payload] of manifests.entries()) {
          await packageChoice.selectOption(String(i));
          await productionFile.setInputFiles(file("manifest.json",payload));
          await assembly.getByText(`${i+1}. paket: üretim bildirimi önizlemeyle eşleşiyor.`).waitFor();
        }
        await reveal.click();
        const choices = assembly.getByRole("list", { name: "Godot’a verilecek üretim izleri" });
        assert.equal(await choices.getByRole("listitem").count(), manifests.length);
        for (const [i,payload] of manifests.entries()) {
          await choices.getByText(`--paket ${i+1}:${sha(payload)}=KLASÖR`,{ exact: true }).waitFor();
        }
        if (studio) {
          const delivery = assembly.getByRole("region", { name: "Godot teslim makbuzunu incele" });
          const basis = delivery.getByLabel("Godot aktarım dayanağı", { exact: true });
          const receipt = delivery.getByLabel("Godot teslim makbuzu", { exact: true });
          const approved = delivery.getByLabel("Aktarımdan kaydettiğin teslim izi (isteğe bağlı)");
          const compare = delivery.getByRole("button", { name:"Godot makbuzu ile dayanağı karşılaştır" });
          assert.equal(await compare.isDisabled(), true);
          await basis.setInputFiles(file("aura-proje-aktarim-kaynagi.json",studio.basis));
          await receipt.setInputFiles(file("aura-proje-dosyalari.json",studio.receipt));
          await approved.fill("0".repeat(64));
          await compare.click();
          await delivery.getByRole("alert").getByText("Godot’un verdiği teslim izi seçilen makbuzla eşleşmiyor.").waitFor();
          const editor = delivery.getByRole("region",{name:"Paketler arası geçit taslağı"});
          if (passageOutput) {
            await approved.fill("");
            await compare.click();
            await delivery.getByText("İzi aktarımda kaydettiğin değerle karşılaştırmadan orijinal makbuz onaylanmış sayılmaz.").waitFor();
            assert.equal(await editor.count(),0);
          }
          await approved.fill(sha(studio.receipt));
          await compare.click();
          const saved = JSON.parse(studio.receipt);
          await delivery.getByRole("status").getByText(
            `${saved.karakter_sayisi} karakter, ${saved.sahne_sayisi} mekân dilimi ve ${Object.keys(saved.dosyalar).length} dosya kaydı eşleşiyor.`).waitFor();
          await delivery.getByText(`--dogrula PROJE --teslim-onayi ${sha(studio.receipt)}`,{ exact:true }).waitFor();
          if(trimOutput) trimHashes.push(await inspectStationTrim(page,width,editor,files,trimOutput));
          if(lightingOutput) lightingHashes.push(await inspectLightingAuthoring(page,width,editor,studio,
            process.env.AURA_PROJECT_LIGHTING_ROUTE,process.env.AURA_PROJECT_LIGHTING_PLAN,lightingOutput));
          if(ledgerOutput) ledgerHashes.push(await inspectLedgerAuthoring(page,width,editor,studio,
            process.env.AURA_PROJECT_LEDGER_ROUTE,ledgerOutput));
          if(correctionOutput) await inspectCorrectionAuthoring(page,width,editor);
          if(clueCorrectionOutput) await inspectClueCorrection(page,width,editor);
          if(passageOutput){
            await editor.getByRole("button",{name:"Paket geçidini tasarla",exact:true}).click();
            const check=editor.getByRole("button",{name:"Geçidi incele",exact:true});
            const download=editor.getByRole("button",{name:"İncelenen geçidi indir",exact:true});
            const actor=editor.getByLabel("Çıkış diliminin oyuncusu",{exact:true});
            const permit=editor.getByRole("checkbox");
            const receipt=editor.getByRole("region",{name:"İncelenen paket geçidi",exact:true});
            const getSide = (label) => editor.getByRole("group",{name:label,exact:true});
            assert.equal(await actor.isDisabled(),true);
            await check.click();
            await editor.getByRole("alert").getByText("Çıkış için bir paket seç.",{exact:true}).waitFor();
            const first=plan.characters[0];
            const outgoing=getSide("Çıkış"), incoming=getSide("Varış");
            await outgoing.getByLabel("Çıkış paketi",{exact:true}).selectOption("1");
            await outgoing.getByLabel("Çıkış mekân dilimi",{exact:true}).selectOption(first.location);
            const available=await actor.locator("option").evaluateAll(items=>items.map(x=>x.value).filter(Boolean));
            assert.ok(available.includes(first.id));
            assert.ok(!available.includes(plan.characters.at(-1).id));
            await actor.selectOption(first.id);
            assert.equal(await incoming.locator('option[value="1"]').count(),0);
            await incoming.getByLabel("Varış paketi",{exact:true}).selectOption("2");
            const room=await incoming.getByLabel("Varış mekân dilimi",{exact:true}).locator("option").nth(1).getAttribute("value");
            await incoming.getByLabel("Varış mekân dilimi",{exact:true}).selectOption(room);
            for(const [side,label,name,x,z] of [[outgoing,"Çıkış","Atölye çıkışı",165,190],[incoming,"Varış","Kuzey eşiği",-165,188]]){
              await side.getByLabel(label+" işareti adı",{exact:true}).fill(name);
              await side.getByRole("spinbutton",{name:label+" yatay konumu",exact:true}).fill(String(x));
              await side.getByRole("spinbutton",{name:label+" derinliği",exact:true}).fill(String(z));
            }
            await check.click();
            await editor.getByRole("alert").getByText("Bu karakterin varış dilimine geçmesine açıkça izin ver.",{exact:true}).waitFor();
            await permit.check();
            await check.press("Enter");
            await receipt.waitFor();
            assert.equal(await receipt.evaluate(node=>document.activeElement===node),true);
            const [file]=await Promise.all([page.waitForEvent("download"),download.click()]);
            const raw=await readFile(await file.path());
            const digest=sha(raw);
            const submitted=JSON.parse(raw);
            assert.equal(file.suggestedFilename(),"aura-paket-gecidi.json");
            assert.equal(digest,await receipt.locator("[data-story-passage-digest]").textContent());
            assert.deepEqual(submitted,{surum:1,calisma_sha256:sha(studio.receipt),
              oyuncu:{paket:1,kimlik:first.id,tasima:true},baglantilar:[{kimlik:"paket-gecidi",
                cikis:{paket:1,mekan:first.location,ad:"Atölye çıkışı",x_cm:165,derinlik_cm:190},
                varis:{paket:2,mekan:room,ad:"Kuzey eşiği",x_cm:-165,derinlik_cm:188}}]});
            assert.equal(await receipt.evaluate(node=>node.scrollWidth>node.clientWidth+2),false);
            await outgoing.getByRole("spinbutton",{name:"Çıkış yatay konumu",exact:true}).fill("166");
            assert.equal(await download.count(),0);
            assert.equal(await permit.isChecked(),false);
            await outgoing.getByLabel("Çıkış paketi",{exact:true}).selectOption("2");
            assert.equal(await incoming.getByLabel("Varış paketi",{exact:true}).inputValue(),"");
            assert.equal(await actor.inputValue(),"");
            assert.equal(await outgoing.getByRole("spinbutton",{name:"Çıkış yatay konumu",exact:true}).inputValue(),"");
            await mkdir(passageOutput,{recursive:true});
            await writeFile(join(passageOutput,`gecit-${width}.json`),raw);
            passageHashes.push(digest);
            console.log(`PASS ${width}: exact explicit package passage ${digest}`);
          }
          if(routeOutput) await inspectRouteAuthoring(page,width,editor);
          if(observationOutput) await inspectObservationAuthoring(page,width,editor);
          if(decisionOutput) await inspectObservationAuthoring(page,width,editor,true);
          if(branchOutput) await inspectObservationAuthoring(page,width,editor,false,true);
          if(diamondOutput) await inspectDiamondAuthoring(page,width,editor);
          if(process.env.AURA_PROJECT_DIAMOND_CORRECTION_EVIDENCE)
            diamondCorrectionHashes.push(await inspectDiamondCorrection(page,width,editor,source,studio));
          if (saved.surum===2) {
            for (const alteration of ["missing","unknown"]) {
              const stale=structuredClone(saved);
              if(alteration==="missing")delete stale.dosyalar[stale.ek_kaynaklar[0]];
              else stale.ek_kaynaklar[0]="yerel-olmayan.gd";
              const forgedBytes=Buffer.from(JSON.stringify(stale));
              await receipt.setInputFiles(file("aura-proje-dosyalari.json",forgedBytes));
              await approved.fill(sha(forgedBytes));
              await compare.click();
              await delivery.getByRole("alert").waitFor();
              assert.equal(await delivery.getByRole("status").count(),0);
            }
            await receipt.setInputFiles(file("aura-proje-dosyalari.json",studio.receipt));
            await approved.fill(sha(studio.receipt));
          }
          const invalid = JSON.parse(studio.basis);
          invalid.paketler[0].sahneler[0] = "p0099-olmayan";
          await basis.setInputFiles(file("aura-proje-aktarim-kaynagi.json",Buffer.from(JSON.stringify(invalid))));
          await compare.click();
          await delivery.getByRole("alert").getByText("Godot tesliminin üretim paketleri seçilen dosya izleriyle eşleşmiyor.").waitFor();
          assert.equal(await delivery.getByRole("status").count(),0);
        }
        const changed = JSON.parse(manifests.at(-1));
        changed.characters[0].role = "İncelenmeyen rol";
        await productionFile.setInputFiles(file("manifest.json", Buffer.from(JSON.stringify(changed))));
        await assembly.getByRole("alert").getByText("Üretilen karakterin sırası, rolü veya malzeme seçimi paketten farklı.").waitFor();
        assert.equal(await reveal.isDisabled(), true);
        assert.equal(await choices.count(), 0);
        await productionFile.setInputFiles(file("manifest.json", manifests.at(-1)));
        await assembly.getByText(`${manifests.length}. paket: üretim bildirimi önizlemeyle eşleşiyor.`).waitFor();
        await reveal.click();
        await choices.waitFor();
      }
      const forged = structuredClone(expected);
      forged.karakterler[0].varlik_sha256 = forged.karakterler[1].varlik_sha256;
      await catalog.setInputFiles(file("kadro-dizini.json", Buffer.from(JSON.stringify(forged))));
      assert.equal(await download.count(), 0);
      assert.equal(await panel.getByRole("region", {name:"Tek Godot projesi için üretim bildirimi"}).count(),0);
      await verify.click();
      await panel.getByRole("alert").getByText("Proje kadrosunda kayıp, tekrar, farklı rol veya onaysız sıra var.").waitFor();
      assert.equal(await download.count(), 0);
      await catalog.setInputFiles(file("kadro-dizini.json", index));
      await assets.setInputFiles([file(files[0].name, Buffer.concat([files[0].buffer, Buffer.from(" ")])), ...files.slice(1)]);
      await verify.click();
      await panel.getByRole("alert").getByText(`${files[0].name}: paket değişmiş; yeniden incele.`).waitFor();
      await story.getByText("Çok paketli proje kadrosunu incele", { exact: true }).click();
      await panel.waitFor({ state: "detached" });
      await story.getByText("Çok paketli proje kadrosunu incele", { exact: true }).click();
      await verify.waitFor();
      assert.equal(await verify.isDisabled(), true);
      assert.equal(await download.count(), 0);
      await story.getByRole("button", { name: "Öykü taslağını kapat", exact: true }).click();
      assert.equal(await panel.count(), 0);
      assert.deepEqual(violations, []);
      console.log(`PASS ${width}: ${plan.characters.length} characters, exact file digest, no upload and no stale receipt.`);
    } finally { await page.close(); }
  }
  if(passageOutput) {
    assert.equal(passageHashes.length,2);
    assert.equal(passageHashes[0],passageHashes[1]);
  }
  if(routeOutput) {
    assert.equal(routeHashes.length,2);
    assert.equal(routeHashes[0],routeHashes[1]);
  }
  if(observationOutput) {
    assert.equal(observationHashes.length,2);
    assert.equal(observationHashes[0],observationHashes[1]);
  }
  if(decisionOutput) {
    assert.equal(decisionHashes.length,2);
    assert.equal(decisionHashes[0],decisionHashes[1]);
  }
  if(branchOutput) {
    assert.equal(branchHashes.length,2);
    assert.equal(branchHashes[0],branchHashes[1]);
  }
  if(diamondOutput) {
    assert.equal(diamondHashes.length,2);
    assert.equal(diamondHashes[0],diamondHashes[1]);
  }
  if(correctionOutput) {
    assert.equal(correctionHashes.length,2);
    assert.equal(correctionHashes[0],correctionHashes[1]);
  }
  if(clueCorrectionOutput) {
    assert.equal(clueCorrectionHashes.length,2);
    assert.equal(clueCorrectionHashes[0],clueCorrectionHashes[1]);
  }
  if(process.env.AURA_PROJECT_DIAMOND_CORRECTION_EVIDENCE) {
    assert.equal(diamondCorrectionHashes.length,2);
    assert.equal(diamondCorrectionHashes[0],diamondCorrectionHashes[1]);
  }
  if(trimOutput) {
    assert.equal(trimHashes.length,2);
    assert.deepEqual(trimHashes[0],trimHashes[1]);
  }
  if(lightingOutput) {
    assert.equal(lightingHashes.length,2);
    assert.equal(lightingHashes[0],lightingHashes[1]);
  }
  if(ledgerOutput) {
    assert.equal(ledgerHashes.length,2);
    assert.equal(ledgerHashes[0],ledgerHashes[1]);
  }
  if(revisionOutput) {
    assert.equal(revisionHashes.length,2);
    assert.equal(revisionHashes[0],revisionHashes[1]);
  }
} finally { await browser.close(); }
