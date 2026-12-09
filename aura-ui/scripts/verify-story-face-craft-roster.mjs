/** Exact local browser-authored V3 face selections for a real reviewed 25-role batch. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(origin.protocol!=="http:"||origin.hostname!=="127.0.0.1")throw Error("Use a local packaged preview.");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),
  args:runtime?.args.filter(arg=>!["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"].includes(arg)),
  headless:true});
const sourceFile=process.env.AURA_FACE_CRAFT_STORY, evidence=process.env.AURA_EVIDENCE_DIR;
if(!sourceFile||!evidence)throw Error("Provide the approved original local story batch and a fresh output directory.");
const source=await readFile(sourceFile);
const actors=JSON.parse(source).characters;
assert.equal(actors.length,25);
const [first,middle,last]=[actors[0],actors[10],actors[24]];
const sha=raw=>createHash("sha256").update(raw).digest("hex");
const file=(name,buffer)=>({name,mimeType:"application/json",buffer});
await mkdir(evidence,{recursive:true});
const comparisons=[];
try {
  for(const width of [390,1280]){
    const page=await browser.newPage({viewport:{width,height:900},acceptDownloads:true,
      forcedColors:width===390?"active":"none"});
    const prohibited=[];
    page.setDefaultTimeout(9500);
    page.on("pageerror",error=>prohibited.push(error.message));
    await page.route("**/*",route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin!==origin.origin){prohibited.push(url.href);return route.abort();}
      if(!url.pathname.startsWith("/api/"))return route.continue();
      if(req.method()!=="GET")prohibited.push(req.method()+" "+url.pathname);
      if(url.pathname==="/api/health")return route.fulfill({json:{status:"ok"}});
      return route.fulfill({status:503,json:{detail:"local UI-only verification"}});
    });
    try {
      await page.goto(origin.href);
      await page.getByRole("button",{name:"AURA kısayolları",exact:true}).click();
      const visual=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
      if(!await visual.isVisible())await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
      await visual.click();
      const card=page.getByRole("region",{name:"Öykü portre atölyesi",exact:true});
      await card.getByRole("button",{name:"Portre atölyesini aç",exact:true}).press("Enter");
      const sourceInput=card.locator('input[aria-label="Portre öyküsü dosyası seç"]');
      const planInput=card.locator('input[aria-label="Portre taslağı aç"]');
      const optionsInput=card.locator('input[aria-label="Yerel üretim seçeneklerini taslağa aç"]');
      const review=card.getByRole("button",{name:"Portre planını incele",exact:true});
      const download=card.getByRole("button",{name:"İncelenen portre planını indir",exact:true});
      const downloadOptions=card.getByRole("button",{name:"Üretim seçeneklerini ayrı indir",exact:true});
      const roster=card.getByRole("region",{name:"Kadro için ayrıntılı yüz işçiliği",exact:true});
      const search=roster.getByRole("searchbox",{name:"Portre kadrosunda ara",exact:true});
      const check=person=>roster.getByRole("checkbox",{name:person.name+" yüz işçiliği",exact:true});
      await sourceInput.setInputFiles(file("kadro-0001.json",source));
      await card.getByText("25 öykü karakteri bulundu.",{exact:true}).waitFor();
      assert.equal(await roster.count(),0);
      assert.equal(await card.getByRole("button",{name:"Yerel üretim seçeneklerini taslağa aç",exact:true}).isDisabled(),true);
      await card.getByRole("button",{name:"Eksik portreleri gözden geçir",exact:true}).click();
      await card.getByRole("button",{name:"Yalnız eksik portreleri taslağa ekle",exact:true}).click();
      await roster.getByRole("status").getByText("0 / 25 portre seçildi.",{exact:true}).waitFor();
      await roster.getByRole("button",{name:"Yüz işçiliği için karakter seç",exact:true}).press("Enter");
      assert.equal(await roster.getByRole("checkbox").count(),25);
      await check(last).check();
      await search.fill(first.id);
      // The exact label identifies a single checkbox even if the filter also matches 10–19.
      assert.equal(await check(last).count(),0);
      await check(first).focus();
      await check(first).press("Space");
      await search.fill(middle.id);
      await check(middle).check();
      await roster.getByRole("status").getByText("3 / 25 portre seçildi.",{exact:true}).waitFor();
      await roster.getByText("Seçilen portrelerin tamamını gör",{exact:true}).click();
      const tray=roster.getByRole("list",{name:"Yüz işçiliği için seçilen portreler"});
      assert.equal(await tray.getByRole("listitem").count(),3);
      assert.ok((await tray.getByRole("listitem").allTextContents())[2].includes(last.name));
      await search.fill("seçimde olmayan hayalî ad");
      assert.equal(await roster.getByRole("checkbox").count(),0);
      await roster.getByText("Aramanla eşleşen portre yok.",{exact:true}).waitFor();
      await roster.getByRole("status").getByText("3 / 25 portre seçildi.",{exact:true}).waitFor();
      await card.getByRole("button",{name:"Geri al",exact:true}).click();
      await roster.getByRole("status").getByText("2 / 25 portre seçildi.",{exact:true}).waitFor();
      await card.getByRole("button",{name:"Yinele",exact:true}).click();
      await roster.getByRole("status").getByText("3 / 25 portre seçildi.",{exact:true}).waitFor();
      await card.getByLabel("Öykü karakteri",{exact:true}).selectOption(last.id);
      await card.getByRole("checkbox",{name:"Düzenlenebilir yatay bakış",exact:true}).check();
      await review.click();
      await card.getByText("Yüz işçiliği için Sürüm 3", {exact:false}).waitFor();
      const [planFile]=await Promise.all([page.waitForEvent("download"),download.click()]);
      const plan=await readFile(await planFile.path());
      const [optFile]=await Promise.all([page.waitForEvent("download"),downloadOptions.click()]);
      const options=await readFile(await optFile.path());
      const stamp=sha(options);
      assert.equal(stamp,await card.locator('[data-portrait="options"]').textContent());
      assert.equal(sha(plan),await card.locator('[data-portrait="plan"]').textContent());
      assert.deepEqual(JSON.parse(plan).portreler.map(row=>row.karakter),actors.map(person=>person.id));
      const selected=JSON.parse(options);
      assert.deepEqual(selected,{surum:3,oyku_sha256:sha(source),portre_sha256:sha(plan),ayrintili_iris:[],
        yatay_bakis:[last.id],kas_mimigi:[],goz_ifadesi:[],yuz_isciligi:[first.id,middle.id,last.id]});

      await optionsInput.setInputFiles(file("wrong.json",Buffer.from(JSON.stringify({...selected,portre_sha256:"0".repeat(64)}))));
      await card.getByRole("status").getByText("Seçenekler bu öykü ve incelenen portre planına ait değil.",{exact:true}).waitFor();
      assert.ok(await downloadOptions.isEnabled(),"A foreign options file must not discard the prior exact receipt.");
      await optionsInput.setInputFiles(file("portre-uretim-secenekleri.json",options));
      await card.getByRole("status").getByText("Üretim seçenekleri taslağa açıldı. Yeni dosya izini almadan önce yeniden incele.",{exact:true}).waitFor();
      assert.equal(await downloadOptions.count(),0);
      assert.equal(await download.isDisabled(),true);
      await review.click();
      await card.locator('[data-portrait="options"]').getByText(stamp,{exact:true}).waitFor();
      assert.ok(await downloadOptions.isEnabled());
      assert.equal(await roster.evaluate(node=>node.scrollWidth>node.clientWidth+2),false);
      await search.fill("kisi-2");
      await roster.getByRole("button",{name:/^Gösterilenlerden \d+ portreyi ekle$/u}).click();
      const confirmation=roster.getByRole("group",{name:"Toplu yüz işçiliği taslak onayı",exact:true});
      const additions=actors.filter(person=>person.id.includes("kisi-2")&&!selected.yuz_isciligi.includes(person.id));
      assert.equal(await confirmation.getByRole("list",{name:"Toplu işlemdeki portreler",exact:true}).getByRole("listitem").count(),
        additions.length);
      await search.fill("");
      assert.equal(await confirmation.count(),0,"A changed visible scope must retire bulk selection.");
      await roster.getByRole("status").getByText("3 / 25 portre seçildi.",{exact:true}).waitFor();
      await roster.getByRole("button",{name:"Gösterilenlerden 22 portreyi ekle",exact:true}).click();
      assert.equal(await confirmation.getByRole("listitem").count(),22);
      assert.equal(await check(last).isChecked(),true);
      await confirmation.getByRole("button",{name:"Bu adları taslağa ekle",exact:true}).click();
      await roster.getByRole("status").getByText("25 / 25 portre seçildi.",{exact:true}).waitFor();
      assert.equal(await downloadOptions.count(),0);
      await review.click();
      const [allFile]=await Promise.all([page.waitForEvent("download"),downloadOptions.click()]);
      const all=await readFile(await allFile.path());
      assert.deepEqual(JSON.parse(all),{...selected,yuz_isciligi:actors.map(person=>person.id)});
      await writeFile(join(evidence,`all-options-${width}.json`),all);
      await card.getByRole("button",{name:"Geri al",exact:true}).click();
      await roster.getByRole("status").getByText("3 / 25 portre seçildi.",{exact:true}).waitFor();
      await planInput.setInputFiles(file("legacy.json",Buffer.from(JSON.stringify({surum:1,portreler:[
        {karakter:first.id,yuz:"oval",sac:"katli",kas:"dogal",sac_rengi:"#594239",iris_rengi:"#4B5649"}]}))));
      await card.getByRole("status").getByText("Portre taslağı açıldı. İndirmeden önce tekrar incele.",{exact:true}).waitFor();
      assert.equal(await roster.count(),0);
      assert.equal(await downloadOptions.count(),0);
      assert.deepEqual(prohibited,[]);
      comparisons.push({story:sha(source),plan:sha(plan),options:stamp});
      await writeFile(join(evidence,`story-${width}.json`),source);
      await writeFile(join(evidence,`portrait-${width}.json`),plan);
      await writeFile(join(evidence,`options-${width}.json`),options);
      console.log(`PASS ${width}: exact explicit V3 sha ${stamp}, 3 selected in 25, unchanged model boundary`);
    } finally {await page.close();}
  }
  assert.deepEqual(comparisons[0],comparisons[1]);
} finally {await browser.close();}
