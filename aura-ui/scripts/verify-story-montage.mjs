import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a loopback local build.");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({ executablePath: process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath(),
  args: runtime?.args.filter(arg => !["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"].includes(arg)),
  headless: true });
const fixture = file => fileURLToPath(new URL("../../core/tests/fixtures/" + file, import.meta.url));
const story = fixture("son-seferin-isigi.json");
const threeShots = fixture("son-sefer-avlu-kesmeleri.json");
const sha = raw => createHash("sha256").update(raw).digest("hex");
const evidence = process.env.AURA_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });

try {
  const proofs = [];
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
    page.setDefaultTimeout(9_000);
    const unexpected = [];
    let track = false;
    await page.addInitScript(() => {
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
    });
    page.on("pageerror", error => unexpected.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin.origin) { unexpected.push("external " + url.host); return route.abort(); }
      if (url.pathname === "/api/health") return route.fulfill({ json: { status: "ok" } });
      if (url.pathname.startsWith("/api/")) {
        if (track && route.request().method() !== "GET") unexpected.push("Core write " + url.pathname);
        return route.fulfill({ status: 503, json: { detail: "local UI-only verification" } });
      }
      return route.continue();
    });
    await page.goto(origin.href);
    await page.getByRole("button", { name: "AURA kısayolları", exact: true }).click();
    const studio = page.getByRole("button", { name: "Görüntü stüdyosu", exact: true });
    if (!await studio.isVisible()) await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).click();
    await studio.click();

    const author = page.getByRole("region", { name: "Öykü mizansen atölyesi", exact: true });
    await author.getByRole("button", { name: "Mizansen atölyesini aç" }).click();
    track = true;
    await author.getByLabel("Mizansen için öykü dosyası seç").setInputFiles(story);
    const draftPicker = author.getByRole("combobox", { name: "Mizansen mekânı" });
    async function authorRoom(room, offset = 0) {
      if (await draftPicker.inputValue() !== room) await draftPicker.selectOption(room);
      if (offset) await author.getByRole("slider", { name: "Kamera sağ / sol (cm)", exact: true }).fill(String(offset));
      await author.getByRole("button", { name: "Mizanseni incele", exact: true }).click();
      await author.locator('[data-stage="plan"]').waitFor();
      const saved = page.waitForEvent("download");
      await author.getByRole("button", { name: "İncelenen mizanseni indir" }).click();
      return { name: room + ".json", mimeType: "application/json", buffer: await readFile(await (await saved).path()) };
    }
    const workshop = await authorRoom("atolye"), alternateWorkshop = await authorRoom("atolye", 20),
      roof = await authorRoom("cati");
    await author.getByRole("button", { name: "Mizansen atölyesini kapat" }).click();

    const card = page.getByRole("region", { name: "Öykü mekân kurgusu", exact: true });
    await card.getByRole("button", { name: "Mekân kurgusunu aç" }).click();
    await card.getByLabel("Kurgu için öykü dosyası seç").setInputFiles(story);
    const roomInput = card.getByLabel("Kurguda kullanılacak mizansenleri seç");
    await roomInput.setInputFiles(threeShots);
    const courtyardRow = card.locator('[data-montage-room="avlu"]');
    await courtyardRow.waitFor();
    assert.equal(await card.getByRole("button", { name: "Mekân kurgusunu incele" }).isDisabled(), true);
    await roomInput.setInputFiles([{ name: "same.json", mimeType: "application/json", buffer: await readFile(threeShots) }, workshop]);
    await card.getByText(/yalnızca bir kez/).waitFor();
    assert.equal(await card.locator("[data-montage-room]").count(), 1, "invalid batch cannot partly import");
    await roomInput.setInputFiles([workshop, roof]);
    const workshopRow = card.locator('[data-montage-room="atolye"]');
    const order = () => card.locator("[data-montage-room]").evaluateAll(rows => rows.map(row => row.dataset.montageRoom));
    await workshopRow.waitFor();
    await workshopRow.getByRole("button", { name: /öne al/ }).click();
    assert.deepEqual(await order(), ["atolye", "avlu", "cati"]);
    await card.getByRole("button", { name: "Kurgu değişikliğini geri al" }).click();
    assert.deepEqual(await order(), ["avlu", "atolye", "cati"]);
    await card.getByRole("button", { name: "Kurgu değişikliğini yinele" }).click();
    assert.deepEqual(await order(), ["atolye", "avlu", "cati"]);

    const replace = workshopRow.getByLabel(/yerine yeni mizansen seç/);
    await replace.setInputFiles(roof);
    await card.getByText("Yeni mizansen, değiştirdiğin mekâna ait olmalı.").waitFor();
    assert.deepEqual(await order(), ["atolye", "avlu", "cati"]);
    await replace.setInputFiles(alternateWorkshop);
    await card.getByText(/Mizansen yerinde değişti/).waitFor();
    assert.deepEqual(await order(), ["atolye", "avlu", "cati"]);

    const cursor = card.getByRole("slider", { name: "Kurgu önizleme karesi" });
    const text = card.locator("[data-montage-preview]");
    await cursor.fill("48");
    assert.match(await text.textContent(), /çekim 1 · yerel kare 48/);
    await cursor.press("ArrowRight");
    assert.match(await text.textContent(), /çekim 1 · yerel kare 1/);
    assert.equal(await courtyardRow.getByRole("button", { name: /kare/ }).getAttribute("aria-current"), "step");
    await cursor.fill("91");
    assert.match(await text.textContent(), /çekim 2 · yerel kare 43/);

    const review = card.getByRole("button", { name: "Mekân kurgusunu incele" });
    const save = card.getByRole("button", { name: "İncelenen mekân kurgusunu indir" });
    await review.click();
    const digest = card.locator('[data-montage="plan"]');
    await digest.waitFor();
    await cursor.fill("187");
    assert.match(await text.textContent(), /çekim 1 · yerel kare 1/);
    assert.equal(await save.isEnabled(), true, "preview never edits the receipt");
    const result = page.waitForEvent("download");
    await save.click();
    const artifact = await result;
    assert.equal(artifact.suggestedFilename(), "oyku-mekan-kurgusu.json");
    const raw = await readFile(await artifact.path());
    const hash = sha(raw);
    assert.equal(await digest.textContent(), hash);
    assert.equal(await card.locator('[data-montage="story"]').textContent(), sha(await readFile(story)));
    const document = JSON.parse(raw);
    assert.equal(document.surum, 3);
    assert.deepEqual(document.sahneler.map(part => [part.mekan, part.surum]), [["atolye", 1], ["avlu", 2], ["cati", 1]]);
    assert.equal(document.sahneler[0].kamera.x_cm, 20);

    await workshopRow.getByRole("button", { name: /kurgudan çıkar/ }).click();
    assert.equal(await save.isDisabled(), true);
    await card.getByLabel("Önceki mekân kurgusunu aç").setInputFiles({ name: "kurgu.json", mimeType: "application/json", buffer: raw });
    await workshopRow.waitFor();
    assert.equal(await cursor.inputValue(), "1");
    assert.equal(await save.isDisabled(), true);
    await review.click();
    await digest.waitFor();
    assert.equal(await digest.textContent(), hash);
    assert.deepEqual(unexpected, []);
    if (evidence) await writeFile(join(evidence, "oyku-mekan-kurgusu-" + width + ".json"), raw);
    proofs.push({ width, hash, chapters: document.sahneler.map(part => part.mekan), unexpected });
    await page.close();
  }
  assert.equal(proofs[0].hash, proofs[1].hash);
  console.log(JSON.stringify(proofs));
} finally {
  await browser.close();
}
