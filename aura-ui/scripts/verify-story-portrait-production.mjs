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
const optionRows=[
  ["iris","Ayrıntılı iris","local_iris_detail","aura_iris_detail"],
  ["bakis","Yatay bakış","local_eye_gaze","aura_eye_gaze"],
  ["kas","Kaş mimikleri","local_brow_expression","aura_brow_expression"],
  ["goz-acikligi","Göz açıklığı","local_lid_expression","aura_lid_expression"],
  ["yuz","Yüz işçiliği","local_face_craft","aura_face_craft"],
];
const chosenOptions=["iris","kas"];
const label=option=>optionRows.find(row=>row[0]===option)[1];
const noOptions=({secenekler:_discarded,...fields})=>fields;
const showDetails=(panel,key)=>panel.getByText(key,{exact:true}).locator("xpath=following-sibling::dd[1]");
const exactOptions=(object,key,options)=>{
  if(options===undefined)assert.equal(Object.hasOwn(object,key),false,"legacy transport omits the option field");
  else assert.deepEqual(object[key],options,"explicit choices are canonical and bound");
};
function largeSource(bytes){
  const story=JSON.parse(bytes);
  const target=story.characters.find(row=>row.id==="jale");
  const alternate=story.characters.find(row=>row.id==="ipek");
  const room=story.locations.find(row=>row.id===target.location);
  story.locations=[...Array.from({length:8},(_,i)=>({...room,id:`durak-${i}`,label:`Durak ${i}`})),room];
  story.characters=[{...alternate,location:"durak-0"},...Array.from({length:31},(_,i)=>({
    ...target,id:`yolcu-${i}`,name:`Yolcu ${i}`,goal:`${i}. duraktaki saati kontrol et`,location:`durak-${i%8}`,
  })),target];
  return Buffer.from(JSON.stringify(story));
}
function realGlb(bytes){
  assert.equal(bytes.subarray(0,4).toString(),"glTF");
  assert.equal(bytes.readUInt32LE(4),2);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  const size=bytes.readUInt32LE(12);
  assert.ok(size>0&&size+20<bytes.length);
  assert.equal(bytes.subarray(16,20).toString(),"JSON");
  return JSON.parse(bytes.subarray(20,20+size).toString("utf8"));
}
try {
  const stockCopyReset=process.argv.includes("--stock-copy-reset");
  for(const [index,width] of (stockCopyReset?[390]:[390,1280]).entries()){
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:"block",
      hasTouch:width===390,forcedColors:width===390?"active":"none"});
    const errors=[],outside=[],writes=[];
    const options=width===390?undefined:chosenOptions;
    const configured=options??optionRows.map(row=>row[0]);
    let acknowledgedProduction=null,browserReceipt=null,echoedSelection=null;
    const stockProbe=process.argv.includes("--stock-focus-probe");
    const stockExpiry=process.argv.includes("--stock-expired-review");
    const exerciseExpiry=width===390&&(stockExpiry||process.argv.includes("--exercise-expired-review"));

    const stockReceiptFocus=process.argv.includes("--stock-receipt-focus");
    const stockMissingReopen=process.argv.includes("--stock-missing-reopen");
    const deliveredProduction=Promise.withResolvers(), resumeProduction=Promise.withResolvers();
    const deliveredReadback=Promise.withResolvers(), resumeReadback=Promise.withResolvers();
    let holdVerifiedReadback=false;

    const deliveredReview=Promise.withResolvers(), resumeReview=Promise.withResolvers();
    const page=await context.newPage();
    page.setDefaultTimeout(7500);
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin.origin){outside.push(url.hostname);return route.abort();}
      if(!["GET","HEAD"].includes(request.method()))writes.push({path:url.pathname,body:request.postDataJSON()});
      // Collect these bodies from actual Core before delivering them to
      // Chromium. Focusing the new panel can evict a CDP response body.
      if(url.pathname===api+"/incele"){
        return route.fetch({timeout:15_000}).then(async response=>{
          assert.equal(response.status(),202);
          echoedSelection=(await response.json()).inceleme;
          if(width===1280&&!stockProbe){deliveredReview.resolve();await resumeReview.promise;}
          return route.fulfill({response});
        });
      }
      if(url.pathname===api+"/uret"){
        return route.fetch({timeout:60_000}).then(async acknowledged=>{
          assert.equal(acknowledged.status(),200);
          acknowledgedProduction=await acknowledged.json();
          if(width===390)return route.abort("connectionreset");
          deliveredProduction.resolve();
          await resumeProduction.promise;
          return route.fulfill({response:acknowledged});
        });
      }
      if(url.pathname===api+"/makbuz"){
        // Capture the actual local upstream response before delivery. CDP can
        // discard the body after the receipt focuses/re-renders the UI.
        return route.fetch({timeout:60_000}).then(async response=>{
          if(response.ok()){
            browserReceipt=await response.json();
            if(holdVerifiedReadback){
              deliveredReadback.resolve();
              await resumeReadback.promise;
            }
          }
          return route.fulfill({response});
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
    const rawStory=Buffer.from(previous.story,"base64");
    const story=width===1280?largeSource(rawStory):rawStory;
    const portrait=Buffer.from(previous.portrait,"base64");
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
      if(width===1280){
        const characters=studio.getByLabel("Öykü karakteri",{exact:true});
        assert.equal(await characters.locator("option").count(),33);
        assert.equal(await characters.locator("option").last().getAttribute("value"),"jale");
        assert.equal(await studio.getByRole("button",{name:"Eksik portreleri gözden geçir",exact:true}).count(),0);
      }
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
    const explicit=local.getByRole("radio",{name:"Ayrıntıları tek tek seç",exact:true});
    const legacy=local.getByRole("radio",{name:"Önceki sabit tarifi kullan",exact:true});
    const feature=key=>local.getByRole("checkbox",{name:label(key),exact:true});
    const change=local.getByRole("button",{name:"Üretim ayrıntılarını değiştir",exact:true});
    async function selectOptions(wanted){
      if(wanted===undefined){
        await legacy.check();
        assert.equal(await feature("iris").count(),0);
        return;
      }
      await explicit.check();
      // Reverse click order to prove that transport preserves the canonical order
      // rather than the order in which the user chose native features.
      for(const [key] of [...optionRows].reverse())await feature(key).setChecked(wanted.includes(key));
      for(const [key] of optionRows)assert.equal(await feature(key).isChecked(),wanted.includes(key));
    }
    await selectOptions(options);
    const request=(endpoint,data)=>context.request.post(new URL(api+endpoint,origin).href,{data});
    const review=local.getByRole("button",{name:"Ayrı yetkili inceleme iste",exact:true});
    const job="jale-portre-"+width;
    await short.fill("../baska-dizin");
    assert.equal(await prepare.isDisabled(),true);
    await short.fill("con");
    assert.equal(await prepare.isDisabled(),true);
    assert.deepEqual(writes,[]);
    await short.fill(job);
    await prepare.press("Enter");
    const staged=local.getByRole("region",{name:"İzin bekleyen üretim seçimi",exact:true});
    try { await staged.waitFor(); }
    catch (error) { throw Error("Local selection did not open: " + await local.innerText(),{cause:error}); }
    assert.deepEqual(writes,[]);
    assert.deepEqual((await observe()).outputs,previous.outputs);

    if(stockProbe){
      const lost=await staged.evaluate(el=>document.activeElement===document.body);
      assert.equal(lost,true,"stock Chromium drops the focused stage trigger to BODY");
    }else{
      await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")==="İzin bekleyen üretim seçimi");
      await page.keyboard.press("Tab");
      assert.equal(await change.evaluate(el=>document.activeElement===el),true);
      assert.equal(writes.length,0,"transfer and tab do not trigger review");
    }
    await review.press("Enter");
    const laterFocus=local.getByRole("button",{name:"Yerel üretim seçimini kapat",exact:true});
    if(width===1280&&!stockProbe){
      await deliveredReview.promise;
      await laterFocus.focus();
      resumeReview.resolve();
    }
    const awaiting=local.getByRole("region",{name:"Yerel üretim onay durumu",exact:true});
    await awaiting.waitFor();
    if(stockProbe){
      assert.equal(await awaiting.evaluate(el=>document.activeElement===document.body),true);
      assert.deepEqual(writes.map(item=>item.path),[api+"/incele"]);
      await context.close();
      console.log("STOCK: Enter stages a portrait and requests a review, but both focus handoffs fall to BODY.");
      break;
    }
    if(width===390)await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")==="Yerel üretim onay durumu");
    else assert.equal(await laterFocus.evaluate(el=>document.activeElement===el),true,"late review must not steal deliberate focus");
    assert.ok(echoedSelection,"exact reviewed selection was captured at the real response");
    exactOptions(echoedSelection,"secenekler",options);
    const reviewKey=awaiting.getByText("İnceleme kimliği",{exact:true}).locator("xpath=following-sibling::dd[1]/code");
    let token=await reviewKey.textContent();
    if(exerciseExpiry){
      const initialRequest=writes[0].body;
      const expiredToken=token;
      const statusButton=local.getByRole("button",{name:"Bu incelemenin durumunu kontrol et",exact:true});
      const resetExpired=local.getByRole("button",{name:"Süresi dolan incelemeyi bırak, seçimi koru",exact:true});
      const produceButton=local.getByRole("button",{name:"Onaylı yerel üretimi dene",exact:true});
      assert.equal(await resetExpired.count(),0,"pending is not eligible for local expiry reset");
      await statusButton.click();
      await awaiting.getByRole("status").getByText("Bu inceleme onayının süresi doldu.",{exact:true}).waitFor();
      assert.equal(await produceButton.isDisabled(),true);
      assert.deepEqual(writes,[{path:api+"/incele",body:initialRequest},
        {path:api+"/durum",body:{...initialRequest,onay_kimligi:expiredToken}}]);
      assert.equal((await observe()).blender_starts,previous.blender_starts);
      if(stockExpiry){
        assert.equal(await resetExpired.count(),0);
        assert.equal(await review.count(),0);
        assert.equal(await local.getByRole("button",{name:"Bu ekrandaki üretim seçimini bırak",exact:true}).isEnabled(),true);
        console.log("STOCK 390: real expired approval leaves no way to request a fresh review while keeping the exact staged selection.");
        await context.close();
        break;
      }
      await resetExpired.press("Enter");
      assert.equal(await awaiting.count(),0);
      assert.equal(await produceButton.count(),0);
      await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==="Ayrı yetkili inceleme iste");
      assert.equal(writes.length,2,"discarding an expired review is local and does not request another review");
      assert.equal(await staged.isVisible(),true);
      assert.equal(await short.inputValue(),job);
      assert.equal(await resetExpired.count(),0);
      assert.deepEqual(await (await request("/durum",{...initialRequest,onay_kimligi:expiredToken})).json(),{durum:"suresi_doldu"});
      writes.splice(0,2);
      await review.press("Enter");
      await awaiting.waitFor();
      token=await reviewKey.textContent();
      assert.notEqual(token,expiredToken,"fresh review never reuses prior approval identity");
      assert.deepEqual(writes,[{path:api+"/incele",body:initialRequest}],"fresh explicit review uses the same exact selection bytes");
      assert.equal(await produceButton.isDisabled(),true);
      assert.equal(await resetExpired.count(),0);
      console.log("PASS 390 expiry: clearing is local; same exact selection required a separate new review and fresh owner decision.");
    }
    assert.match(token,/^[a-zA-Z0-9-]+$/u);
    assert.equal(writes.length,1);
    assert.equal(writes[0].path,api+"/incele");
    const body=writes[0].body;
    assert.deepEqual(Object.keys(body).sort(),
      ["cikti_adi","karakter","oyku","oyku_izi","portre","portre_izi",...(options===undefined?[]:["secenekler"])]);
    exactOptions(body,"secenekler",options);
    assert.deepEqual(echoedSelection,{karakter:body.karakter,cikti_adi:body.cikti_adi,
      oyku_izi:body.oyku_izi,portre_izi:body.portre_izi,...(options===undefined?{}:{secenekler:options})});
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
    const previousKey=local.getByLabel(/Önceki yerel inceleme kimliği/u);
    const reattach=local.getByRole("button",{name:"Önceki incelemeyi bu kesin seçime bağla",exact:true});
    const selected={...body,onay_kimligi:token};
    const changedOptions=options===undefined?[]:["iris","kas","yuz"];
    for(const invalid of [null,["yuz","iris"],["iris","iris"],["bilinmeyen"]]){
      assert.equal((await request("/incele",{...body,secenekler:invalid})).status(),422);
    }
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
    // The same server token is not authorized for omitted/extra/empty/full choices.
    const distinct=[{...selected,secenekler:changedOptions}, { ...selected,
      secenekler:optionRows.map(row=>row[0]) }];
    if(options!==undefined)distinct.push(noOptions(selected),{...selected,secenekler:[]});
    for(const changed of distinct){
      assert.equal((await request("/durum",changed)).status(),404);
      assert.equal((await request("/uret",changed)).status(),403);
      assert.equal((await request("/makbuz",changed)).status(),404);
    }
    assert.deepEqual(await (await request("/durum",selected)).json(),{durum:"onayli"});
    const unchangedSelection=await observe();
    assert.deepEqual(unchangedSelection.outputs,previous.outputs);
    assert.equal(unchangedSelection.blender_starts,previous.blender_starts);
    const expectedBeforeResume=[api+"/incele",api+"/durum"];
    if(options!==undefined){
      await check.click();
      await awaiting.getByRole("status").getByText("Ayrı yetkili onayı doğrulandı.",{exact:true}).waitFor();
      expectedBeforeResume.push(api+"/durum");
      await confirm.check();
      assert.equal(await execute.isEnabled(),true);
      assert.equal(await feature("yuz").isDisabled(),true);
      const beforeEdit=writes.length;
      await change.click();
      assert.equal(await awaiting.count(),0);
      assert.equal(await confirm.count(),0,"intent disappears when the exact checklist is invalidated");
      assert.equal(await execute.count(),0);
      assert.equal(await feature("yuz").isEnabled(),true);
      await feature("yuz").check();
      assert.equal(writes.length,beforeEdit,"local edit never requests a new approval or starts a job");
      await prepare.click();
      await previousKey.fill(token);
      await reattach.click();
      await local.getByRole("alert").getByText(/inceleme bulunamadı/u).waitFor();
      assert.equal(await execute.count(),0);
      assert.deepEqual(writes.at(-1),{path:api+"/durum",body:{...selected,secenekler:changedOptions}});
      expectedBeforeResume.push(api+"/durum");
    }
    // The local approval stays on the server when this editor closes.
    // Reopen with matching files and name, not a second /incele request.
    await local.getByRole("button",{name:"Yerel üretim seçimini kapat",exact:true}).click();
    await local.getByRole("button",{name:"İzinli üretim seçimini aç",exact:true}).click();
    await selectOptions(options);
    await short.fill(job);
    await prepare.click();
    await previousKey.fill("tam-olmayan-kimlik");
    await reattach.click();
    await local.getByRole("alert").getByText(/inceleme bulunamadı/u).waitFor();
    assert.equal(await execute.count(),0);
    await previousKey.fill(token);
    await reattach.click();
    await awaiting.getByRole("status").getByText("Ayrı yetkili onayı doğrulandı.",{exact:true}).waitFor();
    assert.equal(await execute.isDisabled(),true);
    assert.equal(await confirm.isChecked(),false,"restoring a grant never restores a pre-edit intent");
    await confirm.check();
    await execute.press("Enter");
    if(width===1280){
      await deliveredProduction.promise;
      await laterFocus.focus();
      resumeProduction.resolve();
    }
    const result=local.getByRole("region",{name:"Doğrulanan yerel üretim makbuzu",exact:true});
    const receiptButton=local.getByRole("button",{name:"Var olan yerel makbuzu doğrula",exact:true});
    const digest=result.getByText("Paket bildirimi izi",{exact:true}).locator("xpath=following-sibling::dd[1]/code");
    if(width===1280){
      await result.waitFor({timeout:60_000});
      assert.ok(acknowledgedProduction?.makbuz);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      if(stockReceiptFocus){
        assert.equal(await result.evaluate(el=>document.activeElement===el),true,"stock late production steals deliberate outside focus");
      }else{
        assert.equal(await laterFocus.evaluate(el=>document.activeElement===el),true,"late production preserves deliberate outside focus");
      }
      assert.equal(await digest.textContent(),acknowledgedProduction.makbuz.manifest_sha256);
    }else{
      await local.getByRole("alert").waitFor({timeout:60_000});
      assert.equal(await result.count(),0,"the simulated network loss keeps the finished receipt out of the original UI");
    }
    assert.ok(acknowledgedProduction?.makbuz);
    exactOptions(acknowledgedProduction.makbuz,"options",options);
    const produced=await observe();
    assert.deepEqual(produced.outputs,[...previous.outputs,job].sort());
    assert.equal(produced.blender_starts,previous.blender_starts+1,"real Blender starts exactly once per initial production");
    assert.ok(!produced.pending.includes(token));
    assert.deepEqual(writes.map(item=>item.path),[...expectedBeforeResume,api+"/durum",api+"/durum",api+"/uret"]);
    assert.deepEqual(writes.at(-1).body,selected);
    const recovery=local.getByRole("button",{name:"Bu üretimin sonucunu yeniden doğrula",exact:true});
    if(width===390){
      const afterFailure=writes.length;
      assert.equal(await execute.isDisabled(),true,"an uncertain outcome must not leave the original post armed");
      assert.equal(await confirm.isChecked(),false);
      await recovery.waitFor();
      assert.equal(writes.length,afterFailure,"no automatic status check or retry");
      await recovery.click();
      await result.getByText(/mevcut yerel paket tekrar doğrulandı; yeni üretim yapılmadı/u).waitFor();
      assert.equal(await result.evaluate(el=>document.activeElement===el),true);
      assert.equal(await digest.textContent(),acknowledgedProduction.makbuz.manifest_sha256);
      assert.deepEqual(writes.slice(afterFailure),[{path:api+"/durum",body:selected},{path:api+"/makbuz",body:selected}]);
      const afterRecovery=await observe();
      assert.equal(afterRecovery.blender_starts,produced.blender_starts);
      assert.deepEqual(afterRecovery.packages,produced.packages);
    }else{
      assert.equal(await recovery.count(),0,"a verified success must not suggest recovery");
    }
    const replay=await request("/uret",selected);
    assert.equal(replay.status(),403);
    const status=await request("/durum",selected);
    assert.deepEqual(await status.json(),{durum:"kullanildi"});
    const assets=await context.request.get(new URL(api+"/"+job+"/karakter-jale.glb",origin).href);
    assert.equal(assets.status(),404);

    const sentAtReload=writes.length;
    const reopen=result.locator("details").filter({hasText:"Bu makbuzu daha sonra yeniden aç"});
    if(stockMissingReopen){
      assert.equal(await reopen.count(),0);
      assert.equal(await result.getByText(token,{exact:true}).count(),0,"stock receipt removes the only disclosed ID needed after reload");
      assert.deepEqual((await observe()).packages,produced.packages);
      console.log(`STOCK ${width}: completed exact local package hid its review identifier; the user cannot read it to reopen after reload.`);
      await context.close();
      continue;
    }
    await reopen.locator("summary").press("Enter");
    await reopen.getByText("Yerel inceleme kimliği",{exact:true}).waitFor();
    assert.equal(await showDetails(reopen,"İncelemeye bağlı karakter ve mekân").textContent(),
      `jale · ${JSON.parse(story).characters.find(row=>row.id==="jale").location}`);
    const reopenJob=await showDetails(reopen,"Aynı yerel çıktı adı").textContent();
    assert.equal(reopenJob,job);
    const reopenId=await showDetails(reopen,"Yerel inceleme kimliği").textContent();
    assert.equal(reopenId,token,"success exposes its own exact earlier review and no replacement ID");
    assert.equal(writes.length,sentAtReload,"disclosing local reopen instructions must not request or persist anything");
    await page.reload({waitUntil:"domcontentloaded"});
    await openStudio();
    await local.getByRole("button",{name:"İzinli üretim seçimini aç",exact:true}).click();
    await selectOptions(options);
    await short.fill(reopenJob);
    await prepare.click();
    assert.equal(await previousKey.inputValue(),"","the browser does not automatically recall the ID");
    assert.equal(await local.getByText(reopenId,{exact:true}).count(),0);
    await previousKey.fill(reopenId);
    await reattach.click();
    await awaiting.getByRole("status").getByText("Bu tek kullanımlık onay tüketildi.",{exact:true}).waitFor();
    assert.equal(await execute.isDisabled(),true);
    assert.equal(await confirm.isDisabled(),true);
    assert.equal(await result.count(),0,"reattaching a consumed approval cannot silently read the package");
    assert.deepEqual(writes.slice(sentAtReload).map(item=>item.path),[api+"/durum"]);
    const recoveredResponse=page.waitForResponse(response=>new URL(response.url()).pathname===api+"/makbuz");
    holdVerifiedReadback=width===390;
    await receiptButton.press("Enter");
    if(holdVerifiedReadback){
      await deliveredReadback.promise;
      await laterFocus.focus();
      resumeReadback.resolve();
    }
    const recovered=await recoveredResponse;
    assert.equal(recovered.status(),200);
    assert.equal(recovered.headers()["cache-control"],"no-store");
    await result.getByText(/mevcut yerel paket tekrar doğrulandı; yeni üretim yapılmadı/u).waitFor();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    if(holdVerifiedReadback&&!stockReceiptFocus){
      assert.equal(await laterFocus.evaluate(el=>document.activeElement===el),true,"late readback preserves deliberate outside focus");
    }else{
      assert.equal(await result.evaluate(el=>document.activeElement===el),true,"the receipt takes focus only from its retained trigger focus");
    }
    holdVerifiedReadback=false;
    assert.equal(await result.getByRole("link").count(),0);
    assert.equal(await result.getByText("karakter-jale.glb",{exact:true}).count(),1);
    assert.equal(await result.getByText("karakter-jale.blend",{exact:true}).count(),1);
    assert.equal(await digest.textContent(),acknowledgedProduction.makbuz.manifest_sha256);
    const recoveredBody=browserReceipt;
    assert.ok(recoveredBody?.makbuz);
    assert.deepEqual(recoveredBody.makbuz,acknowledgedProduction.makbuz);
    await reopen.locator("summary").press("Enter");
    assert.equal(await showDetails(reopen,"Yerel inceleme kimliği").textContent(),reopenId,
      "the readback retains the original reviewed ID, not a second local approval");

    exactOptions(recoveredBody.makbuz,"options",options);
    const receiptSummary=showDetails(result,"Makbuzdaki üretim ayrıntıları");
    if(options===undefined)assert.match(await receiptSummary.innerText(),/Önceki sabit üretim tarifi/u);
    else for(const [key,text] of optionRows)
      assert.equal((await receiptSummary.innerText()).includes(text),options.includes(key));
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
      const fileBytes=key=>files.find(entry=>entry.name===key).buffer;
      const manifestRaw=fileBytes("manifest.json");
      assert.equal(SHA(manifestRaw),acknowledgedProduction.makbuz.manifest_sha256);
      const manifest=JSON.parse(manifestRaw);
      assert.deepEqual(manifest.characters.map(character=>character.id),["jale"]);
      assert.deepEqual(manifest.locations.map(room=>room.id),
        [JSON.parse(story).characters.find(row=>row.id==="jale").location]);
      assert.equal(manifest.external_upload,false);
      const actor=manifest.characters[0];
      const glb=realGlb(fileBytes("karakter-jale.glb"));
      assert.deepEqual(glb.nodes.filter(node=>node.extras?.aura_role==="character-rig")
        .map(node=>node.extras.aura_story_id),["jale"]);
      for(const [key,_label,manifestMarker,glbMarker] of optionRows){
        assert.equal(Object.hasOwn(actor,manifestMarker),configured.includes(key),key+" manifest profile");
        assert.equal(glb.nodes.some(node=>Object.hasOwn(node.extras??{},glbMarker)),configured.includes(key),key+" real BLENDER geometry marker");
      }
      const copies=result.getByRole("region",{name:"Yerel paket kopyalarını karşılaştır",exact:true});
      const picker=copies.getByLabel("Makbuzla karşılaştırılacak yerel dosyaları seç",{exact:true});
      const allBefore=writes.length;
      await picker.setInputFiles(files.slice(0,2));
      await copies.getByRole("status").getByText("2 aynı, 0 farklı, 3 seçilmedi. Bütün paket eşleşmiş sayılmaz.",{exact:true}).waitFor();
      await picker.setInputFiles(files.slice(2));
      if(stockCopyReset){
        await copies.getByRole("status").getByText("3 aynı, 0 farklı, 2 seçilmedi. Bütün paket eşleşmiş sayılmaz.",{exact:true}).waitFor();
        assert.equal(await copies.getByText("Makbuzla aynı",{exact:true}).count(),3);
        assert.equal(writes.length,allBefore);
        console.log("STOCK 390: a second local file selection discards two still-relevant matches from the first.");
        continue;
      }
      await copies.getByRole("status").getByText("Makbuzdaki bütün dosyalar seçildikleri anda bayt düzeyinde aynıydı.",{exact:true}).waitFor();
      assert.equal(await copies.getByText("Makbuzla aynı",{exact:true}).count(),5);
      const altered={...files[0],buffer:Buffer.concat([files[0].buffer,Buffer.from("changed")])};
      await picker.setInputFiles([altered]);
      await copies.getByRole("status").getByText("4 aynı, 1 farklı, 0 seçilmedi. Bütün paket eşleşmiş sayılmaz.",{exact:true}).waitFor();
      assert.equal(await copies.getByText("Makbuzdan farklı",{exact:true}).count(),1);
      await picker.setInputFiles([{...altered,name:"ilgisiz.glb"}]);
      await copies.getByRole("alert").getByText(/yalnız makbuzdaki özgün dosya adlarını/iu).waitFor();
      assert.equal(await copies.getByText("Makbuzdan farklı",{exact:true}).count(),1,"rejected selection keeps last accepted comparison");
      await picker.setInputFiles([files[0]]);
      await copies.getByRole("status").getByText("Makbuzdaki bütün dosyalar seçildikleri anda bayt düzeyinde aynıydı.",{exact:true}).waitFor();
      assert.equal(await copies.getByText("Makbuzla aynı",{exact:true}).count(),5);
      assert.equal(writes.length,allBefore,"browser copy checks do not submit any requests");
      await copies.getByRole("button",{name:"Dosya seçimini temizle",exact:true}).press("Enter");
      assert.equal(await copies.getByText("Makbuzla aynı",{exact:true}).count(),0);
      await picker.setInputFiles([files[1]]);
      await copies.getByRole("status").getByText("1 aynı, 0 farklı, 4 seçilmedi. Bütün paket eşleşmiş sayılmaz.",{exact:true}).waitFor();
      const clearCopies=copies.getByRole("button",{name:"Dosya seçimini temizle",exact:true});
      await page.evaluate(name=>{
        const original=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=async function(){
          if(this.name===name)await new Promise(resolve=>{window.__releaseTestPortraitCopy=resolve;});
          return original.call(this);
        };
        window.__restoreTestPortraitCopy=()=>{File.prototype.arrayBuffer=original;};
      },files[0].name);
      try {
        await picker.setInputFiles([files[0]]);
        await page.waitForFunction(()=>typeof window.__releaseTestPortraitCopy==="function");
        assert.equal(await picker.isDisabled(),true,"another picker is disabled while hashing");
        await clearCopies.press("Enter");
        await page.evaluate(()=>window.__releaseTestPortraitCopy());
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await copies.getByText("Makbuzla aynı",{exact:true}).count(),0,"cleared promise cannot restore an old label");
        assert.equal(await picker.isEnabled(),true);
      } finally { await page.evaluate(()=>window.__restoreTestPortraitCopy()); }
      await picker.setInputFiles([files[1]]);
      await copies.getByRole("status").getByText("1 aynı, 0 farklı, 4 seçilmedi. Bütün paket eşleşmiş sayılmaz.",{exact:true}).waitFor();
      assert.equal(writes.length,allBefore,"multi-step comparisons and clear never submit requests");

    }

    const alterStory=Buffer.concat([story,Buffer.from("\n")]);
    const alternate=Buffer.from(previous.alternate,"base64");
    const changedOther=JSON.parse(story);
    changedOther.characters[0].goal+=" — önceki not düzeltildi";
    const changedOtherBytes=Buffer.from(JSON.stringify(changedOther));
    for(const different of [
      {...selected,cikti_adi:job+"-other"},
      {...selected,oyku:alterStory.toString("base64"),oyku_izi:SHA(alterStory)},
      {...selected,oyku:changedOtherBytes.toString("base64"),oyku_izi:SHA(changedOtherBytes)},
      {...selected,portre:alternate.toString("base64"),portre_izi:SHA(alternate),karakter:"ipek"},
      ...distinct,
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
    if(artifactRoot){
      const readAgain=writes.length;
      await receiptButton.click();
      await result.getByText(/mevcut yerel paket tekrar doğrulandı; yeni üretim yapılmadı/u).waitFor();
      const copies=result.getByRole("region",{name:"Yerel paket kopyalarını karşılaştır",exact:true});
      assert.equal(await copies.getByText("Makbuzla aynı",{exact:true}).count(),0,"restored receipt cannot inherit discarded labels");
      assert.deepEqual(writes.slice(readAgain),[{path:api+"/makbuz",body:selected}]);
    }
    const final=await observe();
    assert.deepEqual(final.packages,produced.packages);
    assert.equal(final.blender_starts,produced.blender_starts);
    assert.deepEqual(final.outputs,produced.outputs);
    assert.deepEqual([errors,outside],[[],[]]);
    await context.close();
    console.log(`${stockReceiptFocus?"STOCK focus theft":"PASS"} ${width}: ${width===1280?"33 cast / 9 rooms → 1 actor + 1 room, ":""}${options===undefined?"legacy all features":"explicit iris + brow only"}, one real Blender start; ${width===390?"lost reply":"choices edit + received reply"} → UI reload → exact receipt reopened from the actual result ID, late focus control, successive copy checks and native option markers; wrong choices/scope, duplicate, and tamper fenced.`);
  }
} finally { await browser.close(); }

function textIfFailure(value){return value.length<1000?value:"Scoped fixture response was too large.";}
