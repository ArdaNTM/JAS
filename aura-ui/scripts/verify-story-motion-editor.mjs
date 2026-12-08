/** Loopback production-preview acceptance; optional evidence directory stores authored JSON and screenshots. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a loopback production preview.");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({ executablePath: process.env.AURA_BROWSER_EXECUTABLE ||
  await runtime?.executablePath(), args: runtime?.args.filter(arg => !["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"].includes(arg)), headless: true });
const fixtures = fileURLToPath(new URL("../../core/tests/fixtures/", import.meta.url));
const story = join(fixtures,"son-seferin-isigi.json"), gesture=join(fixtures,"ipek-selamlama-hareketi.json");
const evidence = process.env.AURA_EVIDENCE_DIR;
const digest = value=>createHash("sha256").update(value).digest("hex");
if (evidence) await mkdir(evidence,{recursive:true});
try {
  for (const width of [1280,390]) {
    const page=await browser.newPage({viewport:{width,height:900},acceptDownloads:true});
    const errors=[], childRequests=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const req=route.request(), url=new URL(req.url());
      if (req.frame().parentFrame() && ["http:","https:"].includes(url.protocol)) childRequests.push(req.url());
      if (url.origin!==origin.origin) return route.abort();
      if (url.pathname==="/api/health") return route.fulfill({json:{status:"ok"}});
      if (url.pathname.startsWith("/api/")) return route.fulfill({status:503,json:{detail:"local UI-only verification"}});
      return route.continue();
    });
    await page.goto(origin.href);
    const buttonOpen=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
    if(!await buttonOpen.isVisible()) await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
    await buttonOpen.click();
    const launch=page.getByRole("button",{name:"Hareket masasını aç",exact:true});
    await launch.focus(); await page.keyboard.press("Enter");
    const selector='iframe[title="Karakter hareketi çalışma alanı"]';
    const element=page.locator(selector), frame=page.frameLocator(selector);
    await frame.getByRole("heading",{name:"Karakter hareket masası"}).waitFor();
    assert.equal(await element.getAttribute("sandbox"),"allow-scripts allow-downloads");
    assert.equal(await page.evaluate(selector=>document.querySelector(selector).contentDocument===null,selector),true);
    const scope = page.frames().find(item=>item.url()==="about:srcdoc");
    assert.equal(await scope.evaluate(()=>{ try { void parent.document; return false; } catch { return self.origin==="null"; }}),true);
    assert.equal(await scope.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),true);
    await frame.locator("#story").setInputFiles(story);
    await frame.getByText("10 karakter bulundu.").waitFor();
    await frame.getByRole("button",{name:"Planı incele"}).click();
    await frame.getByText("Bir ara kareye en az bir hareketli eklem açısı ekle.").waitFor();
    await frame.locator("#motion").setInputFiles({
      name:"gecersiz.json",mimeType:"application/json",buffer:Buffer.from('{"klip":0,"\\u006blip":1}'),
    });
    await frame.getByText("Aynı JSON alanı birden fazla kez yazılmış.").waitFor();
    await frame.locator("#motion").setInputFiles({name:"utf8-bozuk.json",mimeType:"application/json",buffer:Buffer.from([0xc3,0x28])});
    await frame.getByText("Dosya geçerli UTF-8 değil.").waitFor();
    await frame.locator("#motion").setInputFiles(gesture);
    await frame.getByText("Hareket taslağı açıldı. İndirmeden önce tekrar incele.").waitFor();
    await frame.locator("#joint").selectOption("ustKol.L");
    const z=frame.getByRole("spinbutton",{name:"18. kare Z açısı"});
    await z.fill("500"); await z.press("Tab");
    assert.equal(await z.inputValue(),"118");
    await z.fill("109"); await z.press("Tab");
    assert.equal(await z.inputValue(),"109");
    if(width===390) {
      await z.fill("-149"); await z.press("Tab");
      assert.equal(await z.inputValue(),"-149");
      const fitting=await z.evaluate(el=>{
        const styles=getComputedStyle(el), measure=document.createElement("canvas").getContext("2d");
        measure.font=styles.font;
        const padding=parseFloat(styles.paddingLeft)+parseFloat(styles.paddingRight);
        return styles.appearance==="textfield" && el.clientWidth-padding>=measure.measureText(el.value).width+2;
      });
      assert.equal(fitting,true);
      if(evidence) await z.screenshot({path:join(evidence,"dort-karakterli-aci.png")});
      await z.press("ArrowUp"); await z.press("Tab");
      assert.equal(await z.inputValue(),"-148");
      await z.fill("109"); await z.press("Tab");
    }
    const last=frame.getByRole("spinbutton",{name:"5. ana karenin sıra numarası"});
    await last.fill("49"); await last.press("Tab");
    assert.equal(await last.inputValue(),"49");
    let range=frame.getByRole("slider",{name:"Önizleme karesi"});
    await range.fill("14");
    await frame.locator("#pose").getByText(/Z 102°/).waitFor();
    await frame.getByRole("button",{name:"Araya kare ekle"}).click();
    assert.equal(await frame.locator("#keys tr").count(),6);
    await frame.getByRole("button",{name:"Geri al"}).click();
    assert.equal(await frame.locator("#keys tr").count(),5);
    await frame.getByRole("button",{name:"Yinele"}).click();
    assert.equal(await frame.locator("#keys tr").count(),6);
    await frame.getByRole("button",{name:"Geri al"}).click();
    await frame.getByRole("button",{name:"Oynat",exact:true}).click();
    await frame.locator("#pose").getByText(/^Kare 49 · 2 sn/).waitFor();
    const inspect=frame.getByRole("button",{name:"Planı incele"});
    const save=frame.getByRole("button",{name:"İncelenen planı indir"});
    await inspect.click();
    await frame.locator("#hashes").waitFor();
    assert.equal(await frame.locator("#story-hash").textContent(),digest(await readFile(story)));
    const exact=await frame.locator("#motion-hash").textContent();
    const downloadPromise=page.waitForEvent("download");
    await save.click();
    const download=await downloadPromise;
    assert.equal(download.suggestedFilename(),"hareket-ipek.json");
    const bytes=await readFile(await download.path()), authored=JSON.parse(bytes);
    assert.equal(exact,digest(bytes));
    assert.deepEqual(authored.kareler.map(row=>row.kare),[1,10,18,27,49]);
    assert.deepEqual(authored.kareler[2].kemikler["ustKol.L"],[8,-8,109]);
    if(evidence) {
      await download.saveAs(resolve(evidence,"hareket-tarayicidan-"+width+".json"));
      await frame.locator("#chart").scrollIntoViewIfNeeded();
      await frame.locator("#chart").screenshot({path:join(evidence,"hareket-egrileri-"+width+".png")});
      await page.screenshot({path:join(evidence,"hareket-masasi-"+width+".png")});
    }
    await z.fill("108"); await z.press("Tab");
    assert.equal(await save.isDisabled(),true);
    assert.equal(await frame.locator("#hashes").isHidden(),true);
    const close=page.getByRole("button",{name:"Hareket masasını kapat",exact:true});
    await close.focus(); await page.keyboard.press("Enter");
    await element.waitFor({state:"detached"});
    await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==="Hareket masasını aç");
    await launch.click();
    await frame.getByRole("heading",{name:"Karakter hareket masası"}).waitFor();
    assert.equal(await frame.locator("#studio").isHidden(),true);
    assert.deepEqual(errors,[]);
    assert.deepEqual(childRequests,[]);
    console.log("PASS",width,"sandbox, UTF-8/duplicate-safe import, key editing/scrub/playback, exact-byte download, reset and no child requests");
    await page.close();
  }
} finally { await browser.close(); }
