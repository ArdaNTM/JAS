/** Browser → exact selected source → actual local CLI → browser inspection. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {handoffPanel,inspectRoleHandoff} from "./verify-story-role-handoff.mjs";
import {inspectRoleCorrection} from "./verify-story-role-proposal-revision.mjs";
import {inspectSingleRole} from "./verify-story-single-role.mjs";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against a local review build.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const native = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const safeArgs = native?.args.filter(x => !["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"].includes(x.split("=")[0]));
const browser = await chromium.launch({ executablePath: process.env.AURA_BROWSER_EXECUTABLE || await native?.executablePath(), args: safeArgs });
const scratch = await mkdtemp(join(tmpdir(), "aura-role-fixture-"));
const story = "Kent saati bozuluyor. Bir çırağın ve vardiya ekibinin kayıtları farklı.";
const evidenceFolder = process.env.AURA_EXACT_ROLE_PROOF;
const single=process.env.AURA_TEST_SINGLE_ROLE==="1";
const rolesCount = single ? 1 : process.env.AURA_TEST_EXACT_ROLES === "1" ? 37 : 30;
const useExact = rolesCount !== 30;
const useHandoff=process.env.AURA_TEST_ROLE_HANDOFF==="1";
const handoffHashes=[],roleRevisions=[],singleRevisions=[];
const roles = Array.from({ length: rolesCount }, (_, i) => ({
  kimlik: `rol-${i + 1}`, rol: `${i + 1}. vardiya görevlisi`,
  amac: `${i + 1}. kayıt defterindeki farkı bulmak.`,
  gerekce: `${i + 1}. odadan gelen tutarsız haber bu rolü gerektirir.`,
}));
const model = { onerilen_sayi: rolesCount, gerekce: "Ayrı kayıt bölümlerini farklı sorumlular karşılaştırıyor.", roller: roles };
const adopted = {
  title: "Kent saatinin kayıtları", premise: story,
  locations: [
    { id: "atolye", label: "Bakım atölyesi", kind: "workshop", hook: "Durmuş haneyi incelerler." },
    { id: "giris", label: "Giriş kapısı", kind: "entry", hook: "Kayıt defteri burada açılır." },
  ],
  characters: roles.map((role, i) => ({
    id: role.kimlik, name: `Görevli ${i+1}`, location: i < 27 && (!(useExact||process.env.AURA_ROLE_CLUE_SCENARIO==="1") || i !== 1) ? "atolye" : "giris", prop: "tabletlite",
    palette: "mavi", height: 1.65, shoulders: .22, arms: .32,
  })),
};
if(single) adopted.locations.splice(1);
const events = [];
const api = createServer(async (req, res) => {
  const data = [];
  for await (const part of req) data.push(part);
  const payload = data.length ? JSON.parse(Buffer.concat(data)) : null;
  events.push({ path: req.url, payload });
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/api/status") return res.end(JSON.stringify({ cloud: { disabled: true } }));
  if (req.url === "/api/show") return res.end(JSON.stringify({ capabilities: ["completion"] }));
  if (req.url !== "/api/chat") { res.statusCode = 404; return res.end("{}"); }
  const answer = payload?.format?.properties?.characters ? adopted : model;
  return res.end(JSON.stringify({ model: "test-roles:local", done: true, done_reason: "stop",
    message: { role: "assistant", content: JSON.stringify(answer) } }));
});
await new Promise(resolve => api.listen(0, "127.0.0.1", resolve));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const file = obj => ({ name: "rol-onerisi.json", buffer: Buffer.from(JSON.stringify(obj)), mimeType: "application/json" });
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true,
      forcedColors: width === 390 ? "active" : "none" });
    page.setDefaultTimeout(7500);
    const violations = [];
    let review = false;
    page.on("pageerror", error => violations.push(error.message));
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.hostname); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (review && request.method() !== "GET") violations.push("Unexpected Core request: " + url.pathname);
      if (url.pathname === "/api/health") return route.fulfill({ json: { status: "ok" } });
      return route.fulfill({ status: 503, json: { detail: "local UI-only verification" } });
    });
    try {
      await page.goto(origin.href);
      await page.getByRole("button", { name: "AURA kısayolları", exact: true }).click();
      const visual = page.getByRole("button", { name: "Görüntü stüdyosu", exact: true });
      if (!await visual.isVisible()) await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).click();
      await visual.click();
      const studio = page.getByRole("region", { name: "Öykü ve karakter kadrosu", exact: true });
      await studio.getByRole("button", { name: "Öykü taslağını aç", exact: true }).click();
      review = true;
      const suggest = studio.getByRole("checkbox", { name: "Önce öyküye göre rolleri incele", exact: true });
      const count = studio.getByLabel("Bu paketteki karakter sayısı", { exact: true });
      const brief = studio.getByRole("textbox", { name: "Türkçe kurgu başlangıcı", exact: true });
      const prep = studio.getByRole("button", { name: "Başlangıç metninin izini hesapla" });
      const save = studio.getByRole("button", { name: "Kurgu başlangıcını indir" });
      assert.equal(await count.inputValue(), "10");
      await suggest.check();
      assert.equal(await count.count(), 0);
      assert.equal(await save.isDisabled(), true);
      await brief.fill(story);
      await prep.click();
      const rolePanel = studio.getByRole("region", { name: "Öyküye göre rol önerisi", exact: true });
      const proposed = rolePanel.getByLabel("Yerel rol önerisi dosyası", { exact: true });
      await proposed.waitFor();
      const mode = rolePanel.getByLabel("Kadro sayısı tercihi", { exact: true });
      const wanted = rolePanel.getByLabel("İstenen tam rol sayısı", { exact: false });
      assert.equal(await mode.inputValue(), "auto");
      assert.equal(await wanted.count(), 0);
      if (useExact) {
        await mode.selectOption("exact");
        assert.ok(await proposed.isDisabled());
        for (const invalid of ["0", "61", "3e1", "+37", "1.5"]) {
          await wanted.fill(invalid);
          assert.equal(await wanted.getAttribute("aria-invalid"), "true");
          assert.ok(await proposed.isDisabled());
          assert.equal(await rolePanel.locator("[data-role-plan-flag]").count(), 0);
        }
        await wanted.fill(String(rolesCount));
        assert.equal(await wanted.getAttribute("aria-invalid"), "false");
        assert.ok(await proposed.isEnabled());
      }
      const roleFlag = await rolePanel.locator("[data-role-plan-flag]").textContent();
      assert.equal(roleFlag.trim(), useExact ? `--rol-sayisi ${rolesCount}` : "--rol-onerisi");
      const [copy] = await Promise.all([page.waitForEvent("download"), save.click()]);
      const data = await readFile(await copy.path());
      assert.equal(data.toString(), story + "\n");
      const source = join(scratch, `brief-${width}.txt`), output = join(scratch, `role-${width}.json`);
      await writeFile(source, data, { flag: "wx" });
      const sourceStart=events.length;
      const proposedReceipt=useHandoff
        ? await inspectRoleHandoff(page,rolePanel,"rol-oner",data,useExact?rolesCount:null,null,scratch,width):null;
      assert.equal(events.length,sourceStart);
      if (proposedReceipt) {
        const reviewRegion=handoffPanel(rolePanel,"rol-oner");
        await mode.selectOption(useExact?"auto":"exact");
        assert.equal(await reviewRegion.locator("[data-story-role-handoff-sha]").count(),0);
        await mode.selectOption(useExact?"exact":"auto");
        if(useExact) await wanted.fill(String(rolesCount));
        const tampered=join(scratch,`altered-proposal-${width}.json`);
        await writeFile(tampered,Buffer.concat([proposedReceipt.raw,Buffer.from(" ")]),{flag:"wx"});
        const beforeTamper=events.length;
        await assert.rejects(promisify(execFile)(process.env.AURA_TEST_PYTHON||"python",
          ["-B",join(repo,"core/scripts/story_narrative_ollama.py"),"--oyku",source,"--plan",output,
           "--model","test-roles:local","--port",String(api.address().port),
           "--islem-belgesi",tampered,"--islem-onayi",proposedReceipt.approval],{timeout:10_000}),
          /onay izi dosyayla eşleşmiyor/u);
        assert.equal(events.length,beforeTamper);
        await assert.rejects(readFile(output),{code:"ENOENT"});
      }
      const start = events.length;
      await promisify(execFile)(process.env.AURA_TEST_PYTHON || "python",
        ["-B", join(repo, "core/scripts/story_narrative_ollama.py"), "--oyku", source, "--plan", output,
          "--model", "test-roles:local", "--port", String(api.address().port),
          ...(proposedReceipt?proposedReceipt.flags:[...roleFlag.trim().split(" "), "--kaynak-onayi",sha(data)])], { timeout: 10_000 });
      assert.deepEqual(events.slice(start).map(x => x.path), ["/api/status", "/api/show", "/api/chat"]);
      assert.equal(events.at(-1).payload.messages.at(-1).content, story);
      assert.equal(events.at(-1).payload.tools, undefined);
      const roleSchema = events.at(-1).payload.format.properties;
      assert.deepEqual([roleSchema.roller.minItems, roleSchema.roller.maxItems], useExact ? [rolesCount,rolesCount] : [1,60]);
      const raw = await readFile(output);
      const value = JSON.parse(raw);
      assert.equal(value.kaynak_sha256, sha(data));
      if (useExact&&!single) {
        const fewer = value.roller.slice(0, -1);
        await proposed.setInputFiles(file({ ...value, roller: fewer, onerilen_sayi: fewer.length }));
        await rolePanel.getByRole("alert").getByText("İstenen 37 rol ile dosyadaki 36 rol eşleşmiyor. Roller seçilmedi.").waitFor();
        assert.equal(await rolePanel.getByRole("button", { name: "Rolleri kadro taslağı için seç", exact: true }).count(), 0);
      }
      await proposed.setInputFiles({ name: "rol-onerisi.json", buffer: raw, mimeType: "application/json" });
      await rolePanel.getByRole("status").getByText(`${rolesCount} rol önerisi incelenebilir. Henüz hiçbir rol onaylanmadı.`).waitFor();
      const list = rolePanel.getByRole("list", { name: "Bütün önerilen roller" });
      assert.equal(await list.getByRole("listitem").count(), rolesCount);
      await list.getByText(roles.at(-1).rol, { exact: true }).waitFor();
      const chosen = rolePanel.getByRole("button", { name: "Rolleri kadro taslağı için seç", exact: true });
      const adoptInput = rolePanel.getByLabel("Rollerden hazırlanan yerel kadro dosyası", { exact: true });
      const roleDownload = rolePanel.getByRole("button", { name: "İncelenen rol dosyasını indir" });
      const accepted = rolePanel.getByRole("button", { name: "Eşleşen kadro taslağını indir" });
      assert.equal(await adoptInput.count(), 0);
      await chosen.click();
      await rolePanel.getByText(sha(raw), { exact: true }).waitFor();
      const [copyRoles] = await Promise.all([page.waitForEvent("download"), roleDownload.click()]);
      const approvedRoles = await readFile(await copyRoles.path());
      assert.deepEqual(approvedRoles, raw);
      const approved = join(scratch, `approved-${width}.json`);
      const draftPath = join(scratch, `draft-${width}.json`);
      await writeFile(approved, approvedRoles, { flag: "wx" });
      const adoptionReceipt=useHandoff
        ? await inspectRoleHandoff(page,rolePanel,"kadro-taslagi",data,rolesCount,approvedRoles,scratch,width):null;
      if (proposedReceipt&&adoptionReceipt) handoffHashes.push([proposedReceipt.approval,adoptionReceipt.approval]);
      const before = events.length;
      await promisify(execFile)(process.env.AURA_TEST_PYTHON || "python",
        ["-B", join(repo, "core/scripts/story_narrative_ollama.py"), "--oyku", source, "--plan", draftPath,
          "--model", "test-roles:local", "--port", String(api.address().port),
          ...(adoptionReceipt?[...adoptionReceipt.flags,"--rol-dosyasi",approved]
            :["--rol-plani",approved,"--rol-plani-onayi",sha(approvedRoles),"--kaynak-onayi",sha(data)])], { timeout: 10_000 });
      assert.deepEqual(events.slice(before).map(x => x.path), ["/api/status", "/api/show", "/api/chat"]);
      const draftData = await readFile(draftPath);
      const candidate = JSON.parse(draftData);
      assert.equal(candidate.surum,single?undefined:1);
      assert.deepEqual(candidate.characters.map(x => [x.id,x.role,x.goal]), roles.map(x => [x.kimlik,x.rol,x.amac]));
      await adoptInput.setInputFiles({ name: "taslak.json", buffer: draftData, mimeType: "application/json" });
      await rolePanel.getByText(`${rolesCount} karakter incelenen rol sırası, görev ve amaçla eşleşti.`).waitFor();
      const [downloadDraft] = await Promise.all([page.waitForEvent("download"), accepted.click()]);
      const downloaded = await readFile(await downloadDraft.path());
      assert.deepEqual(downloaded, draftData);
      if(single) {
        assert.ok(adoptionReceipt);
        const invoke=(target,flags)=>promisify(execFile)(process.env.AURA_TEST_PYTHON||"python",
          ["-B",join(repo,"core/scripts/story_narrative_ollama.py"),"--oyku",source,"--plan",target,
           "--model","test-roles:local","--port",String(api.address().port),...flags],{timeout:10_000});
        singleRevisions.push(await inspectSingleRole({page,panel:rolePanel,width,original:approvedRoles,brief:data,scratch,
           persist:evidenceFolder,originalAdoption:adoptionReceipt,oldDraft:draftData,oldRole:approved,invoke,events}));
        await brief.fill(story+" Başka kaynak.");
        await rolePanel.waitFor({state:"detached"});
        assert.equal(await save.isDisabled(),true);
        assert.deepEqual(violations,[]);
        continue;
      }
      if(evidenceFolder&&proposedReceipt&&adoptionReceipt){
        await writeFile(join(evidenceFolder,`rol-istegi-${width}.json`),proposedReceipt.raw,{flag:"wx"});
        await writeFile(join(evidenceFolder,`kadro-istegi-${width}.json`),adoptionReceipt.raw,{flag:"wx"});
      }
      if (evidenceFolder && useExact) {
        const flag = { flag: "wx" };
        await writeFile(join(evidenceFolder, `kadro-${width}.json`), downloaded, flag);
        await writeFile(join(evidenceFolder, `roller-${width}.json`), approvedRoles, flag);
        await writeFile(join(evidenceFolder, `kaynak-${width}.txt`), data, flag);
      }
      await rolePanel.getByRole("button", { name: "Kadro ve mekânları düzenle", exact: true }).click();
      const scenes = rolePanel.getByRole("region", { name: "Kadro ve mekân düzenleme", exact: true });
      const heading = scenes.getByRole("heading", { name: "Kadro ve mekân düzenleme", exact: true });
      await heading.waitFor();
      assert.equal(await heading.evaluate(item=>item===document.activeElement),true);
      const reviewEdit = scenes.getByRole("button",{name:"Düzenlenen kadroyu incele",exact:true});
      const downloadEdit = scenes.getByRole("button",{name:"Düzenlenen kadro kaynağını indir",exact:true});
      const editableActor = scenes.getByLabel("Düzenlenecek karakter",{exact:true});
      const editableRoom = scenes.getByLabel("Düzenlenecek mekân",{exact:true});
      const actorName = scenes.getByLabel("Karakterin yeni adı",{exact:true});
      const actorRoom = scenes.getByLabel("Karakterin mekânı",{exact:true});
      const roomName = scenes.getByLabel("Mekânın yeni adı",{exact:true});
      const roomLayout = scenes.getByLabel("Mekânın 3B düzeni",{exact:true});
      const hook = scenes.getByLabel("Mekânda geçen olay",{exact:true});
      assert.equal(await accepted.count(),0);
      await reviewEdit.click();
      await scenes.getByRole("alert").getByText(/bir karakteri veya mekânı değiştir/u).waitFor();
      await actorName.fill(candidate.characters[1].name);
      await reviewEdit.click();
      await scenes.getByRole("alert").getByText(/birbirinden farklı|yinelenen karakter adı/u).waitFor();
      assert.equal(await downloadEdit.count(),0);
      await actorName.fill("Nisan Gecegözcüsü");
      await actorRoom.selectOption("giris");
      await editableActor.selectOption(roles.at(-1).kimlik);
      await actorName.fill("Bora Işıkçizgisi");
      await editableRoom.selectOption("giris");
      await roomName.fill("Saat çatısı");
      await roomLayout.selectOption("roof");
      await hook.fill("Çatıda saatin sesini dinlerler.");
      const impact = scenes.getByRole("region",{name:"Kadro ve mekân değişikliklerinin etkisi",exact:true});
      await impact.getByText("2 mekân etkileniyor · 1 karakter taşınıyor · 1 3B düzen değişiyor.",{exact:true}).waitFor();
      await impact.getByText("3B düzen: Giriş → Çatı",{exact:true}).waitFor();
      await impact.getByText("Gelen: Nisan Gecegözcüsü ← Bakım atölyesi",{exact:true}).waitFor();
      const saveRevision=scenes.getByRole("button",{name:"Düzenleme taslağını kaydet",exact:true});
      const [copyRevisionDraft]=await Promise.all([page.waitForEvent("download"),saveRevision.click()]);
      const portableDraft=await readFile(await copyRevisionDraft.path());
      assert.equal(copyRevisionDraft.suggestedFilename(),"aura-kadro-duzenlemesi.json");
      assert.deepEqual(JSON.parse(portableDraft),{
        surum:1,kaynak_kadro_sha256:sha(draftData),rol_sha256:sha(approvedRoles),
        karakterler:[
          {kimlik:"rol-1",ad:"Nisan Gecegözcüsü",mekan:"giris"},
          {kimlik:roles.at(-1).kimlik,ad:"Bora Işıkçizgisi",mekan:"giris"},
        ],
        mekanlar:[{kimlik:"giris",ad:"Saat çatısı",duzen:"roof",olay:"Çatıda saatin sesini dinlerler."}],
      });
      await scenes.getByRole("button",{name:"Düzenlemeyi kapat",exact:true}).click();
      await scenes.waitFor({state:"detached"});
      await rolePanel.getByRole("button",{name:"Kadro ve mekânları düzenle",exact:true}).click();
      await impact.getByText("0 mekân etkileniyor · 0 karakter taşınıyor · 0 3B düzen değişiyor.",{exact:true}).waitFor();
      const draftInput=scenes.getByLabel("Yerel kadro düzenlemesi dosyası",{exact:true});
      await draftInput.setInputFiles(file({...JSON.parse(portableDraft),kaynak_kadro_sha256:"0".repeat(64)}));
      await scenes.getByRole("alert").getByText(/açık kadro ve incelenen rollerle eşleşmiyor/u).waitFor();
      assert.equal(await downloadEdit.count(),0);
      await draftInput.setInputFiles({name:"aura-kadro-duzenlemesi.json",buffer:portableDraft,mimeType:"application/json"});
      await scenes.getByRole("status").getByText(/Düzenleme taslağı açıldı/u).waitFor();
      await impact.getByText("3B düzen: Giriş → Çatı",{exact:true}).waitFor();
      assert.equal(await downloadEdit.count(),0);
      await impact.getByRole("button",{name:"Nisan Gecegözcüsü · rol-1 karakterini düzenle",exact:true}).last().click();
      assert.equal(await editableActor.inputValue(),"rol-1");
      assert.equal(await editableActor.evaluate(item=>item===document.activeElement),true);
      const originalEntryCount=candidate.characters.filter(actor=>actor.location==="giris").length;
      const originalWorkCount=rolesCount-originalEntryCount;
      await scenes.getByText(`Kaynaktaki mekâna dönerse Saat çatısı: ${originalEntryCount+1} → ${originalEntryCount}, Bakım atölyesi: ${originalWorkCount-1} → ${originalWorkCount} karakter.`,{exact:true}).waitFor();
      await scenes.getByRole("button",{name:"Karakterin mekânı · Kaynaktaki değere dön",exact:true}).click();
      assert.equal(await actorRoom.inputValue(),"atolye");
      assert.equal(await actorRoom.evaluate(item=>item===document.activeElement),true);
      assert.equal(await actorName.inputValue(),"Nisan Gecegözcüsü");
      await impact.getByText("3B düzen: Giriş → Çatı",{exact:true}).waitFor();
      await impact.getByText("2 mekân etkileniyor · 0 karakter taşınıyor · 1 3B düzen değişiyor.",{exact:true}).waitFor();
      await actorRoom.selectOption("giris");
      await impact.getByRole("button",{name:"Saat çatısı · giris mekânını düzenle",exact:true}).click();
      assert.equal(await editableRoom.inputValue(),"giris");
      assert.equal(await editableRoom.evaluate(item=>item===document.activeElement),true);
      await reviewEdit.click();
      const editedResult=scenes.getByRole("region",{name:"İncelenen yeni kadro kaynağı",exact:true});
      await editedResult.waitFor();
      const truncated = portableDraft.subarray(0, portableDraft.length - 4);
      await draftInput.setInputFiles({name:"eksik-taslak.json",buffer:truncated,mimeType:"application/json"});
      await scenes.getByRole("alert").waitFor();
      assert.equal(await downloadEdit.count(),0);
      assert.equal(await actorName.inputValue(),"Nisan Gecegözcüsü");
      assert.equal(await actorRoom.inputValue(),"giris");
      assert.equal(await roomName.inputValue(),"Saat çatısı");
      assert.equal(await hook.inputValue(),"Çatıda saatin sesini dinlerler.");
      await impact.getByText("3B düzen: Giriş → Çatı",{exact:true}).waitFor();
      await reviewEdit.click();
      await editedResult.waitFor();
      await scenes.getByRole("button",{name:"3B düzen · Kaynaktaki değere dön",exact:true}).click();
      assert.equal(await roomLayout.inputValue(),"entry");
      assert.equal(await roomLayout.evaluate(item=>item===document.activeElement),true);
      assert.equal(await roomName.inputValue(),"Saat çatısı");
      assert.equal(await hook.inputValue(),"Çatıda saatin sesini dinlerler.");
      assert.equal(await actorRoom.inputValue(),"giris");
      assert.equal(await downloadEdit.count(),0);
      await roomLayout.selectOption("roof");
      await reviewEdit.click();
      await editedResult.waitFor();
      assert.equal(await editedResult.evaluate(item=>item===document.activeElement),true);
      const [copyRevision]=await Promise.all([page.waitForEvent("download"),downloadEdit.click()]);
      const changedDraft=await readFile(await copyRevision.path());
      assert.equal(copyRevision.suggestedFilename(),"duzenlenen-kadro-kaynagi.json");
      assert.notEqual(sha(changedDraft),sha(draftData));
      const planned=structuredClone(candidate);
      Object.assign(planned.characters[0],{name:"Nisan Gecegözcüsü",location:"giris"});
      Object.assign(planned.characters.at(-1),{name:"Bora Işıkçizgisi"});
      Object.assign(planned.locations[1],{label:"Saat çatısı",kind:"roof",hook:"Çatıda saatin sesini dinlerler."});
      assert.deepEqual(JSON.parse(changedDraft),planned);
      assert.equal(await editedResult.getByText(sha(changedDraft),{exact:true}).count(),1);
      assert.equal(await editedResult.getByText(sha(approvedRoles),{exact:true}).count(),1);
      if (evidenceFolder) {
        await writeFile(join(evidenceFolder,`duzenlenen-kadro-${width}.json`),changedDraft,{flag:"wx"});
        await writeFile(join(evidenceFolder,`kadroyu-surdur-${width}.json`),portableDraft,{flag:"wx"});
        if (!useExact) {
          await writeFile(join(evidenceFolder,`kadro-${width}.json`),downloaded,{flag:"wx"});
          await writeFile(join(evidenceFolder,`roller-${width}.json`),approvedRoles,{flag:"wx"});
          await writeFile(join(evidenceFolder,`kaynak-${width}.txt`),data,{flag:"wx"});
        }
      }
      console.log(`PASS ${width}: exact ${rolesCount}-actor revision ${sha(changedDraft)}, moves actor, renames last role, changes entry to roof`);
      const scopedResults=[];
      if (process.env.AURA_ROLE_SCENE_WITNESS) {
        const rawWitness=await readFile(process.env.AURA_ROLE_SCENE_WITNESS);
        const shown=JSON.parse(rawWitness);
        assert.equal(shown.onceki.kadro_sha256,sha(draftData));
        assert.equal(shown.sonraki.kadro_sha256,sha(changedDraft));
        assert.deepEqual(shown.karakterler.map(actor=>actor.kimlik),["rol-1",roles.at(-1).kimlik]);
        const pane=scenes.getByRole("region",{name:"Önceki ve yeni Godot sahnesini doğrula",exact:true});
        const approval=pane.getByLabel("Komuttan kaydedilen tanık izi",{exact:true});
        const witnessSource=pane.getByLabel("Yerel Godot sahne tanığı",{exact:true});
        const inspect=pane.getByRole("button",{name:"Godot sahne tanığını karşılaştır",exact:true});
        const actor=pane.getByLabel("İncelenecek tanık karakteri",{exact:true});
        const original=pane.getByRole("region",{name:"Önceki Godot sahnesi",exact:true});
        const current=pane.getByRole("region",{name:"Yeni Godot sahnesi",exact:true});
        assert.equal(await inspect.isDisabled(),true);
        await pane.getByText("Yerel komut ve gerekli dosyalar",{exact:true}).click();
        await pane.getByText(/--onceki-kaynak-onayi /u).waitFor();
        await witnessSource.setInputFiles({name:"aura-sahne-tanigi.json",buffer:rawWitness,mimeType:"application/json"});
        assert.equal(await inspect.isDisabled(),true);
        await approval.fill("f".repeat(64));
        await inspect.click();
        await pane.getByRole("alert").getByText(/tanık izi seçilen dosyayla eşleşmiyor/u).waitFor();
        assert.equal(await actor.count(),0);
        await approval.fill(sha(rawWitness));
        await inspect.click();
        await pane.getByRole("status").getByText("2 seçili karakter iki ayrı kadro ve Godot teslimiyle eşleşti.",{exact:true}).waitFor();
        assert.equal(await actor.inputValue(),"rol-1");
        assert.equal(await actor.evaluate(node=>node===document.activeElement),true);
        await original.getByText("p0001-atolye",{exact:true}).waitFor();
        await current.getByText("p0001-giris",{exact:true}).waitFor();
        await current.getByText(/Nisan Gecegözcüsü.*Çatı/u).waitFor();
        await pane.getByText("Karakter farklı bir mekâna taşındı.",{exact:true}).waitFor();
        await actor.selectOption(roles.at(-1).kimlik);
        await current.getByText(/Bora Işıkçizgisi.*Çatı/u).waitFor();
        await original.getByText(/Giriş kapısı.*Giriş/u).waitFor();
        assert.equal(await current.evaluate(node=>node.scrollWidth>node.clientWidth+2),false);
        if(process.env.AURA_ROLE_SCENE_WITNESS_EXTRA) {
          const second=await readFile(process.env.AURA_ROLE_SCENE_WITNESS_EXTRA);
          await witnessSource.setInputFiles({name:"ek-sahne-tanigi.json",buffer:second,mimeType:"application/json"});
          // Pending or denied additional input must not erase the existing proof.
          await current.getByText(/Bora Işıkçizgisi.*Çatı/u).waitFor();
          await inspect.click();
          await pane.getByRole("alert").getByText(/tanık izi seçilen dosyayla eşleşmiyor/u).waitFor();
          assert.equal(await actor.inputValue(),roles.at(-1).kimlik);
          await approval.fill(sha(second));
          await inspect.click();
          await pane.getByRole("status").getByText("3 seçili karakter iki ayrı kadro ve Godot teslimiyle eşleşti.",{exact:true}).waitFor();
          assert.deepEqual(await actor.locator("option").evaluateAll(rows=>rows.map(row=>row.value)),["rol-1","rol-2",roles.at(-1).kimlik]);
          await actor.selectOption("rol-2");
          await current.getByText(/Görevli 2.*Atölye/u).waitFor();
          await inspect.click();
          await pane.getByRole("alert").getByText(/zaten karşılaştırmaya eklendi/u).waitFor();
          assert.equal(await actor.inputValue(),"rol-2");
          await pane.getByText("Eklenen tanık dosyaları (2)",{exact:true}).click();
          await pane.getByRole("button",{name:"2. tanığı çıkar",exact:true}).click();
          await pane.getByRole("status").getByText("2 seçili karakter iki ayrı kadro ve Godot teslimiyle eşleşti.",{exact:true}).waitFor();
          assert.equal(await actor.inputValue(),"rol-1");
          assert.deepEqual(await actor.locator("option").evaluateAll(rows=>rows.map(row=>row.value)),["rol-1",roles.at(-1).kimlik]);
        }
        if(evidenceFolder&&process.env.AURA_WITNESS_SCREENSHOT==="1")await page.screenshot({path:join(evidenceFolder,`godot-tanigi-${width}.png`),timeout:30000});
        scopedResults.push(pane);
        console.log(`PASS ${width}: exact actual native witness ${sha(rawWitness)}; stable character selection`);
      }
      if (process.env.AURA_ROLE_ROUTE_AUDIT) {
        const [rawReport,oldRoute]=await Promise.all([
          readFile(process.env.AURA_ROLE_ROUTE_AUDIT),readFile(process.env.AURA_ROLE_PRIOR_ROUTE),
        ]);
        const report=JSON.parse(rawReport);
        assert.equal(report.onceki.kadro_sha256,sha(draftData));
        assert.equal(report.sonraki.kadro_sha256,sha(changedDraft));
        assert.equal(report.rota_sha256,sha(oldRoute));
        const pane=scenes.getByRole("region",{name:"Önceki rotanın yeni kadroya etkisi",exact:true});
        const picker=pane.getByLabel("Önceki onaylı rota dosyası",{exact:true});
        const input=pane.getByLabel("Yerel rota etki raporu",{exact:true});
        const expected=pane.getByLabel("Komuttan kaydedilen rota raporu izi",{exact:true});
        const inspect=pane.getByRole("button",{name:"Eski rotanın etkisini karşılaştır",exact:true});
        const results=pane.getByRole("region",{name:"Önceki rotanın doğrulanan bulguları",exact:true});
        assert.equal(await inspect.isDisabled(),true);
        await pane.getByText("Rota etki raporunu hazırlayan yerel komut",{exact:true}).click();
        await pane.getByText(/--rota-onayi ONCEKI_ROTA_IZI/u).waitFor();
        await input.setInputFiles({name:"rota-etki-raporu.json",buffer:rawReport,mimeType:"application/json"});
        assert.equal(await inspect.isDisabled(),true);
        const foreign=JSON.parse(oldRoute);
        foreign.baglantilar[0].cikis.ad="Başka eşik";
        await picker.setInputFiles(file(foreign));
        await expected.fill(sha(rawReport));
        await inspect.click();
        await pane.getByRole("alert").getByText(/önceki rota dosyası raporun kesin iziyle eşleşmiyor/u).waitFor();
        assert.equal(await results.count(),0);
        await picker.setInputFiles({name:"onceki-rota.json",buffer:oldRoute,mimeType:"application/json"});
        await expected.fill("a".repeat(64));
        await inspect.click();
        await pane.getByRole("alert").getByText(/rapor izi seçilen dosyayla eşleşmiyor/u).waitFor();
        assert.equal(await results.count(),0);
        await expected.fill(sha(rawReport));
        await inspect.click();
        const header=results.getByRole("heading",{name:"Önceki rotanın doğrulanan bulguları",exact:true});
        await header.waitFor();
        assert.equal(await header.evaluate(node=>document.activeElement===node),true);
        const originalPlan=JSON.parse(oldRoute);
        const clueScenario=originalPlan.surum===3;
        const diamondScenario=originalPlan.surum===7;
        await results.getByText(diamondScenario?"4 geçit · Sürüm 7 · Kesin kaynaklar eşleşti.":clueScenario?"2 geçit · Sürüm 3 · Kesin kaynaklar eşleşti.":"1 geçit · Sürüm 1 · Kesin kaynaklar eşleşti.",{exact:true}).waitFor();
        await results.getByText(/Oyuncu artık önceki başlangıç diliminde değil./u).waitFor();
        if(clueScenario||diamondScenario)await results.getByText(/Önceki bir varışta aynı oyuncu zaten yer alıyor/u).waitFor();
        const out=results.getByRole("region",{name:"Önceki çıkış işareti",exact:true}).first();
        const targets=results.getByRole("region",{name:"Önceki varış işareti",exact:true});
        await out.locator("p").filter({hasText:"Önceki kesin dilim:"}).getByText("p0001-atolye",{exact:true}).waitFor();
        await out.getByText("Mekân diliminin kadrosu değişti",{exact:true}).waitFor();
        if(diamondScenario)await results.getByLabel("Bulguları gösterilecek geçit",{exact:true}).selectOption(originalPlan.yol.secimler[1]);
        const target=targets.first();
        await target.locator("p").filter({hasText:"Önceki kesin dilim:"}).getByText("p0002-giris",{exact:true}).waitFor();
        await target.getByText("3B düzen: Giriş → Çatı",{exact:true}).waitFor();
        await target.getByText("3B düzen değişti",{exact:true}).waitFor();
        await results.getByText(/Yeni rota, konum, zeminin yürünebilirliği veya çalıştırma onayı verilmedi/u).waitFor();
        for(const box of [out,target])assert.equal(await box.evaluate(node=>node.scrollWidth>node.clientWidth+2),false);
        assert.equal(await pane.getByRole("button",{name:/indir|başlat/i}).count(),0);
        if(process.env.AURA_ROLE_ROUTE_CORRECTION_NOTE) {
          const correctionTitle=diamondScenario?"Yeni ayrım rotası için düzeltme notu":clueScenario?"Yeni ipuçlu rota için düzeltme notu":"Yeni geçit için düzeltme notu";
          const note=pane.getByRole("region",{name:correctionTitle,exact:true});
          const prepare=note.getByRole("button",{name:correctionTitle+" hazırla",exact:true});
          const saveNote=note.getByRole("button",{name:diamondScenario?"Ayrım düzeltme notunu indir":clueScenario?"İpuçlu rota düzeltme notunu indir":"Geçit düzeltme notunu indir",exact:true});
          assert.equal(await saveNote.count(),0);
          await prepare.click();
          const focus=note.getByRole("heading",{name:"Düzeltme notu hazır, üretim onayı değil",exact:true});
          await focus.waitFor();
          assert.equal(await focus.evaluate(node=>document.activeElement===node),true);
          const [asset]=await Promise.all([page.waitForEvent("download"),saveNote.click()]);
          assert.equal(asset.suggestedFilename(),diamondScenario?"aura-ayrim-duzeltme-notu.json":clueScenario?"aura-ipuclu-rota-duzeltme-notu.json":"aura-rota-duzeltme-notu.json");
          const bytes=await readFile(await asset.path());
          const noteBody=JSON.parse(bytes);
          assert.equal(noteBody.onceki_rota_sha256,sha(oldRoute));
          assert.equal(noteBody.rapor_sha256,sha(rawReport));
          assert.equal(noteBody.sonraki_teslim_sha256,report.sonraki.teslim_sha256);
          assert.equal(noteBody.sonraki_kadro_sha256,sha(changedDraft));
          assert.equal(noteBody.yeni_oyuncu_dilimi,"p0001-giris");
          if(diamondScenario) {
            assert.deepEqual(noteBody.onceki_gecitler,originalPlan.baglantilar);
            assert.deepEqual(noteBody.onceki_duraklar,originalPlan.ipuclari);
            assert.equal(noteBody.oyuncu,"rol-1");
            assert.equal(noteBody.sonraki_dizin_sha256,report.sonraki.dizin_sha256);
          } else if(clueScenario) {
            assert.deepEqual(noteBody.onceki_gecitler,JSON.parse(oldRoute).baglantilar);
            assert.deepEqual(noteBody.onceki_ipuclari,JSON.parse(oldRoute).ipuclari);
            assert.equal(noteBody.oyuncu,"rol-1");
            assert.equal(noteBody.sonraki_dizin_sha256,report.sonraki.dizin_sha256);
          } else {
            assert.equal(noteBody.onceki_gecit.cikis.sahne,"p0001-atolye");
            assert.equal(Object.hasOwn(noteBody,"oyuncu"),false);
          }
          assert.equal(Object.hasOwn(noteBody,"baglantilar"),false);
          assert.equal(Object.hasOwn(noteBody,"tasima"),false);
          assert.equal(await note.locator("[data-story-correction-digest]").textContent(),sha(bytes));
          await writeFile(join(evidenceFolder,`${diamondScenario?"ayrim-":clueScenario?"ipuclu-":""}duzeltme-notu-${width}.json`),bytes,{flag:"wx"});
          console.log(`PASS ${width}: exact audit-only correction note ${sha(bytes)}, no route content inherited`);
        }
        scopedResults.push(pane);
        console.log(`PASS ${width}: exact prior/revised native route impact ${sha(rawReport)}; old approval untouched`);
      }
      if(scopedResults.length) {
        await actorName.fill("Taslak değişti");
        for(const pane of scopedResults) await pane.waitFor({state:"detached"});
        assert.equal(await downloadEdit.count(),0);
      }
      await scenes.getByRole("button",{name:"Düzenlemeyi kapat",exact:true}).click();
      await scenes.waitFor({state:"detached"});
      await page.waitForFunction(()=>document.activeElement?.textContent==="Kadro ve mekânları düzenle");
      const changed = structuredClone(candidate);
      changed.characters[1].role = "Başka görev";
      await adoptInput.setInputFiles(file(changed));
      await rolePanel.getByRole("alert").getByText("Karakter sırası, rolü veya amacı incelenen dosyadan farklı.").waitFor();
      assert.equal(await accepted.count(), 0);
      await adoptInput.setInputFiles(file({ ...candidate, premise: "Farklı kent." }));
      await rolePanel.getByRole("alert").getByText("Kadro taslağı incelenen kısa öykü konusunu değiştirmiş.").waitFor();
      if(adoptionReceipt&&useExact) {
        const invoke=(target,flags)=>promisify(execFile)(process.env.AURA_TEST_PYTHON||"python",
          ["-B",join(repo,"core/scripts/story_narrative_ollama.py"),"--oyku",source,"--plan",target,
           "--model","test-roles:local","--port",String(api.address().port),...flags],{timeout:10_000});
        roleRevisions.push(await inspectRoleCorrection({page,panel:rolePanel,width,original:approvedRoles,brief:data,scratch,
           persist:evidenceFolder,originalAdoption:adoptionReceipt,oldDraft:draftData,oldRole:approved,invoke,events}));
      }
      await rolePanel.getByRole("button", { name: "Rol seçimini kaldır" }).click();
      assert.equal(await adoptInput.count(), 0);
      if (useExact) {
        await wanted.fill("38");
        assert.equal(await list.count(), 0);
        assert.equal(await chosen.count(), 0);
        await proposed.setInputFiles({ name: "rol-onerisi.json", buffer: raw, mimeType: "application/json" });
        await rolePanel.getByRole("alert").getByText("İstenen 38 rol ile dosyadaki 37 rol eşleşmiyor. Roller seçilmedi.").waitFor();
        await wanted.fill("37");
      }
      await proposed.setInputFiles(file({ ...value, onerilen_sayi: rolesCount+1 }));
      await rolePanel.getByRole("alert").getByText("Önerilen sayı tam rol listesiyle eşleşmiyor.").waitFor();
      assert.equal(await list.count(), 0);
      await proposed.setInputFiles(file({ ...value, kaynak_sha256: "0".repeat(64) }));
      await rolePanel.getByRole("alert").getByText("Bu rol önerisi seçili öykü başlangıcına ait değil.").waitFor();
      await brief.fill(story + " Eski harita yeniden açılıyor.");
      await rolePanel.waitFor({ state: "detached" });
      assert.equal(await save.isDisabled(), true);
      await suggest.uncheck();
      assert.equal(await count.inputValue(), "10");
      assert.deepEqual(violations, []);
      console.log(`PASS ${width}: exact brief → local role proposal → separately reviewed draft, all ${rolesCount} roles kept. No implicit Blender or upload.`);
    } finally { await page.close(); }
  }
  assert.ok((await readdir(scratch)).every(name => /\.(json|txt)$/.test(name)));
  if(useHandoff) {
    assert.equal(handoffHashes.length,2);
    assert.deepEqual(handoffHashes[0],handoffHashes[1]);
    if(single) {
      assert.equal(singleRevisions.length,2);
      assert.deepEqual(singleRevisions[0],singleRevisions[1]);
    } else if(useExact) {
      assert.equal(roleRevisions.length,2);
      assert.deepEqual(roleRevisions[0],roleRevisions[1]);
    }
    console.log(`EXACT BROWSER HANDOFF ${useExact?rolesCount:"auto"}: ${handoffHashes[0].join(" ")}`);
  }
} finally {
  await browser.close();
  api.closeAllConnections();
  await new Promise(resolve => api.close(resolve));
  await rm(scratch, { recursive: true, force: true });
}
