/** Actual Chromium → local proxy → Core → Gateway → separately approved Blender. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const origin=new URL(process.env.AURA_PREVIEW_URL);
assert.equal(origin.protocol,"http:");
assert.equal(origin.hostname,"127.0.0.1");
const SHA=bytes=>createHash("sha256").update(bytes).digest("hex");
const { chromium }=await import(pathToFileURL(process.env.AURA_BROWSER_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.AURA_BROWSER_EXECUTABLE,headless:true,
  args:["--no-sandbox","--disable-background-networking","--mute-audio"]});
const api="/api/creative/local-portrait";
const file=(name,buffer)=>({name,buffer,mimeType:"application/json"});
try {
  for(const [index,width] of [390,1280].entries()){
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:"block",
      hasTouch:width===390,forcedColors:width===390?"active":"none"});
    const errors=[],outside=[],writes=[];
    const page=await context.newPage();
    page.setDefaultTimeout(7500);
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin.origin){outside.push(url.hostname);return route.abort();}
      if(!["GET","HEAD"].includes(request.method()))writes.push({path:url.pathname,body:request.postDataJSON()});
      return route.continue();
    });

    const observe=async()=>{
      const reply=await context.request.get(new URL("/api/browser-test/portrait-proof",origin).href);
      assert.equal(reply.status(),200);
      return reply.json();
    };
    const previous=await observe();
    assert.equal(previous.outputs.length,index);
    const story=Buffer.from(previous.story,"base64"),portrait=Buffer.from(previous.portrait,"base64");
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    await page.getByRole("button",{name:"AURA kısayolları",exact:true}).click();
    const images=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
    if(!await images.isVisible())await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
    await images.click();
    const studio=page.getByRole("region",{name:"Öykü portre atölyesi",exact:true});
    await studio.getByRole("button",{name:"Portre atölyesini aç",exact:true}).click();
    await studio.getByLabel("Portre öyküsü dosyası seç",{exact:true}).setInputFiles(file("oyku.json",story));
    await studio.getByRole("status").getByText(/öykü karakteri bulundu/u).waitFor();
    await studio.getByLabel("Portre taslağı aç",{exact:true}).setInputFiles(file("portre.json",portrait));
    await studio.getByRole("status").getByText(/Portre taslağı açıldı/u).waitFor();
    await studio.getByLabel("Öykü karakteri",{exact:true}).selectOption("jale");
    const preparePlan=studio.getByRole("button",{name:"Portre planını incele",exact:true});
    await preparePlan.click();
    const local=studio.getByRole("region",{name:"İzinli yerel portre üretimi"});
    await local.getByRole("button",{name:"İzinli üretim seçimini aç",exact:true}).click();
    const prepare=local.getByRole("button",{name:"Yalnız seçili portreyi üretim için incele",exact:true});
    const short=local.getByLabel(/Yerel çıktı klasörünün kısa adı/u);
    const review=local.getByRole("button",{name:"Ayrı yetkili inceleme iste",exact:true});
    const job="jale-portre-"+width;
    await short.fill("../baska-dizin");
    assert.equal(await prepare.isDisabled(),true);
    await short.fill("con");
    assert.equal(await prepare.isDisabled(),true);
    assert.deepEqual(writes,[]);
    await short.fill(job);
    await prepare.click();
    try { await local.getByRole("region",{name:"İzin bekleyen üretim seçimi",exact:true}).waitFor(); }
    catch (error) { throw Error("Local selection did not open: " + await local.innerText(),{cause:error}); }
    assert.deepEqual(writes,[]);
    assert.deepEqual((await observe()).outputs,previous.outputs);

    await review.click();
    const awaiting=local.getByRole("region",{name:"Yerel üretim onay durumu",exact:true});
    await awaiting.waitFor();
    const token=await awaiting.getByText("İnceleme kimliği",{exact:true}).locator("xpath=following-sibling::dd[1]/code").textContent();
    assert.match(token,/^[a-zA-Z0-9-]+$/u);
    assert.equal(writes.length,1);
    assert.equal(writes[0].path,api+"/incele");
    const body=writes[0].body;
    assert.deepEqual(Object.keys(body).sort(),["cikti_adi","karakter","oyku","oyku_izi","portre","portre_izi"]);
    assert.equal(body.karakter,"jale");
    assert.equal(body.cikti_adi,job);
    assert.deepEqual(Buffer.from(body.oyku,"base64"),story);
    const single=Buffer.from(body.portre,"base64");
    assert.equal(JSON.parse(single).portreler[0].karakter,"jale");
    assert.equal(JSON.parse(single).portreler.length,1);
    assert.equal(body.oyku_izi,SHA(story));
    assert.equal(body.portre_izi,SHA(single));
    const pending=await observe();
    assert.ok(pending.pending.includes(token));
    assert.deepEqual(pending.outputs,previous.outputs);

    const execute=local.getByRole("button",{name:"Onaylı yerel üretimi dene",exact:true});
    const check=local.getByRole("button",{name:"Bu incelemenin durumunu kontrol et",exact:true});
    const confirm=local.getByRole("checkbox",{name:"Onaylı bu seçimi yerelde üret",exact:true});
    assert.equal(await execute.isDisabled(),true);
    assert.equal(await confirm.isDisabled(),true);
    await check.click();
    await awaiting.getByRole("status").getByText("Yetkili inceleme bekleniyor.",{exact:true}).waitFor();
    assert.equal(await confirm.isDisabled(),true);
    const notApproved=await context.request.post(new URL(api+"/uret",origin).href,{data:{...body,onay_kimligi:token}});
    assert.equal(notApproved.status(),403);
    const wrong=await context.request.post(new URL(api+"/durum",origin).href,{data:{...body,cikti_adi:"farkli-cikti",onay_kimligi:token}});
    assert.equal(wrong.status(),404);
    assert.deepEqual((await observe()).outputs,previous.outputs);

    const self=await context.request.post(new URL("/api/approvals/"+token+"/decision",origin).href,
      {data:{decision:"approved",expected_version:1}});
    assert.equal(self.status(),403,"requester cannot approve the action");
    const decided=await context.request.post(new URL("/api/browser-test/portrait-review-decision",origin).href,{data:{approval:token}});
    assert.equal(decided.status(),200,textIfFailure(await decided.text()));
    assert.equal(await execute.isDisabled(),true);
    // The local approval stays on the server when this editor closes.
    // Reopen with matching files and name, not a second /incele request.
    await local.getByRole("button",{name:"Yerel üretim seçimini kapat",exact:true}).click();
    await local.getByRole("button",{name:"İzinli üretim seçimini aç",exact:true}).click();
    await short.fill(job);
    await prepare.click();
    const previousKey=local.getByLabel(/Önceki yerel inceleme kimliği/u);
    const reattach=local.getByRole("button",{name:"Önceki incelemeyi bu kesin seçime bağla",exact:true});
    await previousKey.fill("tam-olmayan-kimlik");
    await reattach.click();
    await local.getByRole("alert").getByText(/inceleme bulunamadı/u).waitFor();
    assert.equal(await execute.count(),0);
    await previousKey.fill(token);
    await reattach.click();
    await awaiting.getByRole("status").getByText("Ayrı yetkili onayı doğrulandı.",{exact:true}).waitFor();
    assert.equal(await execute.isDisabled(),true);
    await confirm.check();
    await execute.click();
    const result=local.getByRole("region",{name:"Doğrulanan yerel üretim makbuzu",exact:true});
    await result.waitFor({timeout:60_000});
    const focused=await result.evaluate(el=>document.activeElement===el);
    assert.equal(focused,true);
    assert.equal(await result.getByRole("link").count(),0);
    assert.equal(await result.getByText("karakter-jale.glb",{exact:true}).count(),1);
    assert.equal(await result.getByText("karakter-jale.blend",{exact:true}).count(),1);
    const produced=await observe();
    assert.deepEqual(produced.outputs,[...previous.outputs,job].sort());
    assert.ok(!produced.pending.includes(token));
    assert.deepEqual(writes.map(item=>item.path),[api+"/incele",api+"/durum",api+"/durum",api+"/durum",api+"/uret"]);
    assert.deepEqual(writes[4].body,{...body,onay_kimligi:token});
    const replay=await context.request.post(new URL(api+"/uret",origin).href,{data:{...body,onay_kimligi:token}});
    assert.equal(replay.status(),403);
    const status=await context.request.post(new URL(api+"/durum",origin).href,{data:{...body,onay_kimligi:token}});
    assert.deepEqual(await status.json(),{durum:"kullanildi"});
    const assets=await context.request.get(new URL(api+"/"+job+"/karakter-jale.glb",origin).href);
    assert.equal(assets.status(),404);
    assert.deepEqual([errors,outside],[[],[]]);
    await context.close();
    console.log(`PASS ${width}: exact local files, separate one-use review and real Blender, no assets served.`);
  }
} finally { await browser.close(); }

function textIfFailure(value){return value.length<1000?value:"Scoped fixture response was too large.";}
