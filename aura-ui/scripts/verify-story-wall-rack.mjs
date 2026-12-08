/** Real Chromium authoring → exact, approved editor bytes for independent Blender and Godot checks. */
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
const asBuffer = record => Buffer.from(JSON.stringify(record));
const evidence = process.env.AURA_EVIDENCE_DIR;
const proofs = [];

try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true, forcedColors: width === 390 ? "active" : "none" });
    const violations = [];
    let watch = false;
    page.setDefaultTimeout(9_000);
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
    const panel = staging.getByRole("region", { name: "Atölye duvar rafı", exact: true });
    const opener = panel.getByRole("button", { name: "Duvar rafını aç", exact: true });
    const save = panel.getByRole("button", { name: "İncelenen raf planını indir" });
    assert.equal(await save.count(), 0, "source selection does not disclose the editor");
    await opener.click();
    const order = () => panel.locator("[data-rack-module]").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-rack-module")));
    const positions = () => panel.locator("[data-rack-bin]").evaluateAll(nodes => nodes.map(node => [node.getAttribute("data-rack-bin"), node.getAttribute("data-travel")]));
    const moveRight = panel.getByRole("button", { name: "1. raf bölmesi: sağa taşı", exact: true });
    const undo = panel.getByRole("button", { name: "Rafı geri al", exact: true });
    const redo = panel.getByRole("button", { name: "Rafı yinele", exact: true });
    const review = panel.getByRole("button", { name: "Raf planını incele" });
    const planFile = panel.getByLabel("Yerel raf planını aç");
    const planHash = panel.locator("[data-rack=plan]");
    const firstBin = panel.getByRole("slider", { name: "1. bölme kutusu (cm)", exact: true });
    const secondBin = panel.getByRole("slider", { name: "2. bölme kutusu (cm)", exact: true });
    const secondKind = panel.getByRole("combobox", { name: "2. raf bölmesi", exact: true });
    const panelWidth = panel.getByRole("slider", { name: "Raf genişliği (cm)", exact: true });
    assert.deepEqual(await order(), ["saklama", "dosya", "acik"]);
    assert.equal(await panel.getByRole("combobox", { name: "Rafın mekânı" }).locator("option").count(), 1);
    assert.equal(await panel.getByRole("button", { name: "1. raf bölmesi: kaldır" }).isDisabled(), true);
    await firstBin.fill("18");
    await moveRight.press("Enter");
    assert.deepEqual(await order(), ["dosya", "saklama", "acik"]);
    assert.equal(await secondKind.evaluate(el => document.activeElement === el), true, "keyboard follows moved module");
    await panel.getByText("Çekilir kutu 2. bölmeye taşındı.", { exact: true }).waitFor();
    assert.deepEqual(await positions(), [["2", "0"]], "ordering invalidates transient travel, including moved slots");
    await undo.click();
    assert.deepEqual(await order(), ["saklama", "dosya", "acik"]);
    await redo.click();
    assert.deepEqual(await order(), ["dosya", "saklama", "acik"]);
    await undo.click();
    await panelWidth.fill("180");
    assert.equal(await panel.locator("[data-rack=envelope]").getAttribute("width"), "180");
    await undo.click();
    await review.click();
    await planHash.waitFor();
    assert.equal(await panel.locator("[data-rack=story]").textContent(), sha(story));
    const hash = await planHash.textContent();
    await firstBin.fill("11");
    assert.equal(await planHash.textContent(), hash);
    assert.deepEqual(await positions(), [["1", "11"]]);
    const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
    assert.equal(download.suggestedFilename(), "oyku-duvar-rafi.json");
    const bytes = await readFile(await download.path());
    assert.equal(sha(bytes), hash);
    const plan = JSON.parse(bytes);
    assert.deepEqual(plan, { surum: 1, mekan: "atolye", raf: {
      id: "duzen", x_cm: -147, genislik_cm: 162, alt_cm: 130, renk: "petrol", moduller: ["saklama", "dosya", "acik"],
    } });

    await secondKind.selectOption("saklama");
    assert.equal(await save.isDisabled(), true);
    await firstBin.fill("18");
    await secondBin.press("ArrowRight");
    assert.deepEqual(await positions(), [["1", "18"], ["2", "1"]]);
    await panel.getByRole("button", { name: "3. raf bölmesi: kaldır", exact: true }).click();
    assert.deepEqual(await order(), ["saklama", "saklama"]);
    assert.deepEqual(await positions(), [["1", "0"], ["2", "0"]]);
    const finish = panel.getByRole("combobox", { name: "Raf yüzeyi", exact: true });
    await finish.selectOption("ceviz");
    await review.click();
    await planHash.waitFor();
    const twinHash = await planHash.textContent();
    const [twinsDownload] = await Promise.all([page.waitForEvent("download"), save.click()]);
    const twins = await readFile(await twinsDownload.path());
    assert.equal(sha(twins), twinHash);
    assert.deepEqual(JSON.parse(twins), { ...plan, raf: { ...plan.raf, renk: "ceviz", moduller: ["saklama", "saklama"] } });
    await panel.getByRole("button", { name: "Açık göz ekle", exact: true }).click();
    assert.deepEqual(await order(), ["saklama", "saklama", "acik"]);
    await panel.getByRole("combobox", { name: "1. raf bölmesi", exact: true }).selectOption("dosya");
    await secondKind.selectOption("acik");
    await panel.getByText("Önizleme ve üretim için en az bir çekilir kutu ekle.", { exact: true }).waitFor();
    assert.equal(await review.isDisabled(), true);
    await planFile.setInputFiles(file("raf.json", bytes));
    await panel.getByText("Raf planı açıldı. Kutular önizlemede kapalı.").waitFor();
    assert.deepEqual(await order(), ["saklama", "dosya", "acik"]);
    assert.equal(await save.isDisabled(), true);
    await planFile.setInputFiles(file("yanlis.json", asBuffer({ ...plan, mekan: "avlu" })));
    await panel.getByText("Duvar rafı seçilen öyküdeki bir atölyeye yerleşmeli.").waitFor();
    assert.equal(await panelWidth.inputValue(), "162");
    await planFile.setInputFiles(file("buyuk.json", Buffer.alloc(8193, 32)));
    await panel.getByText("Raf dosyası boş veya 8 KiB sınırını aşıyor.").waitFor();
    await review.click();
    await planHash.waitFor();
    assert.equal(await planHash.textContent(), hash);
    const bounds = await panel.evaluate(el => ({ width: el.clientWidth, content: el.scrollWidth }));
    assert.ok(bounds.content <= bounds.width + 2, JSON.stringify(bounds));

    const noWorkshop = Buffer.from(story.toString().replace('"kind": "workshop"', '"kind": "roof"'));
    await source.setInputFiles(file("son-seferin-isigi.json", noWorkshop));
    await opener.waitFor();
    assert.equal(await save.count(), 0, "source change must retire the previous approval");
    await opener.click();
    await panel.getByText("Bu öyküde duvar rafı yerleştirilebilecek bir atölye yok.").waitFor();
    assert.equal(await review.count(), 0);
    assert.deepEqual(violations, []);
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await writeFile(join(evidence, `raf-${width}.json`), bytes);
      await writeFile(join(evidence, `raf-iki-kutu-${width}.json`), twins);
    }
    proofs.push({ width, hash, twinHash, storyHash: sha(story) });
    await page.close();
  }
  assert.equal(proofs[0].hash, proofs[1].hash);
  assert.equal(proofs[0].twinHash, proofs[1].twinHash);
  console.log(JSON.stringify(proofs));
} finally {
  await browser.close();
}
