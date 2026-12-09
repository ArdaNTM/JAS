/** The owner's one-character workflow, separate from project regression scenarios. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {inspectRoleHandoff} from "./verify-story-role-handoff.mjs";
const sha=raw=>createHash("sha256").update(raw).digest("hex");

export async function inspectSingleRole({page,panel,width,original,brief,scratch,persist,originalAdoption,
                                        oldDraft,oldRole,invoke,events}) {
  const opening=panel.getByRole("button",{name:"Önerilen rolleri düzenle",exact:true});
  await opening.click();
  const editor=panel.getByRole("region",{name:"Rol önerisini düzenle",exact:true});
  const pick=editor.getByLabel("Düzenlenecek önerilen rol",{exact:true});
  const base=JSON.parse(original);
  assert.equal(base.roller.length,1);
  assert.equal(await pick.locator("option").count(),1);
  assert.equal(await pick.inputValue(),base.roller[0].kimlik);
  const title="Gölge saate kulak veren çırak";
  const goal="Kent saatinde duyduğu ikinci yankının mekanizmasını doğrular.";
  await editor.getByRole("textbox",{name:/^Rolün adı/u}).fill(title);
  await editor.getByRole("textbox",{name:/^Öyküdeki somut amacı/u}).fill(goal);
  await editor.getByRole("button",{name:"Rol değişikliklerini karşılaştır",exact:true}).click();
  const review=editor.getByRole("region",{name:"Özgün ve düzenlenen rol farkları",exact:true});
  await review.getByText("2 rol alanı değişti. 1 rolün tamamı, eski sırayla dosyada.",{exact:true}).waitFor();
  const show=review.getByRole("checkbox");
  const download=review.getByRole("button",{name:"Düzenlenen rol önerisini indir",exact:true});
  assert.equal(await download.isDisabled(),true);
  await show.check();
  const [picked]=await Promise.all([page.waitForEvent("download"),download.click()]);
  const revised=await readFile(await picked.path());
  assert.deepEqual(JSON.parse(revised),{...base,roller:[{...base.roller[0],rol:title,amac:goal}]});
  await review.getByRole("button",{name:"Düzenlenen öneriyi rol listesine aktar",exact:true}).click();
  const intake=panel.getByLabel("Rollerden hazırlanan yerel kadro dosyası",{exact:true});
  assert.equal(await intake.count(),0);
  await panel.getByRole("button",{name:"Rolleri kadro taslağı için seç",exact:true}).click();
  const request=await inspectRoleHandoff(page,panel,"kadro-taslagi",brief,1,revised,scratch,`tek-${width}`);
  const rawPath=join(scratch,`tek-secili-rol-${width}.json`);
  const castPath=join(scratch,`tek-yeni-karakter-${width}.json`);
  await writeFile(rawPath,revised,{flag:"wx"});
  const mark=events.length;
  await assert.rejects(invoke(castPath,[...originalAdoption.flags,"--rol-dosyasi",rawPath]),/rol planı onayı dosyayla eşleşmiyor/u);
  await assert.rejects(invoke(castPath,[...request.flags,"--rol-dosyasi",oldRole]),/rol planı onayı dosyayla eşleşmiyor/u);
  assert.equal(events.length,mark);
  await invoke(castPath,[...request.flags,"--rol-dosyasi",rawPath]);
  assert.deepEqual(events.slice(mark).map(event=>event.path),["/api/status","/api/show","/api/chat"]);
  const cast=await readFile(castPath);
  const [actor]=JSON.parse(cast).characters;
  assert.equal(JSON.parse(cast).characters.length,1);
  assert.deepEqual([actor.id,actor.role,actor.goal],[base.roller[0].kimlik,title,goal]);
  await intake.setInputFiles({name:"eski-tek-kadro.json",buffer:oldDraft,mimeType:"application/json"});
  await panel.getByRole("alert").getByText("Karakter sırası, rolü veya amacı incelenen dosyadan farklı.").waitFor();
  await intake.setInputFiles({name:"yeni-tek-karakter.json",buffer:cast,mimeType:"application/json"});
  await panel.getByText("1 karakter incelenen rol sırası, görev ve amaçla eşleşti.").waitFor();
  if(persist)for(const [kind,value] of [
    ["kaynak",brief],["rol",revised],["islem",request.raw],["karakter",cast],
  ])await writeFile(join(persist,`tek-${kind}-${width}.${kind==="kaynak"?"txt":"json"}`),value,{flag:"wx"});
  console.log(`EXACT ONE-ACTOR STORY ${width}: ${sha(revised)} → ${request.approval} → ${sha(cast)}`);
  return [sha(revised),request.approval,sha(cast)];
}
