/** Called only inside the actual local reviewed projects browser smoke. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir,readFile,writeFile } from "node:fs/promises";
import { join } from "node:path";

const stamp=raw=>createHash("sha256").update(raw).digest("hex");
const file=(name,buffer)=>({name,buffer,mimeType:"application/json"});

export async function inspectDiamondCorrection(page,width,editor,source,studio) {
  const prior=await readFile(process.env.AURA_PROJECT_DIAMOND_NOTE);
  const old=JSON.parse(prior);
  assert.equal(old.sonraki_kadro_sha256,stamp(source));
  assert.equal(old.sonraki_teslim_sha256,stamp(studio.receipt));
  await editor.getByRole("button",{name:"Ayrım düzeltmesini aç",exact:true}).click();
  const region=editor.getByRole("region",{name:"Önceki ayrımı yeni teslimde düzelt",exact:true});
  const input=region.getByLabel("Yerel ayrım düzeltme notu",{exact:true});
  const key=region.getByLabel("Saklanan ayrım notu izi",{exact:true});
  const open=region.getByRole("button",{name:"Ayrım düzeltme notunu aç",exact:true});
  assert.equal(await open.isDisabled(),true);
  await input.setInputFiles(file("ayrim-duzeltme.json",prior));
  await key.fill("0".repeat(64));await open.click();
  await region.getByRole("alert").getByText(/verilen kesin izle eşleşmiyor/u).waitFor();
  const foreign=Buffer.from(JSON.stringify({...old,sonraki_dizin_sha256:"d".repeat(64)}));
  await input.setInputFiles(file("ayrim-baska-dizin.json",foreign));
  await key.fill(stamp(foreign));await open.click();
  await region.getByRole("alert").getByText(/kesin yeni teslimin kendi kadro dizininde/u).waitFor();
  await input.setInputFiles(file("ayrim-duzeltme.json",prior));
  await key.fill(stamp(prior));await open.click();
  const panel=region.getByRole("region",{name:"Ayrım rotası taslağı",exact:true});
  await panel.getByRole("heading",{name:"Ayrım rotası · Sürüm 7",exact:true}).waitFor();
  const compare=panel.getByRole("region",{name:"İki karar dalını karşılaştır",exact:true});
  const alignment=compare.getByRole("checkbox");
  const actor=panel.getByLabel("Rotanın ilk çıkışındaki oyuncu",{exact:true});
  const transport=panel.getByRole("checkbox",{name:/yalnız bu rota boyunca taşınmasına/u});
  const observe=panel.getByRole("checkbox",{name:/Bu gözlemlerin yalnız onaylı dilimlere/u});
  const decisions=panel.getByRole("checkbox",{name:/Seçim sonuçlarını ve gösterilen geçmiş dayanaklarını/u});
  const legs=[1,2,3,4].map(leg=>panel.getByRole("checkbox",{name:`${leg}. yeni geçidi öncekiyle karşılaştırdım`,exact:true}));
  const review=panel.getByRole("button",{name:"Ayrım rotasını incele",exact:true});
  const download=panel.getByRole("button",{name:"İncelenen ayrım rotasını indir",exact:true});
  assert.equal(await actor.inputValue(),"");
  assert.equal(await alignment.isDisabled(),true);
  for(const item of [transport,observe,decisions,...legs]) assert.equal(await item.isChecked(),false);
  const selectedFields=[
    [1,"Çıkış","1","giris","Çatı işaretli çıkış","168","189"],
    [1,"Varış","2","atolye","Atölye dalı varışı","-172","191"],
    [2,"Çıkış","1","giris","Çatı mavi çıkış","-171","191"],
    [2,"Varış","2","giris","Bağımsız çatı varışı","172","190"],
    [3,"Çıkış","2","atolye","Atölye dalı dönüşü","174","190"],
    [3,"Varış","1","atolye","Birinci ortak varış","-174","187"],
    [4,"Çıkış","2","giris","Bağımsız çatı dönüşü","-170","188"],
    [4,"Varış","1","atolye","İkinci ortak varış","173","189"],
  ];
  for(const [leg,end,pack,room,name,x,z] of selectedFields) {
    const label=`${leg}. geçit · ${end} `;
    const field=key=>panel.getByLabel(label+key,{exact:true});
    assert.equal(await field("paketi").inputValue(),"");
    assert.equal(await field("işareti adı").inputValue(),"");
    await field("paketi").selectOption(pack);await field("mekân dilimi").selectOption(room);
    await field("işareti adı").fill(name);await field("yatay konumu").fill(x);await field("derinliği").fill(z);
  }
  await actor.selectOption("rol-1");
  const observation=(stage,label)=>panel.getByLabel(stage+". mekân · 1. gözlem "+label,{exact:true});
  const branch=(stage,label)=>panel.getByLabel(stage+". mekân sonucu "+label,{exact:true});
  const titles=["Yeni ortak kayıt","Atölye saati","Çatıdaki mavi çizgi","Yeni ortak son kayıt"];
  for(const [i,title] of titles.entries()) {
    const stage=i+1;
    const caption=i===0?"Yenilenen ortak ipucundaki iki işareti tek tek ayırt et.":title+" için yeni vardiya kaydını oku.";
    assert.equal(await observation(stage,"metni").inputValue(),"");
    assert.equal(await branch(stage,"birinci seçeneği").inputValue(),"");
    await observation(stage,"adı").fill(title);await observation(stage,"metni").fill(caption);
    await observation(stage,"nesnesi").selectOption(["defter","numune","mercek","defter"][i]);
    await observation(stage,"yatay konumu").fill("0");await observation(stage,"derinliği").fill("145");
    await branch(stage,"sorusu").fill(title+" hangi ipucuyla uyuşuyor?");
    await branch(stage,"birinci seçeneği").fill(i===0?"Tıkırtının izi":"İlk ölçüm");
    await branch(stage,"ikinci seçeneği").fill(i===0?"Mavi işaretin izi":"İkinci ölçüm");
    await branch(stage,"birinci sonucu").fill(title+" için ilk ölçüm kaydedildi.");
    await branch(stage,"ikinci sonucu").fill(title+" için ikinci ölçüm kaydedildi.");
    if(i>0) {
      const selector=branch(stage,"önceki mekânı");
      assert.deepEqual(await selector.locator("option").evaluateAll(options=>options.map(option=>option.value)),["","1:giris"]);
      await selector.selectOption("1:giris");
      await branch(stage,"önceki birinci seçim anısı").fill("Yeni ortak kayıttaki tıkırtıyı hatırla.");
      await branch(stage,"önceki ikinci seçim anısı").fill("Yeni ortak kayıttaki mavi işareti hatırla.");
    }
  }
  await panel.getByText("Ortak ayrım: önceki gözlemler ve karar",{exact:true}).click();
  await panel.getByText("Eski defterin 1. işaretini yorumla.",{exact:false}).first().waitFor();
  await compare.getByText(/Yeni seçenek: Tıkırtının izi.*2 · atolye.*1 · atolye/u).waitFor();
  await compare.getByText(/Yeni seçenek: Mavi işaretin izi.*2 · giris.*1 · atolye/u).waitFor();
  const progress=panel.getByRole("region",{name:"Yarım ayrımı sakla veya aç",exact:true});
  await branch(4,"ikinci sonucu").fill("");
  const [paused]=await Promise.all([page.waitForEvent("download"),
    progress.getByRole("button",{name:"Yarım ayrımı indir",exact:true}).click()]);
  assert.equal(paused.suggestedFilename(),"aura-ayrim-yarim-taslagi.json");
  const scratch=await readFile(await paused.path()), unfinished=JSON.parse(scratch);
  assert.equal(unfinished.not_sha256,stamp(prior));
  assert.equal(unfinished.taslak_duraklar.find(row=>row.dilim==="1:atolye").secim_taslagi.iki_sonuc,"");
  for(const key of ["baglantilar","ipuclari","oyuncu","tasima","onay","yol"])assert.equal(Object.hasOwn(unfinished,key),false);
  const partialFile=progress.getByLabel("Yerel yarım ayrım dosyası",{exact:true});
  await branch(4,"ikinci sonucu").fill("Yabancı dosya açık düzenlemeyi silmemeli.");
  await partialFile.setInputFiles(file("baska-taslak.json",Buffer.from(JSON.stringify({
    ...unfinished,not_sha256:"f".repeat(64),
  }))));
  await progress.getByRole("alert").getByText(/aynı kesin not ve yeni teslimde/u).waitFor();
  assert.equal(await branch(4,"ikinci sonucu").inputValue(),"Yabancı dosya açık düzenlemeyi silmemeli.");
  await partialFile.setInputFiles(file("dogru-taslak.json",scratch));
  await progress.getByRole("status").getByText(/Yarım rota açıldı/u).waitFor();
  assert.equal(await branch(4,"ikinci sonucu").inputValue(),"");
  assert.equal(await branch(3,"önceki ikinci seçim anısı").inputValue(),"Yeni ortak kayıttaki mavi işareti hatırla.");
  for(const item of [alignment,transport,observe,decisions,...legs]) assert.equal(await item.isChecked(),false);
  await branch(4,"ikinci sonucu").fill("Yeni ortak son kayıt için ikinci ölçüm kaydedildi.");
  await review.click();
  await panel.getByRole("alert").getByText(/İki yeni karar dalını ve birleşimini karşılaştırdığını/u).waitFor();
  await alignment.check();await review.click();
  await panel.getByRole("alert").getByText(/Her yeni geçidi öncekiyle/u).waitFor();

  // Moving the shared root retires all three recall bindings but does
  // not erase branch outcomes. Undo restores typed plan, not approval.
  const newShared=panel.getByLabel("1. geçit · Çıkış mekân dilimi",{exact:true});
  await newShared.selectOption("atolye");
  await panel.getByRole("status").getByText(/3 önceki ortak dayanak kaldırıldı/u).waitFor();
  await panel.getByRole("button",{name:"Rota değişikliğini geri al",exact:true}).click();
  assert.equal(await newShared.inputValue(),"giris");
  assert.equal(await branch(2,"birinci sonucu").inputValue(),"Atölye saati için ilk ölçüm kaydedildi.");
  assert.equal(await branch(2,"önceki mekânı").inputValue(),"1:giris");
  assert.equal(await alignment.isChecked(),false);
  assert.equal(await decisions.isChecked(),false);
  async function permit() {
    for(const entry of legs) { if(!await entry.isChecked())await entry.check(); }
    await alignment.check();
    await transport.check();await observe.check();await decisions.check();
  }
  await permit();
  await branch(1,"ikinci seçeneği").fill("tıkırtının izi");
  assert.equal(await alignment.isChecked(),false);
  assert.equal(await transport.isChecked(),false);
  assert.equal(await decisions.isChecked(),false);
  await permit();await review.click();
  await panel.getByRole("alert").getByText(/seçenek.*farklı/u).waitFor();
  await branch(1,"ikinci seçeneği").fill("Mavi işaretin izi");
  await permit();await review.click();await download.waitFor();

  const [picked]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.equal(picked.suggestedFilename(),"aura-ayrim-rotasi.json");
  const raw=await readFile(await picked.path()), prepared=JSON.parse(raw);
  assert.equal(prepared.surum,7);
  assert.deepEqual(prepared.ipuclari[0].karar.secenekler,["Tıkırtının izi","Mavi işaretin izi"]);
  assert.deepEqual(prepared.yol,{secimler:["ayrim-gecidi-1","ayrim-gecidi-2"],donusler:["ayrim-gecidi-3","ayrim-gecidi-4"]});
  const reopen=panel.getByLabel("Önceden indirilen ayrım taslağını aç",{exact:true});
  const oldRaw=await readFile(process.env.AURA_PROJECT_DIAMOND_OLD);
  await reopen.setInputFiles(file("onceki-ayrim.json",oldRaw));
  await panel.getByRole("alert").getByText(/açık Godot teslimine ait/u).waitFor();
  assert.equal(await observation(1,"adı").inputValue(),"Yeni ortak kayıt");
  await reopen.setInputFiles(file("yeni-ayrim.json",raw));
  await panel.getByRole("status").getByText(/Ayrım taslağı yeniden açıldı/u).waitFor();
  for(const entry of [...legs,alignment,transport,observe,decisions])assert.equal(await entry.isChecked(),false);
  assert.equal(await download.count(),0);
  await permit();await review.click();
  const [again]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.deepEqual(await readFile(await again.path()),raw);
  const out=process.env.AURA_PROJECT_DIAMOND_CORRECTION_EVIDENCE;
  await mkdir(out,{recursive:true});
  await writeFile(join(out,`duzeltilmis-ayrim-${width}.json`),raw,{flag:"wx"});
  await writeFile(join(out,`yarim-ayrim-${width}.json`),scratch,{flag:"wx"});
  console.log(`PASS ${width}: exact V7 shared clue, two separately chosen branches and common rejoin ${stamp(raw)}`);
  return stamp(raw);
}
