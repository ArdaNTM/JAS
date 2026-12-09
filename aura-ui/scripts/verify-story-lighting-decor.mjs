/** Real staged UI consumption only; output remains a local authoring proposal. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
const sha=raw=>createHash("sha256").update(raw).digest("hex");
const file=raw=>({name:"gozlem-rotasi.json",buffer:raw,mimeType:"application/json"});

export async function inspectLightingAuthoring(page,width,editor,workspace,routePath,planPath,output) {
  const raw=await readFile(routePath), route=JSON.parse(raw);
  const known=sha(raw), expected=await readFile(planPath), plan=JSON.parse(expected);
  assert.equal(sha(workspace.receipt),route.calisma_sha256);
  assert.equal(known,plan.rota_sha256);
  await editor.getByRole("button",{name:"Sahne ışığı taslağını aç",exact:true}).click();
  const panel=editor.getByRole("region",{name:"Yerel sahne ışığı",exact:true});
  const routeFile=panel.getByLabel("Sahne ışığının onaylı rota dosyası",{exact:true});
  const stamp=panel.getByLabel(/^Sahne ışığının saklanan rota izi/u);
  const check=panel.getByRole("button",{name:"Işık için rota dosyasını doğrula",exact:true});
  const review=panel.getByRole("button",{name:"Önce ve sonra ışıklarını incele",exact:true});
  const download=panel.getByRole("button",{name:"Sahne ışığı taslağını indir",exact:true});
  await routeFile.setInputFiles(file(raw));
  assert.equal(await check.isDisabled(),true);
  await stamp.fill("0".repeat(64));await check.click();
  await panel.getByRole("alert").getByText(/sakladığın kesin izle eşleşmiyor/u).waitFor();
  const alien=Buffer.from(JSON.stringify({...route,calisma_sha256:"d".repeat(64)}));
  await routeFile.setInputFiles(file(alien));await stamp.fill(sha(alien));await check.click();
  await panel.getByRole("alert").getByText(/açık Godot teslimine ait/u).waitFor();
  assert.equal(await download.count(),0);
  await routeFile.setInputFiles(file(raw));await stamp.fill(known);await check.click();
  await panel.getByRole("status").getByText(/4 mekânda mevcut gözlemler/u).waitFor();
  assert.equal(await review.isDisabled(),true);
  const scope=panel.getByRole("region",{name:"Doğrulanan ışık mekânları",exact:true});
  const room=key=>scope.getByRole("group").filter({has:page.locator(`select option[value="${key}"]`)});
  const root=room("1:oda-1:1");
  const last=room("3:oda-7:1");
  const choice=group=>group.getByRole("combobox",{name:"Işığı değiştiren gözlem",exact:true});
  assert.equal(await choice(root).inputValue(),"");
  assert.equal(await choice(last).inputValue(),"");
  await choice(root).selectOption("1:oda-1:1");
  await root.getByRole("button",{name:"İkinci ışığı ekle",exact:true}).click();
  assert.equal(await root.getByRole("button",{name:"İkinci ışığı ekle",exact:true}).count(),0);
  await choice(last).selectOption("3:oda-7:1");
  const area=(group,index)=>group.getByRole("group",{name:`${index+1}. ışık`,exact:true});
  const number=(group,label)=>group.getByRole("spinbutton",{name:label,exact:true});
  const permit=panel.getByRole("checkbox",{name:/Seçili ışıkları yalnız bu rota/u});
  await number(area(root,1),"Yatay yer (cm)").fill("-80");
  await permit.check();await review.click();
  await panel.getByRole("alert").getByText(/en az 60 cm/u).waitFor();
  assert.equal(await download.count(),0);
  assert.equal(await root.getByRole("img").count(),0);
  for(const [scene,group] of [[plan.mekanlar[0],root],[plan.mekanlar[1],last]])for(const [i,lamp] of scene.isiklar.entries()){
    const region=area(group,i);
    await region.getByRole("textbox",{name:"Işık kimliği",exact:true}).fill(lamp.id);
    for(const [title,key] of [["Yatay yer (cm)","x_cm"],["Derinlik (cm)","derinlik_cm"],
        ["Yükseklik (cm)","yukseklik_cm"],["Menzil (cm)","menzil_cm"]]) await number(region,title).fill(String(lamp[key]));
    for(const [title,key] of [["Gözlemden önce","once"],["Gözlemden sonra","sonra"]]){
      const phase=region.getByRole("group",{name:title,exact:true});
      await phase.locator('input[type="color"]').fill(lamp[key].renk);
      await number(phase,"Güç (Blender W)").fill(String(lamp[key].guc));
    }
  }
  assert.equal(await permit.isChecked(),false);
  await permit.check();await review.click();
  const result=panel.getByRole("region",{name:"İncelenen sahne ışığı",exact:true});
  await result.waitFor();
  assert.equal(await result.getByRole("img",{name:"Gözlemden önce ışık yerleri",exact:true}).count(),2);
  assert.equal(await result.getByRole("img",{name:"Gözlemden sonra ışık yerleri",exact:true}).count(),2);
  const [picked]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.equal(picked.suggestedFilename(),"aura-sahne-isigi.json");
  const exact=await readFile(await picked.path());
  assert.deepEqual(exact,expected);
  assert.equal(await panel.locator("[data-story-lighting-digest]").textContent(),sha(expected));
  await number(area(root,1),"Yatay yer (cm)").fill("104");
  assert.equal(await download.count(),0);
  assert.equal(await permit.isChecked(),false);
  await editor.getByRole("button",{name:"Sahne ışığını kapat",exact:true}).click();
  await editor.getByRole("button",{name:"Sahne ışığı taslağını aç",exact:true}).click();
  assert.equal(await check.isDisabled(),true);
  assert.equal(await download.count(),0);
  await editor.getByRole("button",{name:"Sahne ışığını kapat",exact:true}).click();
  await mkdir(output,{recursive:true});
  await writeFile(join(output,`sahne-isigi-${width}.json`),exact,{flag:"wx"});
  console.log(`PASS ${width}: exact owner route, separate two-room light changes, local proof ${sha(exact)}`);
  return sha(exact);
}
