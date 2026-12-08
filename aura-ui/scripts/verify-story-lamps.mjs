/** Verify the local lamp workflow and hand off unmodified browser bytes for native build. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against a local review build.");
const native = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({ executablePath: process.env.AURA_BROWSER_EXECUTABLE || await native?.executablePath(),
  args: native?.args.filter(arg => !["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"].includes(arg)),
  headless: true });
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const story = await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json", import.meta.url));
const file = (name, buffer) => ({ name, buffer, mimeType: "application/json" });
const evidence = process.env.AURA_EVIDENCE_DIR;
const proofs = [];

try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
    const violations = [];
    let watch = false;
    page.setDefaultTimeout(8_000);
    page.on("pageerror", error => violations.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin.origin) { violations.push("external " + url.host); return route.abort(); }
      if (url.pathname === "/api/health") return route.fulfill({ json: { status: "ok" } });
      if (url.pathname.startsWith("/api/")) {
        if (watch && route.request().method() !== "GET") violations.push("Core write " + url.pathname);
        return route.fulfill({ status: 503, json: { detail: "local UI-only verification" } });
      }
      return route.continue();
    });

    await page.goto(origin.href);
    await page.getByRole("button", { name: "AURA kısayolları", exact: true }).click();
    const images = page.getByRole("button", { name: "Görüntü stüdyosu", exact: true });
    if (!await images.isVisible()) await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).click();
    await images.click();
    const staging = page.getByRole("region", { name: "Öykü mizansen atölyesi", exact: true });
    await staging.getByRole("button", { name: "Mizansen atölyesini aç" }).click();
    watch = true;
    const source = staging.getByLabel("Mizansen için öykü dosyası seç");
    await source.setInputFiles(file("son-seferin-isigi.json", story));
    const lamps = staging.getByRole("region", { name: "Öykü mekânı ışıkları", exact: true });
    await lamps.getByRole("button", { name: "Işık atölyesini aç" }).click();
    const room = lamps.getByRole("combobox", { name: "Işık düzenlenen mekân" });
    await room.selectOption("atolye");
    assert.equal(await lamps.locator("[data-lamp-keepout]").count(), 2);
    const add = lamps.getByRole("button", { name: "Ayaklı lamba ekle" });
    const review = lamps.getByRole("button", { name: "Işık planını incele" });
    const save = lamps.getByRole("button", { name: "İncelenen ışık planını indir" });
    const undo = lamps.getByRole("button", { name: "Işığı geri al" });
    const redo = lamps.getByRole("button", { name: "Işığı yinele" });
    const open = lamps.getByLabel("Yerel ışık planı aç");
    assert.equal(await review.isDisabled(), true);
    await add.press("Enter");
    await lamps.getByRole("slider", { name: "Işık gücü", exact: true }).fill("170");
    await lamps.getByRole("slider", { name: "Işık menzili (cm)", exact: true }).fill("380");
    await add.click();
    assert.equal(await lamps.locator("[data-lamp-position]").count(), 2);
    await lamps.getByRole("combobox", { name: "Işık rengi" }).selectOption("ayisigi");
    await lamps.getByRole("slider", { name: "Işık yüksekliği (cm)", exact: true }).fill("215");
    await lamps.getByRole("slider", { name: "Işık gücü", exact: true }).fill("115");
    await lamps.getByRole("slider", { name: "Işık menzili (cm)", exact: true }).fill("310");
    const x = lamps.getByRole("slider", { name: "Sağ / sol (cm)", exact: true });
    await x.fill("-193");
    await lamps.getByText("1. ve 2. lamba arasında en az 90 cm olmalı.").waitFor();
    assert.equal(await review.isDisabled(), true);
    await undo.click();
    assert.equal(await x.inputValue(), "153");
    await redo.click();
    assert.equal(await review.isDisabled(), true);
    await undo.click();

    await review.click();
    const hash = lamps.locator("[data-lamp=plan]");
    await hash.waitFor();
    const planHash = await hash.textContent();
    assert.equal(await lamps.locator("[data-lamp=story]").textContent(), sha(story));
    const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
    assert.equal(download.suggestedFilename(), "oyku-isik-plani.json");
    const bytes = await readFile(await download.path());
    assert.equal(sha(bytes), planHash);
    const plan = JSON.parse(bytes);
    assert.deepEqual(plan, { surum: 1, mekan: "atolye", lambalar: [
      { id: "lamba-1", x_cm: -193, y_cm: -63, yukseklik_cm: 190, renk: "kehribar", guc: 170, menzil_cm: 380 },
      { id: "lamba-2", x_cm: 153, y_cm: -38, yukseklik_cm: 215, renk: "ayisigi", guc: 115, menzil_cm: 310 },
    ] });

    const y = lamps.getByRole("slider", { name: "İleri / geri (cm)", exact: true });
    await y.fill("101");
    await lamps.getByText("2. lamba sabit bir mekân öğesine çok yakın.").waitFor();
    assert.equal(await review.isDisabled(), true);
    assert.equal(await save.isDisabled(), true);
    await lamps.getByRole("button", { name: "Seçili lambayı kaldır" }).press("Enter");
    assert.equal(await room.evaluate(e => e === document.activeElement), true);
    assert.equal(await lamps.locator("[data-lamp-position]").count(), 1);
    await open.setInputFiles(file("yukleme.json", Buffer.from(bytes.toString().replace('"surum": 1', '"surum": 1, "\\u0073urum": 1'))));
    await lamps.getByText("Dosyada yinelenen bir alan var.").waitFor();
    assert.equal(await lamps.locator("[data-lamp-position]").count(), 1);
    await open.setInputFiles(file("yukleme.json", bytes));
    await lamps.getByText("Işık planı açıldı. Yerel üretim yapılmadı.").waitFor();
    assert.equal(await save.isDisabled(), true);
    await review.click();
    await hash.waitFor();
    assert.equal(await hash.textContent(), planHash);
    await room.selectOption("cati");
    assert.equal(await lamps.locator("[data-lamp-position]").count(), 0);
    assert.equal(await save.isDisabled(), true);
    await undo.click();
    assert.equal(await lamps.locator("[data-lamp-position]").count(), 2);
    assert.equal(await save.isDisabled(), true);

    // Replacing a source resets the child editing session and download capability
    // even when a room identifier appears in both source files.
    await source.setInputFiles(file("ikinci-oyku.json", Buffer.from(story.toString().replace("Son Seferin Işığı", "Başka Bir Öykü"))));
    await staging.getByRole("heading", { name: "Başka Bir Öykü", exact: true }).waitFor();
    assert.equal(await save.count(), 0);
    await lamps.getByRole("button", { name: "Işık atölyesini aç" }).click();
    assert.equal(await lamps.locator("[data-lamp-position]").count(), 0);
    assert.deepEqual(violations, []);
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await writeFile(join(evidence, `isik-${width}.json`), bytes);
    }
    proofs.push({ width, planHash, storyHash: sha(story) });
    await page.close();
  }
  assert.equal(proofs[0].planHash, proofs[1].planHash);
  console.log(JSON.stringify(proofs));
} finally {
  await browser.close();
}
