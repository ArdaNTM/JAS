/** Browser → native handoff using two exact approved source batches. No renderer in the page. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const { chromium }=await import(process.env.AURA_BROWSER_MODULE||"playwright-core");
const origin=new URL(process.env.AURA_PREVIEW_URL||"http://127.0.0.1:4173");
if(origin.protocol!=="http:"||origin.hostname!=="127.0.0.1")throw Error("Use an existing local preview only.");
const runtime=process.env.AURA_TEST_CHROMIUM_MODULE?(await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE||await runtime?.executablePath(),
  args:runtime?.args.filter(arg=>!["--disable-web-security","--disable-site-isolation-trials","--allow-running-insecure-content","--single-process"].includes(arg)),
  headless:true});
const base=process.env.AURA_REVIEWED_STORY_PROJECT;
const evidence=process.env.AURA_EVIDENCE_DIR;
if(!base||!evidence)throw Error("Provide reviewed local project fixtures and a separate output directory.");
const sha=raw=>createHash("sha256").update(raw).digest("hex");
const batchFiles=["kadro-0001.json","kadro-0002.json"];
const sourceFiles=await Promise.all(batchFiles.map(path=>readFile(join(base,path))));
const index=JSON.parse(await readFile(join(base,"kadro-dizini.json")));
assert.deepEqual(sourceFiles.map(raw=>JSON.parse(raw).characters.length),[25,5]);
assert.deepEqual(sourceFiles.map(sha),index.paketler.map(row=>row.sha256));
await mkdir(evidence,{recursive:true});
const byWidth=[];
try {
  for(const width of [390,1280]){
    const page=await browser.newPage({viewport:{width,height:900},acceptDownloads:true,
      forcedColors:width===390?"active":"none"});
    const tested=[], forbidden=[];
    page.setDefaultTimeout(9000);
    page.on("pageerror",error=>forbidden.push(error.message));
    await page.route("**/*",route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin!==origin.origin){forbidden.push(url.href);return route.abort();}
      if(!url.pathname.startsWith("/api/"))return route.continue();
      if(req.method()!=="GET")forbidden.push(req.method()+" "+url.pathname);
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
      const source=card.locator('input[aria-label="Portre öyküsü dosyası seç"]');
      const review=card.getByRole("button",{name:"Portre planını incele",exact:true});
      const download=card.getByRole("button",{name:"İncelenen portre planını indir",exact:true});
      const existing={karakter:"",yuz:"ince",sac:"katli",kas:"kemerli",sac_rengi:"#594239",iris_rengi:"#4B5649",
        sac_dokusu:"kivircik",sac_ayrimi:"sol",sac_hacmi:125};
      for(const [i,raw] of sourceFiles.entries()){
        const actors=JSON.parse(raw).characters;
        await source.setInputFiles({name:batchFiles[i],mimeType:"application/json",buffer:raw});
        await card.getByText(`${actors.length} öykü karakteri bulundu.`,{exact:true}).waitFor();
        existing.karakter=actors.at(-1).id;
        await card.locator('input[aria-label="Portre taslağı aç"]').setInputFiles({
          name:"onceden-duzenlenen.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({surum:2,portreler:[existing]}))});
        await card.getByText("Portre taslağı açıldı. İndirmeden önce tekrar incele.",{exact:true}).waitFor();
        const draft=card.getByRole("region",{name:"Eksik portre taslakları",exact:true});
        await draft.getByRole("button",{name:"Eksik portreleri gözden geçir",exact:true}).click();
        const pending=draft.getByRole("list",{name:"Bu paketteki eksik portreler",exact:true});
        assert.equal(await pending.getByRole("listitem").count(),actors.length-1);
        assert.equal(await pending.getByText(actors.at(-1).name,{exact:false}).count(),0);
        await draft.getByRole("button",{name:"Portre eklemekten vazgeç",exact:true}).click();
        assert.equal(await pending.count(),0);
        await card.getByText(new RegExp(`^1/${actors.length} portre`)).waitFor();
        await draft.getByRole("button",{name:"Eksik portreleri gözden geçir",exact:true}).click();
        await draft.getByRole("button",{name:"Yalnız eksik portreleri taslağa ekle",exact:true}).click();
        await card.getByText(`${actors.length-1} yeni taslak eklendi. Henüz model üretilmedi.`,{exact:true}).waitFor();
        await card.getByRole("button",{name:"Geri al",exact:true}).click();
        await card.getByText(new RegExp(`^1/${actors.length} portre`)).waitFor();
        await card.getByRole("button",{name:"Yinele",exact:true}).click();
        await card.getByText(new RegExp(`^${actors.length}/${actors.length} portre`)).waitFor();
        assert.equal(await card.getByLabel("Saç kesimi",{exact:true}).inputValue(),"katli");
        assert.equal(await card.getByLabel("Saç hacmi",{exact:true}).inputValue(),"125");
        await card.getByRole("checkbox",{name:"Düzenlenebilir yatay bakış",exact:true}).check();
        await review.click();
        await card.locator('[data-portrait="story"]').getByText(sha(raw),{exact:true}).waitFor();
        const [planFile]=await Promise.all([page.waitForEvent("download"),download.click()]);
        const plan=await readFile(await planFile.path());
        const [optionsFile]=await Promise.all([page.waitForEvent("download"),
          card.getByRole("button",{name:"Üretim seçeneklerini ayrı indir",exact:true}).click()]);
        const options=await readFile(await optionsFile.path());
        const entries=JSON.parse(plan).portreler;
        assert.deepEqual(entries.map(row=>row.karakter),actors.map(actor=>actor.id));
        assert.deepEqual(entries.at(-1),existing);
        assert.ok(new Set(entries.map(row=>row.sac_rengi)).size>=Math.min(3,entries.length-1));
        assert.deepEqual(JSON.parse(options),{surum:1,oyku_sha256:sha(raw),portre_sha256:sha(plan),
          ayrintili_iris:[],yatay_bakis:[existing.karakter],kas_mimigi:[]});
        await writeFile(join(evidence,`portre-${i+1}-${width}.json`),plan);
        await writeFile(join(evidence,`secenek-${i+1}-${width}.json`),options);
        tested.push({count:entries.length,story:sha(raw),portrait:sha(plan),options:sha(options)});
      }
      assert.equal(tested.reduce((n,value)=>n+value.count,0),30);
      assert.deepEqual(forbidden,[]);
      byWidth.push(tested);
      console.log(`PASS ${width}: ${JSON.stringify(tested)} no skipped actor, preserved bespoke profile and browser-only.`);
    } finally {await page.close();}
  }
  assert.deepEqual(byWidth[0],byWidth[1]);
} finally {await browser.close();}
