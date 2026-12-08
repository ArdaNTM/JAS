/** Browser hand-off proof with a downloaded, re-openable local staging receipt. */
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
const story = fileURLToPath(new URL("../../core/tests/fixtures/son-seferin-isigi.json", import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");
const evidence = process.env.AURA_EVIDENCE_DIR;
const verifyCuts = process.argv.includes("--kamera-kurgusu");
if (evidence) await mkdir(evidence, { recursive: true });

try {
  const proofs = [];
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
    page.setDefaultTimeout(8_000);
    const unexpected = [];
    let watch = false;
    page.on("pageerror", error => unexpected.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin.origin) { unexpected.push("external " + url.host); return route.abort(); }
      if (url.pathname === "/api/health") return route.fulfill({ json: { status: "ok" } });
      if (url.pathname.startsWith("/api/")) {
        if (watch && route.request().method() !== "GET") unexpected.push("Core write " + url.pathname);
        return route.fulfill({ status: 503, json: { detail: "local UI-only verification" } });
      }
      return route.continue();
    });

    await page.goto(origin.href);
    await page.getByRole("button", { name: "AURA kısayolları", exact: true }).click();
    const studio = page.getByRole("button", { name: "Görüntü stüdyosu", exact: true });
    if (!await studio.isVisible()) await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).click();
    await studio.click();
    const card = page.getByRole("region", { name: "Öykü mizansen atölyesi", exact: true });
    await card.getByRole("button", { name: "Mizansen atölyesini aç" }).click();
    watch = true;
    const source = card.getByLabel("Mizansen için öykü dosyası seç");
    await source.setInputFiles(story);
    await card.getByText("Bütün oyuncular kadrajda ve aralıklar en az 75 cm.").waitFor();
    assert.equal(await card.getByRole("img").count(), 2);

    const room = card.getByRole("combobox", { name: "Mizansen mekânı" });
    await room.selectOption("atolye");
    assert.equal(await card.locator("[data-stage-actor=duru]").count(), 0);
    await card.getByRole("button", { name: "Mizanseni geri al" }).click();
    assert.equal(await room.inputValue(), "avlu");

    const actor = card.getByRole("combobox", { name: "Düzenlenen oyuncu" });
    const x = card.getByRole("slider", { name: "Sağ / sol (cm)", exact: true });
    const initial = await x.inputValue();
    const positions = await actor.locator("option").evaluateAll(options => options.map(option => option.value));
    await actor.selectOption(positions[1]);
    await x.fill(initial);
    const review = card.getByRole("button", { name: "Mizanseni incele", exact: true });
    assert.equal(await review.isDisabled(), true);
    await card.getByRole("list", { name: "Yerleşim ve kadraj sorunları" }).getByText(/75 cm/).waitFor();
    await card.getByRole("button", { name: "Mizanseni geri al" }).click();
    assert.equal(await review.isEnabled(), true);

    assert.equal(await actor.inputValue(), positions[1], "same-room undo retains selected actor");
    await actor.selectOption(positions[0]);
    const angle = card.getByRole("slider", { name: "Bakış yönü (°)", exact: true });
    await angle.press("ArrowRight");
    assert.equal(await angle.inputValue(), "1");
    await review.click();
    const save = card.getByRole("button", { name: "İncelenen mizanseni indir" });
    await save.waitFor();
    const shownPlan = card.locator('[data-stage="plan"]');
    await shownPlan.waitFor();
    const planHash = await shownPlan.textContent();
    assert.equal(await card.locator('[data-stage="story"]').textContent(), sha(await readFile(story)));
    const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
    assert.equal(download.suggestedFilename(), "oyku-mizanseni.json");
    const bytes = await readFile(await download.path());
    assert.equal(sha(bytes), planHash);
    const plan = JSON.parse(bytes);
    assert.equal(plan.mekan, "avlu");
    assert.equal(plan.oyuncular[0].yon, 1);
    assert.equal(plan.oyuncular.length, positions.length);
    await angle.press("ArrowRight");
    assert.equal(await save.isDisabled(), true);

    const reopen = card.getByLabel("Mizansen taslağı seç");
    await reopen.setInputFiles({ name: "oyku-mizanseni.json", mimeType: "application/json", buffer: bytes });
    await card.getByText("Mizansen açıldı. Kadrajı ve aralıkları yeniden incele.").waitFor();
    assert.equal(await angle.inputValue(), "1");
    assert.equal(await save.isDisabled(), true);
    await review.click();
    await shownPlan.waitFor();
    assert.equal(await shownPlan.textContent(), planHash);
    let outputBytes = bytes;
    let outputHash = planHash;
    if (verifyCuts) {
      const field = card.getByRole("group", { name: "Kamera kurgusu", exact: true });
      const add = field.getByRole("button", { name: "Yeni kamera kesmesi ekle" });
      await add.click();
      const cut = field.getByRole("slider", { name: "Seçili kesmenin başlangıç karesi" });
      await cut.fill("73");
      const second = field.getByRole("button", { name: "2. çekim · kare 73" });
      assert.equal(await second.getAttribute("aria-pressed"), "true");
      const camX = card.getByRole("slider", { name: "Kamera sağ / sol (cm)", exact: true });
      await camX.fill("55");
      const scrub = field.getByRole("slider", { name: "Önizleme karesi" });
      assert.equal(await scrub.getAttribute("max"), "120");
      await scrub.fill("72");
      assert.equal(await camX.inputValue(), "0");
      await scrub.press("ArrowRight");
      assert.equal(await camX.inputValue(), "55");
      const depth = card.getByRole("slider", { name: "Kamera derinliği (cm)", exact: true });
      await depth.fill("-355");
      const lens = card.getByRole("slider", { name: "Dikey görüş açısı (°)", exact: true });
      await lens.fill("34");
      await field.getByRole("button", { name: "1. çekim · kare 1" }).click();
      assert.equal(await review.isDisabled(), true, "an offscreen invalid cut blocks receipt");
      await card.getByRole("list", { name: "Yerleşim ve kadraj sorunları" }).getByText(/2. çekim/).first().waitFor();
      await card.getByRole("button", { name: "Mizanseni geri al" }).click();
      await second.click();
      await depth.fill("-700");
      assert.equal(await review.isEnabled(), true);
      const insert = field.getByRole("button", { name: "Önizleme karesine kesme ekle" });
      await scrub.fill("24");
      assert.equal(await insert.isDisabled(), true);
      await scrub.fill("36");
      await insert.click();
      const middle = field.getByRole("button", { name: "2. çekim · kare 36" });
      const third = field.getByRole("button", { name: "3. çekim · kare 73" });
      assert.equal(await middle.getAttribute("aria-pressed"), "true");
      assert.equal(await camX.inputValue(), "0");
      assert.equal(await field.locator(".aura-stage-shot-list svg").count(), 3);
      await field.getByRole("button", { name: "Kamerayı sonraki çekimle değiştir" }).click();
      assert.equal(await camX.inputValue(), "55");
      await card.getByRole("button", { name: "Mizanseni geri al" }).click();
      assert.equal(await scrub.inputValue(), "36");
      assert.equal(await camX.inputValue(), "0");
      await card.getByRole("button", { name: "Mizanseni yinele" }).click();
      assert.equal(await camX.inputValue(), "55");
      await third.click();
      assert.equal(await camX.inputValue(), "0");
      await camX.fill("-35");
      await review.click();
      await shownPlan.waitFor();
      outputHash = await shownPlan.textContent();
      const [edited] = await Promise.all([page.waitForEvent("download"), save.click()]);
      outputBytes = await readFile(await edited.path());
      assert.equal(sha(outputBytes), outputHash);
      const exported = JSON.parse(outputBytes);
      assert.equal(exported.surum, 2);
      assert.deepEqual(exported.kesmeler.map(row => row.kare), [1, 36, 73]);
      assert.deepEqual(exported.kamera, exported.kesmeler[0].kamera);
      assert.equal(exported.kesmeler[1].kamera.x_cm, 55);
      assert.equal(exported.kesmeler[2].kamera.x_cm, -35);
      await field.getByRole("button", { name: "Seçili kesmeyi kaldır" }).click();
      await field.getByRole("button", { name: "Seçili kesmeyi kaldır" }).click();
      assert.equal(await scrub.count(), 0);
      assert.equal(await save.isDisabled(), true);
      await reopen.setInputFiles({ name: "oyku-mizanseni.json", mimeType: "application/json", buffer: outputBytes });
      await third.waitFor();
      assert.equal(await scrub.inputValue(), "1");
      assert.equal(await save.isDisabled(), true);
      await review.click();
      await shownPlan.waitFor();
      assert.equal(await shownPlan.textContent(), outputHash);
    }
    const dimensions = await card.evaluate(element => ({
      scroll: element.scrollWidth, visible: element.clientWidth, document: document.documentElement.scrollWidth,
    }));
    assert.ok(dimensions.scroll <= dimensions.visible + 1 && dimensions.document <= width + 1, JSON.stringify(dimensions));
    await card.getByRole("button", { name: "Mizansen atölyesini kapat" }).click();
    assert.equal(await card.getByRole("img").count(), 0);
    assert.deepEqual(unexpected, []);
    if (evidence) await writeFile(join(evidence, (verifyCuts ? "oyku-kamera-kurgusu-" : "oyku-mizanseni-") + width + ".json"), outputBytes);
    proofs.push({ width, planHash: outputHash, actors: plan.oyuncular.length, unexpected });
    await page.close();
  }
  assert.equal(proofs[0].planHash, proofs[1].planHash);
  console.log(JSON.stringify(proofs));
} finally {
  await browser.close();
}
