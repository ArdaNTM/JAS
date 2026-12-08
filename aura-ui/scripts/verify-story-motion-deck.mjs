/** Test the packaged AURA deck against genuine Blender-rendered PNGs. */
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
const deckRoot = process.env.AURA_RENDERED_DECK;
const manifest = process.env.AURA_STORY_MANIFEST;
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1" || !deckRoot || !manifest) {
  throw Error("Provide the clean loopback preview, genuine rendered deck and source manifest.");
}
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE ||
  await runtime?.executablePath(),args:runtime?.args.filter(arg=>!["--disable-web-security","--disable-site-isolation-trials",
    "--allow-running-insecure-content","--single-process"].includes(arg)),headless:true});
const indexFile=join(deckRoot,"hareket-kareleri.json"), index=JSON.parse(await readFile(indexFile,"utf8"));
const paths=index.kareler.map(row=>join(deckRoot,row.dosya));
const evidence=process.env.AURA_EVIDENCE_DIR;
if(evidence) await mkdir(evidence,{recursive:true});
try {
  for(const width of [1280,390]) {
    const page=await browser.newPage({viewport:{width,height:900}});
    const errors=[], external=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin.origin) { external.push(url.href); return route.abort(); }
      if(url.pathname==="/api/health") return route.fulfill({json:{status:"ok"}});
      if(url.pathname.startsWith("/api/")) return route.fulfill({status:503,json:{detail:"local UI-only verification"}});
      return route.continue();
    });
    await page.goto(origin.href);
    const studio=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
    if(!await studio.isVisible()) await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
    await studio.click();
    const card=page.getByRole("region",{name:"Hareketin 3B kareleri",exact:true});
    await card.getByRole("button",{name:"Kare incelemesini aç"}).focus();
    await page.keyboard.press("Enter");
    const story=card.locator('input[aria-label="Öykü paketi bildirimi seç"]'),
      report=card.locator('input[aria-label="Hareket kareleri bildirimi seç"]'),
      png=card.locator('input[aria-label="PNG karelerini seç"]');
    await story.setInputFiles(manifest);
    const mutated={...index,oyku_paketi_sha256:"0".repeat(64)};
    await report.setInputFiles({name:"yanlis.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(mutated))});
    await card.getByText(/öykü paketiyle eşleşmiyor/).waitFor();
    assert.equal(await png.count(),0);
    await report.setInputFiles(indexFile);
    await card.getByText("İnceleme kaydı öyküyle eşleşti. PNG karelerini seç.").waitFor();
    const last=paths.at(-1), tampered=await readFile(last); tampered[99]^=0x40;
    const files=await Promise.all(paths.slice(0,-1).map(async(path,i)=>({
      buffer:await readFile(path),name:index.kareler[i].dosya,mimeType:"image/png",
    })));
    files.push({buffer:tampered,name:index.kareler.at(-1).dosya,mimeType:"image/png"});
    await png.setInputFiles(files);
    await card.getByText(/dosya izi inceleme kaydıyla eşleşmedi/).waitFor();
    assert.equal(await card.locator("img").count(),0);
    await png.setInputFiles(paths.slice().reverse());
    await card.getByText(index.kareler.length+" kare dosya iziyle doğrulandı.").waitFor();
    await card.getByRole("slider",{name:"Ana kare"}).fill("2");
    await card.getByRole("button",{name:"İlk kareyle karşılaştır"}).click();
    const starting=card.getByRole("img",{name:index.ad+" · İlk poz"}),
      staged=card.getByRole("img",{name:index.ad+" · "+index.kareler[2].kare+". ana kare"});
    await page.waitForFunction(()=>[...document.querySelectorAll('section[aria-label="Hareketin 3B kareleri"] img')].length===2 &&
      [...document.querySelectorAll('section[aria-label="Hareketin 3B kareleri"] img')].every(i=>i.complete&&i.naturalWidth===400&&i.naturalHeight===460));
    const a=await starting.getAttribute("src"), b=await staged.getAttribute("src");
    assert.ok(a?.startsWith("blob:")&&b?.startsWith("blob:")&&a!==b);
    const candidate=await staged.boundingBox(), reference=await starting.boundingBox();
    assert.ok(candidate&&reference&&Math.abs(candidate.width-reference.width)<=1);
    if(evidence) await staged.screenshot({path:join(evidence,"dogrulanmis-hareket-karesi-"+width+".png")});
    await card.getByRole("button",{name:"Kare incelemesini kapat"}).click();
    await card.getByRole("button",{name:"Kare incelemesini aç"}).click();
    assert.equal(await card.locator("img").count(),0);
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    console.log("PASS",width,"exact local manifest and PNG matching, wrong SHA/tamper rejection, real pose comparison, close/reset, zero external requests");
    await page.close();
  }
} finally { await browser.close(); }
