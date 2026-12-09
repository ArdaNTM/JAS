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
const rolesCount = process.env.AURA_TEST_EXACT_ROLES === "1" ? 37 : 30;
const useExact = rolesCount === 37;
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
    id: role.kimlik, name: `Görevli ${i+1}`, location: i < 27 && (!useExact || i !== 1) ? "atolye" : "giris", prop: "tabletlite",
    palette: "mavi", height: 1.65, shoulders: .22, arms: .32,
  })),
};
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
      const start = events.length;
      await promisify(execFile)(process.env.AURA_TEST_PYTHON || "python",
        ["-B", join(repo, "core/scripts/story_narrative_ollama.py"), "--oyku", source, "--plan", output,
          "--model", "test-roles:local", "--port", String(api.address().port),
          ...roleFlag.trim().split(" "), "--kaynak-onayi", sha(data)], { timeout: 10_000 });
      assert.deepEqual(events.slice(start).map(x => x.path), ["/api/status", "/api/show", "/api/chat"]);
      assert.equal(events.at(-1).payload.messages.at(-1).content, story);
      assert.equal(events.at(-1).payload.tools, undefined);
      const roleSchema = events.at(-1).payload.format.properties;
      assert.deepEqual([roleSchema.roller.minItems, roleSchema.roller.maxItems], useExact ? [37, 37] : [1, 60]);
      const raw = await readFile(output);
      const value = JSON.parse(raw);
      assert.equal(value.kaynak_sha256, sha(data));
      if (useExact) {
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
      const before = events.length;
      await promisify(execFile)(process.env.AURA_TEST_PYTHON || "python",
        ["-B", join(repo, "core/scripts/story_narrative_ollama.py"), "--oyku", source, "--plan", draftPath,
          "--model", "test-roles:local", "--port", String(api.address().port),
          "--rol-plani", approved, "--rol-plani-onayi", sha(approvedRoles), "--kaynak-onayi", sha(data)], { timeout: 10_000 });
      assert.deepEqual(events.slice(before).map(x => x.path), ["/api/status", "/api/show", "/api/chat"]);
      const draftData = await readFile(draftPath);
      const candidate = JSON.parse(draftData);
      assert.equal(candidate.surum, 1);
      assert.deepEqual(candidate.characters.map(x => [x.id,x.role,x.goal]), roles.map(x => [x.kimlik,x.rol,x.amac]));
      await adoptInput.setInputFiles({ name: "taslak.json", buffer: draftData, mimeType: "application/json" });
      await rolePanel.getByText(`${rolesCount} karakter incelenen rol sırası, görev ve amaçla eşleşti.`).waitFor();
      const [downloadDraft] = await Promise.all([page.waitForEvent("download"), accepted.click()]);
      const downloaded = await readFile(await downloadDraft.path());
      assert.deepEqual(downloaded, draftData);
      if (evidenceFolder && useExact) {
        const flag = { flag: "wx" };
        await writeFile(join(evidenceFolder, `kadro-${width}.json`), downloaded, flag);
        await writeFile(join(evidenceFolder, `roller-${width}.json`), approvedRoles, flag);
        await writeFile(join(evidenceFolder, `kaynak-${width}.txt`), data, flag);
      }
      const changed = structuredClone(candidate);
      changed.characters[1].role = "Başka görev";
      await adoptInput.setInputFiles(file(changed));
      await rolePanel.getByRole("alert").getByText("Karakter sırası, rolü veya amacı incelenen dosyadan farklı.").waitFor();
      assert.equal(await accepted.count(), 0);
      await adoptInput.setInputFiles(file({ ...candidate, premise: "Farklı kent." }));
      await rolePanel.getByRole("alert").getByText("Kadro taslağı incelenen kısa öykü konusunu değiştirmiş.").waitFor();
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
} finally {
  await browser.close();
  api.closeAllConnections();
  await new Promise(resolve => api.close(resolve));
  await rm(scratch, { recursive: true, force: true });
}
