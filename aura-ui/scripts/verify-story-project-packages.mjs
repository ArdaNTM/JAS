/** Use the actual authorized native result; never send source or package data to Core. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only on the local build.");
const folder = process.env.AURA_REVIEWED_STORY_PROJECT;
if (!folder) throw Error("Provide verified files issued by story_cast_project.py.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const system = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const excluded = new Set(["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"]);
const browser = await chromium.launch({
  executablePath: process.env.AURA_BROWSER_EXECUTABLE || await system?.executablePath(),
  args: system?.args.filter(value => !excluded.has(value.split("=")[0])),
});
const sha = value => createHash("sha256").update(value).digest("hex");
const file = (name, buffer) => ({ name, buffer, mimeType: "application/json" });
const source = await readFile(join(folder, "proje-kaynagi-onayli.json"));
const index = await readFile(join(folder, "kadro-dizini.json"));
const files = await Promise.all((await readdir(folder)).filter(name => /^kadro-\d{4}\.json$/u.test(name)).sort()
  .map(async name => file(name, await readFile(join(folder, name)))));
const plan = JSON.parse(source);
const expected = JSON.parse(index);
assert.ok(plan.characters.length > 25 && files.length > 1, "Use a genuinely split native project.");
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
      const story = page.getByRole("region", { name: "Öykü ve karakter kadrosu", exact: true });
      await story.getByRole("button", { name: "Öykü taslağını aç", exact: true }).click();
      await story.getByText("Çok paketli proje kadrosunu incele", { exact: true }).click();
      review = true;
      const panel = story.getByRole("region", { name: "Çok paketli proje kadrosu", exact: true });
      const src = panel.getByLabel("Projenin onaylı kaynak dosyası", { exact: true });
      const catalog = panel.getByLabel("Projenin kadro dizini", { exact: true });
      const assets = panel.getByLabel("Projenin bütün inceleme paketleri", { exact: true });
      const verify = panel.getByRole("button", { name: "Proje paketlerini doğrula", exact: true });
      const download = panel.getByRole("button", { name: "İncelenen proje paketini indir", exact: true });
      assert.equal(await verify.isDisabled(), true);
      await src.setInputFiles(file("proje-kaynagi-onayli.json", source));
      await catalog.setInputFiles(file("kadro-dizini.json", index));
      await assets.setInputFiles(files.slice(1));
      await verify.click();
      await panel.getByRole("alert").getByText("Dizindeki paketlerin tamamını tek seçimde ekle.").waitFor();
      assert.equal(await download.count(), 0);

      await assets.setInputFiles([...files].reverse());
      await verify.click();
      await panel.getByText(`${plan.characters.length} karakter, ${plan.locations.length} mekân, ${files.length} ayrı inceleme paketi doğrulandı.`).waitFor();
      await panel.getByText(sha(source), { exact: true }).waitFor();
      await panel.getByText(sha(index), { exact: true }).waitFor();
      await panel.getByLabel("İncelenen paket", { exact: true }).selectOption(String(files.length - 1));
      const last = expected.paketler.at(-1), actor = plan.characters.at(-1);
      const names = panel.getByRole("list", { name: "Seçilen paketin karakterleri" });
      await names.getByText(actor.name, { exact: true }).waitFor();
      assert.equal(await names.getByRole("listitem").count(), last.karakter_sayisi);
      await panel.getByText(last.sha256, { exact: true }).waitFor();
      const [copy] = await Promise.all([page.waitForEvent("download"), download.click()]);
      assert.equal(copy.suggestedFilename(), last.dosya);
      assert.equal(sha(await readFile(await copy.path())), last.sha256);
      const forged = structuredClone(expected);
      forged.karakterler[0].varlik_sha256 = forged.karakterler[1].varlik_sha256;
      await catalog.setInputFiles(file("kadro-dizini.json", Buffer.from(JSON.stringify(forged))));
      assert.equal(await download.count(), 0);
      await verify.click();
      await panel.getByRole("alert").getByText("Proje kadrosunda kayıp, tekrar, farklı rol veya onaysız sıra var.").waitFor();
      assert.equal(await download.count(), 0);
      await catalog.setInputFiles(file("kadro-dizini.json", index));
      await assets.setInputFiles([file(files[0].name, Buffer.concat([files[0].buffer, Buffer.from(" ")])), ...files.slice(1)]);
      await verify.click();
      await panel.getByRole("alert").getByText(`${files[0].name}: paket değişmiş; yeniden incele.`).waitFor();
      await story.getByText("Çok paketli proje kadrosunu incele", { exact: true }).click();
      await panel.waitFor({ state: "detached" });
      await story.getByText("Çok paketli proje kadrosunu incele", { exact: true }).click();
      await verify.waitFor();
      assert.equal(await verify.isDisabled(), true);
      assert.equal(await download.count(), 0);
      await story.getByRole("button", { name: "Öykü taslağını kapat", exact: true }).click();
      assert.equal(await panel.count(), 0);
      assert.deepEqual(violations, []);
      console.log(`PASS ${width}: ${plan.characters.length} characters, exact file digest, no upload and no stale receipt.`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
