/** Test the real Turkish request panel and use precisely what Chromium downloads. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";

const sha=raw=>createHash("sha256").update(raw).digest("hex");
const profiles={
  "rol-oner":{
    region:"Yerel rol önerisi isteği",review:"Rol önerisi isteğini incele",filename:"rol-onerisi-istegi.json",
    confirm:"Rol önerisi belgesini inceledim.",save:"Rol önerisi belgesini indir",heading:"Yerel rol önerisi belgesi",
  },
  "kadro-taslagi":{
    region:"Yerel kadro hazırlama isteği",review:"Kadro hazırlama isteğini incele",filename:"kadro-taslagi-istegi.json",
    confirm:"Kadro hazırlama belgesini inceledim.",save:"Kadro hazırlama belgesini indir",heading:"Yerel kadro hazırlama belgesi",
  },
};

export function handoffPanel(panel,operation) {
  return panel.getByRole("region",{name:profiles[operation].region,exact:true});
}

export async function inspectRoleHandoff(page,panel,operation,source,exact,roles,folder,width) {
  const ui=profiles[operation];
  const region=handoffPanel(panel,operation);
  const review=region.getByRole("button",{name:ui.review,exact:true});
  const save=region.getByRole("button",{name:ui.save,exact:true});
  const confirm=region.getByRole("checkbox",{name:ui.confirm,exact:true});
  assert.equal(await save.count(),0);
  await review.focus();
  await page.keyboard.press("Enter");
  const heading=region.getByRole("heading",{name:ui.heading,exact:true});
  await heading.waitFor();
  await page.waitForFunction(title=>document.activeElement?.textContent===title,ui.heading);
  assert.equal(await confirm.isChecked(),false);
  assert.equal(await save.isDisabled(),true);
  assert.equal(await region.getByText("Yerel çalışma komutunu göster",{exact:true}).count(),0);
  await confirm.focus();
  await page.keyboard.press("Space");
  await region.getByText("Yerel çalışma komutunu göster",{exact:true}).click();
  const command=region.locator("details > code");
  await command.getByText(/--islem-belgesi/u).waitFor();
  assert.match(await command.textContent(),/--model KURULU_MODEL:ETIKET/u);
  assert.ok(!(await command.textContent()).includes(source.toString().trim()));
  const [picked]=await Promise.all([page.waitForEvent("download"),save.click()]);
  assert.equal(picked.suggestedFilename(),ui.filename);
  const raw=await readFile(await picked.path());
  const expected={surum:1,islem:operation,kaynak_sha256:sha(source),rol_sayisi:exact,rol_sha256:roles?sha(roles):null};
  assert.deepEqual(raw,Buffer.from(JSON.stringify(expected)+"\n"));
  assert.equal(await region.locator("[data-story-role-handoff-sha]").textContent(),sha(raw));
  // A second review creates no enduring approval, even with exactly identical bytes.
  await review.click();
  await confirm.waitFor();
  assert.equal(await confirm.isChecked(),false);
  assert.equal(await save.isDisabled(),true);
  const file=join(folder,`${operation}-${width}.json`);
  await writeFile(file,raw,{flag:"wx"});
  return {file,raw,approval:sha(raw),flags:["--islem-belgesi",file,"--islem-onayi",sha(raw)]};
}
