/** Invoked only inside the real Godot-project browser acceptance workflow. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
const sha=raw=>createHash("sha256").update(raw).digest("hex");
const file=raw=>({name:"gozlem-rotasi.json",buffer:raw,mimeType:"application/json"});

export async function inspectLedgerAuthoring(page,width,editor,workspace,routePath,output) {
  const raw=await readFile(routePath), route=JSON.parse(raw);
  assert.equal(sha(workspace.receipt),route.calisma_sha256);
  const known=sha(raw);
  await editor.getByRole("button",{name:"Defter dekorunu aç",exact:true}).click();
  const panel=editor.getByRole("region",{name:"Yerel defter dekoru",exact:true});
  const routeFile=panel.getByLabel("Yerel onaylı gözlem rotası",{exact:true});
  const routeStamp=panel.getByLabel(/^Saklanan rota dosyası izi/u);
  const check=panel.getByRole("button",{name:"Rota dosyasını doğrula",exact:true});
  const review=panel.getByRole("button",{name:"Defterleri incele",exact:true});
  const download=panel.getByRole("button",{name:"Defter taslağını indir",exact:true});
  await routeFile.setInputFiles(file(raw));
  assert.equal(await check.isDisabled(),true);
  await routeStamp.fill("0".repeat(64));await check.click();
  await panel.getByRole("alert").getByText(/sakladığın kesin izle eşleşmiyor/u).waitFor();
  // A correct file hash is not a grant to refer to another Godot project.
  const alien=Buffer.from(JSON.stringify({...route,calisma_sha256:"d".repeat(64)}));
  await routeFile.setInputFiles(file(alien));await routeStamp.fill(sha(alien));await check.click();
  await panel.getByRole("alert").getByText(/açık Godot teslimine ait/u).waitFor();
  assert.equal(await download.count(),0);
  await routeFile.setInputFiles(file(raw));await routeStamp.fill(known);await check.click();
  await panel.getByRole("status").getByText(/2 mevcut defter bulunuyor/u).waitFor();
  const first=panel.getByRole("group",{name:/^1\. paket.*İlk defter/u});
  const second=panel.getByRole("group",{name:/^3\. paket.*Ortak kayıt defteri/u});
  assert.equal(await panel.getByRole("group",{name:/Numune|Mercek/u}).count(),0);
  await first.getByRole("checkbox",{name:"Bu defteri seç"}).check();
  await second.getByRole("checkbox",{name:"Bu defteri seç"}).check();
  assert.equal(await review.isDisabled(),true);
  const firstAngle=first.getByRole("spinbutton",{name:"Kapak açısı (derece)",exact:true});
  const secondAngle=second.getByRole("spinbutton",{name:"Kapak açısı (derece)",exact:true});
  await firstAngle.fill("95");
  await secondAngle.fill("48");
  await second.getByRole("combobox",{name:"Kaplama",exact:true}).selectOption("petrol");
  const permit=panel.getByRole("checkbox",{name:/Seçili defterleri bu kesin rota/u});
  await permit.check();await review.click();
  await panel.getByRole("alert").getByText(/35–80 tam derece/u).waitFor();
  assert.equal(await download.count(),0);
  await firstAngle.fill("65");
  assert.equal(await permit.isChecked(),false);
  await permit.check();await review.click();
  const [picked]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.equal(picked.suggestedFilename(),"aura-defter-dekoru.json");
  const exact=await readFile(await picked.path());
  const expected={surum:1,calisma_sha256:route.calisma_sha256,rota_sha256:known,defterler:[
    {paket:1,mekan:"oda-1",gozlem:1,kapak_derece:65,kaplama:"ceviz"},
    {paket:3,mekan:"oda-7",gozlem:1,kapak_derece:48,kaplama:"petrol"},
  ]};
  assert.equal(exact.toString(),JSON.stringify(expected)+"\n");
  assert.equal(await panel.locator("[data-ledger-decor-digest]").textContent(),sha(exact));
  await secondAngle.fill("49");
  assert.equal(await download.count(),0);
  assert.equal(await permit.isChecked(),false);
  await editor.getByRole("button",{name:"Defter dekorunu kapat",exact:true}).click();
  await editor.getByRole("button",{name:"Defter dekorunu aç",exact:true}).click();
  assert.equal(await check.isDisabled(),true);
  assert.equal(await download.count(),0);
  await editor.getByRole("button",{name:"Defter dekorunu kapat",exact:true}).click();
  await mkdir(output,{recursive:true});
  await writeFile(join(output,`defter-dekoru-${width}.json`),exact,{flag:"wx"});
  console.log(`PASS ${width}: exact owner route, two known defter slots, local independent proof ${sha(exact)}`);
  return sha(exact);
}
