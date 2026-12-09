/** Actual Chromium → local proxy → Core → Gateway → separately approved Blender. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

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
    let acknowledgedProduction=null,dropProductionReply=width===390;
    const page=await context.newPage();
    page.setDefaultTimeout(7500);
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin.origin){outside.push(url.hostname);return route.abort();}
      if(!["GET","HEAD"].includes(request.method()))writes.push({path:url.pathname,body:request.postDataJSON()});
      if(dropProductionReply&&url.pathname===api+"/uret"){
        dropProductionReply=false;
        return route.fetch({timeout:60_000}).then(async acknowledged=>{
          assert.equal(acknowledged.status(),200);
          acknowledgedProduction=await acknowledged.json();
          return route.abort("connectionreset");
        });
      }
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
    const studio=page.getByRole("region",{name:"Öykü portre atölyesi",exact:true});
    const preparePlan=studio.getByRole("button",{name:"Portre planını incele",exact:true});
    async function openStudio(){
      await page.getByRole("button",{name:"AURA kısayolları",exact:true}).click();
      const images=page.getByRole("button",{name:"Görüntü stüdyosu",exact:true});
      if(!await images.isVisible())await page.getByRole("button",{name:"Ayarlar ve araçlar",exact:true}).click();
      await images.click();
      await studio.getByRole("button",{name:"Portre atölyesini aç",exact:true}).click();
      await studio.getByLabel("Portre öyküsü dosyası seç",{exact:true}).setInputFiles(file("oyku.json",story));
      await studio.getByRole("status").getByText(/öykü karakteri bulundu/u).waitFor();
      await studio.getByLabel("Portre taslağı aç",{exact:true}).setInputFiles(file("portre.json",portrait));
      await studio.getByRole("status").getByText(/Portre taslağı açıldı/u).waitFor();
      await studio.getByLabel("Öykü karakteri",{exact:true}).selectOption("jale");
      await preparePlan.click();
    }
    await page.goto(origin.href,{waitUntil:"domcontentloaded"});
    await openStudio();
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
    const seenResponse=width===1280?page.waitForResponse(response=>new URL(response.url()).pathname===api+"/uret"):null;
    await execute.click();
    const result=local.getByRole("region",{name:"Doğrulanan yerel üretim makbuzu",exact:true});
    const receiptButton=local.getByRole("button",{name:"Var olan yerel makbuzu doğrula",exact:true});
    const digest=result.getByText("Paket bildirimi izi",{exact:true}).locator("xpath=following-sibling::dd[1]/code");
    if(seenResponse){
      const response=await seenResponse;
      assert.equal(response.status(),200);
      acknowledgedProduction=await response.json();
      await result.waitFor({timeout:60_000});
      assert.equal(await result.evaluate(el=>document.activeElement===el),true);
      assert.equal(await digest.textContent(),acknowledgedProduction.makbuz.manifest_sha256);
    }else{
      await local.getByRole("alert").waitFor({timeout:60_000});
      assert.equal(await result.count(),0,"the simulated network loss keeps the finished receipt out of the original UI");
    }
    assert.ok(acknowledgedProduction?.makbuz);
    const produced=await observe();
    assert.deepEqual(produced.outputs,[...previous.outputs,job].sort());
    assert.equal(produced.blender_starts,previous.blender_starts+1,"real Blender starts exactly once per initial production");
    assert.ok(!produced.pending.includes(token));
    assert.deepEqual(writes.map(item=>item.path),[api+"/incele",api+"/durum",api+"/durum",api+"/durum",api+"/uret"]);
    const selected={...body,onay_kimligi:token};
    assert.deepEqual(writes[4].body,selected);
    const request=(endpoint,data)=>context.request.post(new URL(api+endpoint,origin).href,{data});
    const replay=await request("/uret",selected);
    assert.equal(replay.status(),403);
    const status=await request("/durum",selected);
    assert.deepEqual(await status.json(),{durum:"kullanildi"});
    const assets=await context.request.get(new URL(api+"/"+job+"/karakter-jale.glb",origin).href);
    assert.equal(assets.status(),404);

    const sentAtReload=writes.length;
    await page.reload({waitUntil:"domcontentloaded"});
    await openStudio();
    await local.getByRole("button",{name:"İzinli üretim seçimini aç",exact:true}).click();
    await short.fill(job);
    await prepare.click();
    await previousKey.fill(token);
    await reattach.click();
    await awaiting.getByRole("status").getByText("Bu tek kullanımlık onay tüketildi.",{exact:true}).waitFor();
    assert.equal(await execute.isDisabled(),true);
    assert.equal(await confirm.isDisabled(),true);
    assert.equal(await result.count(),0,"reattaching a consumed approval cannot silently read the package");
    assert.deepEqual(writes.slice(sentAtReload).map(item=>item.path),[api+"/durum"]);
    const recoveredResponse=page.waitForResponse(response=>new URL(response.url()).pathname===api+"/makbuz");
    await receiptButton.click();
    const recovered=await recoveredResponse;
    assert.equal(recovered.status(),200);
    assert.equal(recovered.headers()["cache-control"],"no-store");
    await result.getByText(/mevcut yerel paket tekrar doğrulandı; yeni üretim yapılmadı/u).waitFor();
    assert.equal(await result.evaluate(el=>document.activeElement===el),true);
    assert.equal(await result.getByRole("link").count(),0);
    assert.equal(await result.getByText("karakter-jale.glb",{exact:true}).count(),1);
    assert.equal(await result.getByText("karakter-jale.blend",{exact:true}).count(),1);
    assert.equal(await digest.textContent(),acknowledgedProduction.makbuz.manifest_sha256);
    const recoveredBody=await recovered.json();
    assert.deepEqual(recoveredBody.makbuz,acknowledgedProduction.makbuz);
    assert.ok(!JSON.stringify(recoveredBody).includes("aura-uretim-onay-izi"));
    assert.deepEqual(writes.slice(sentAtReload),[{path:api+"/durum",body:selected},{path:api+"/makbuz",body:selected}]);
    assert.deepEqual((await observe()).packages,produced.packages,"unchanged bytes, size, inode and mtime of every file, including the binding seal");
    const artifactRoot=process.env.AURA_TEST_ARTIFACTS_ROOT;
    if(artifactRoot) {
      // The test runner supplies selected OS files, not a production or fixture asset HTTP endpoint.
      const native=(await readdir(artifactRoot,{withFileTypes:true}))
        .filter(entry=>entry.isDirectory()&&entry.name.startsWith("yalniz-kurgusal-mcp-"));
      assert.equal(native.length,1,"explicit isolated fixture root has one owned workspace");
      const expected=acknowledgedProduction.makbuz.files;
      const names=Object.keys(expected);
      assert.equal(names.length,5);
      const files=await Promise.all(names.map(async name=>{
        assert.match(name,/^(?:manifest\.json|(?:karakter-jale|mekan-[a-z0-9-]+)\.(?:blend|glb))$/u);
        const bytes=await readFile(join(artifactRoot,native[0].name,"explicit-private-workspace",job,name));
        assert.equal(SHA(bytes),expected[name]);
        return {name,buffer:bytes,mimeType:name.endsWith(".json")?"application/json":"application/octet-stream"};
      }));
      const copies=result.getByRole("region",{name:"Yerel paket kopyalarını karşılaştır",exact:true});
      const picker=copies.getByLabel("Makbuzla karşılaştırılacak yerel dosyaları seç",{exact:true});
      const allBefore=writes.length;
      await picker.setInputFiles(files);
      await copies.getByRole("status").getByText("Makbuzdaki bütün dosyalar bayt düzeyinde aynı.",{exact:true}).waitFor();
      assert.equal(await copies.getByText("Makbuzla aynı",{exact:true}).count(),5);
      const altered={...files[0],buffer:Buffer.concat([files[0].buffer,Buffer.from("changed")])};
      await picker.setInputFiles([altered]);
      await copies.getByRole("status").getByText("0 aynı, 1 farklı, 4 seçilmedi. Bütün paket eşleşmiş sayılmaz.",{exact:true}).waitFor();
      assert.equal(await copies.getByText("Makbuzdan farklı",{exact:true}).count(),1);
      assert.equal(await copies.getByText("Seçilmedi",{exact:true}).count(),4);
      assert.equal(writes.length,allBefore,"browser copy checks do not submit any requests");
      await copies.getByRole("button",{name:"Dosya seçimini temizle",exact:true}).press("Enter");
      assert.equal(await copies.getByText("Makbuzdan farklı",{exact:true}).count(),0);
    }

    const alterStory=Buffer.concat([story,Buffer.from("\n")]);
    const alternate=Buffer.from(previous.alternate,"base64");
    for(const different of [
      {...selected,cikti_adi:job+"-other"},
      {...selected,oyku:alterStory.toString("base64"),oyku_izi:SHA(alterStory)},
      {...selected,portre:alternate.toString("base64"),portre_izi:SHA(alternate),karakter:"ipek"},
    ]){
      const rejected=await request("/makbuz",different);
      assert.equal(rejected.status(),404);
      assert.ok(!("makbuz" in await rejected.json()));
    }
    const another=await request("/incele",body);
    assert.equal(another.status(),202);
    const replacementToken=(await another.json()).onay_kimligi;
    assert.notEqual(replacementToken,token);
    const reviewed=await context.request.post(new URL("/api/browser-test/portrait-review-decision",origin).href,
      {data:{approval:replacementToken}});
    assert.equal(reviewed.status(),200);
    const replacement={...body,onay_kimligi:replacementToken};
    assert.equal((await request("/makbuz",replacement)).status(),404);
    assert.equal((await request("/uret",replacement)).status(),403,"a second same-input approval cannot overwrite the published package");
    assert.deepEqual(await (await request("/durum",replacement)).json(),{durum:"kullanildi"});
    assert.equal((await request("/makbuz",replacement)).status(),404,"even a second consumed approval must not unlock an earlier receipt");

    const fixtureDamage=damage=>context.request.post(new URL("/api/browser-test/portrait-package-damage",origin).href,
      {data:{job,damage}});
    assert.equal((await fixtureDamage(true)).status(),200);
    const damaged=await observe();
    assert.notDeepEqual(damaged.packages,produced.packages);
    await local.getByRole("button",{name:"Bu ekrandaki üretim seçimini bırak",exact:true}).click();
    await prepare.click();await previousKey.fill(token);await reattach.click();
    await awaiting.getByRole("status").getByText("Bu tek kullanımlık onay tüketildi.",{exact:true}).waitFor();
    const rejectedAttempt=writes.length;
    await receiptButton.click();
    // Assert the user's actual visible outcome first. In simultaneous
    // isolated Chromium verifiers the response event waiter may miss a
    // delivered refusal even though the app renders it.
    await local.getByRole("alert").getByText(/doğrulanmış bir yerel makbuz yok/u).waitFor();
    assert.deepEqual(writes.slice(rejectedAttempt),[{path:api+"/makbuz",body:selected}]);
    const rejection=await request("/makbuz",selected);
    assert.ok([404,409].includes(rejection.status()));
    assert.ok(!("makbuz" in await rejection.json()));
    assert.equal(await result.count(),0);
    assert.equal(await execute.isDisabled(),true);
    assert.deepEqual((await observe()).packages,damaged.packages,"rejected readback does not repair or rewrite the damaged package");
    assert.equal((await fixtureDamage(false)).status(),200);
    const final=await observe();
    assert.deepEqual(final.packages,produced.packages);
    assert.equal(final.blender_starts,produced.blender_starts);
    assert.deepEqual(final.outputs,produced.outputs);
    assert.deepEqual([errors,outside],[[],[]]);
    await context.close();
    console.log(`PASS ${width}: one real Blender start, ${width===390?"lost reply":"received reply"} → UI reload → exact receipt; wrong scope/duplicate/tamper fenced, bytes/inode/mtime unchanged.`);
  }
} finally { await browser.close(); }

function textIfFailure(value){return value.length<1000?value:"Scoped fixture response was too large.";}
