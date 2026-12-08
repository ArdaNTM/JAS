/** Verify the editable bench workflow and hand off unmodified browser bytes for native build. */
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
    const panel = staging.getByRole("region", { name: "Atölye tezgâhı ve çekmeceler", exact: true });
    const opener = panel.getByRole("button", { name: "Tezgâh atölyesini aç", exact: true });
    await opener.click();
    assert.equal(await panel.getByRole("combobox", { name: "Tezgâhın mekânı" }).locator("option").count(), 1);
    const scale = panel.getByRole("slider", { name: "Tezgâh genişliği (cm)", exact: true });
    await scale.fill("130");
    const extent = panel.getByRole("slider", { name: "Çekmece açıklığı (cm)", exact: true });
    await extent.fill("28");
    const finish = panel.getByRole("combobox", { name: "Tezgâh yüzeyi" });
    await finish.selectOption("ceviz");
    const first = panel.getByRole("slider", { name: "1. çekmece önizlemesi (cm)", exact: true });
    const second = panel.getByRole("slider", { name: "2. çekmece önizlemesi (cm)", exact: true });
    const third = panel.getByRole("slider", { name: "3. çekmece önizlemesi (cm)", exact: true });
    await first.fill("28");
    await second.press("ArrowRight");
    await third.fill("14");
    const drawerPositions = () => panel.locator("[data-bench-drawer]").evaluateAll(el => el.map(node => node.getAttribute("data-travel")));
    assert.deepEqual(await drawerPositions(), ["28", "1", "14"]);
    const lightPicker = panel.getByLabel("Karşılaştırılacak ışık planı");
    const lamps = { surum: 1, mekan: "atolye", lambalar: [
      { id: "sol", x_cm: -193, y_cm: -63, yukseklik_cm: 190, renk: "kehribar", guc: 170, menzil_cm: 380 },
      { id: "sag", x_cm: 153, y_cm: -30, yukseklik_cm: 215, renk: "ayisigi", guc: 115, menzil_cm: 310 },
    ] };
    await lightPicker.setInputFiles(file("isiklar.json", Buffer.from(JSON.stringify(lamps))));
    await panel.getByText("Tam açık çekmece için yaklaşan lambalar: sag.").waitFor();
    assert.equal(await panel.locator('[data-bench-lamp="sag"]').getAttribute("data-conflict"), "true");
    const locationY = panel.getByRole("slider", { name: "Tezgâh derinlik konumu (cm)", exact: true });
    await locationY.fill("51");
    await panel.getByText("Açık çekmece alanında bu plandaki lambalarla çakışma yok.").waitFor();
    await locationY.fill("35");
    await panel.getByRole("button", { name: "Işık karşılaştırmasını kaldır" }).click();
    assert.equal(await panel.locator("[data-bench-lamp]").count(), 0);
    const review = panel.getByRole("button", { name: "Tezgâh planını incele" });
    const save = panel.getByRole("button", { name: "İncelenen tezgâh planını indir" });
    const undo = panel.getByRole("button", { name: "Tezgâhı geri al" });
    const redo = panel.getByRole("button", { name: "Tezgâhı yinele" });
    const open = panel.getByLabel("Yerel tezgâh planı aç");
    await review.click();
    const hash = panel.locator("[data-bench=plan]");
    await hash.waitFor();
    const planHash = await hash.textContent();
    assert.equal(await panel.locator("[data-bench=story]").textContent(), sha(story));
    await panel.getByRole("button", { name: "Önizlemede hepsini kapat" }).press("Enter");
    assert.deepEqual(await drawerPositions(), ["0", "0", "0"]);
    assert.equal(await hash.textContent(), planHash, "movement-only preview cannot change reviewed design");
    const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
    assert.equal(download.suggestedFilename(), "oyku-tezgahi.json");
    const bytes = await readFile(await download.path());
    assert.equal(sha(bytes), planHash);
    assert.deepEqual(JSON.parse(bytes), { surum: 1, mekan: "atolye", tezgah: {
      id: "onarim", x_cm: 110, y_cm: 35, genislik_cm: 130, cekmece_sayisi: 3, acilim_cm: 28, renk: "ceviz",
    } });
    await third.fill("10");
    await panel.getByRole("slider", { name: "Çekmece sayısı", exact: true }).fill("2");
    assert.deepEqual(await drawerPositions(), ["0", "0"]);
    assert.equal(await save.isDisabled(), true);
    await undo.click();
    assert.deepEqual(await drawerPositions(), ["0", "0", "0"], "undo restores design without latent playback");
    await redo.click();
    assert.deepEqual(await drawerPositions(), ["0", "0"]);
    await open.setInputFiles(file("tezgah.json", bytes));
    await panel.getByText("Yerel tezgâh açıldı. Önizleme konumları kapalı başladı.").waitFor();
    assert.deepEqual(await drawerPositions(), ["0", "0", "0"]);
    assert.equal(await save.isDisabled(), true);

    const otherRoom = Buffer.from(bytes.toString().replace('"atolye"', '"avlu"'));
    await open.setInputFiles(file("tezgah.json", otherRoom));
    await panel.getByText("Tezgâh seçilen öyküdeki bir atölyeye yerleşmeli.").waitFor();
    assert.equal(await scale.inputValue(), "130", "invalid import keeps last valid stage");
    await review.click();
    await hash.waitFor();
    assert.equal(await hash.textContent(), planHash, "reopen recomputes identical reviewed bytes");

    const noWorkshop = Buffer.from(story.toString().replace('"kind": "workshop"', '"kind": "roof"'));
    await source.setInputFiles(file("son-seferin-isigi.json", noWorkshop));
    await opener.waitFor();
    assert.equal(await save.count(), 0, "source change must retire the previous approval");
    await opener.click();
    await panel.getByText("Bu öyküde tezgâh yerleştirilebilecek bir atölye yok.").waitFor();
    assert.equal(await review.count(), 0);
    assert.deepEqual(violations, []);
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await writeFile(join(evidence, `tezgah-${width}.json`), bytes);
    }
    proofs.push({ width, planHash, storyHash: sha(story) });
    await page.close();
  }
  assert.equal(proofs[0].planHash, proofs[1].planHash);
  console.log(JSON.stringify(proofs));
} finally {
  await browser.close();
}
