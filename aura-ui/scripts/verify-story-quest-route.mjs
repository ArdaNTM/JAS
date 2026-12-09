/** Test the production drawer and emit the exact bytes later consumed by Godot. */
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

const expected = {
  surum: 1, ad: "Son işaretlerin izi", adimlar: [
    { mekan: "avlu", hedef: "Duru ile ilk kaydı karşılaştır.", ipucu: "Panodaki üç kısa çizgi…", karakter: "duru" },
    { mekan: "atolye", hedef: "Atölyedeki çizimleri incele.", ipucu: "Eski defterdeki sıra terası gösteriyor.", karakter: null },
    { mekan: "cati", hedef: "Çatıdaki ışığa doğru ilerle.", ipucu: "Kayıt, gözlem noktasında sona eriyor.", karakter: null },
  ],
};

async function download(page, control) {
  const [value] = await Promise.all([page.waitForEvent("download"), control.click()]);
  assert.equal(value.suggestedFilename(), "oyku-gorev-rotasi.json");
  return readFile(await value.path());
}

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
        if (watch && route.request().method() !== "GET") violations.push("unexpected Core request " + url.pathname);
        return route.fulfill({ status: 503, json: { detail: "local UI-only verification" } });
      }
      return route.continue();
    });

    await page.goto(origin.href);
    await page.getByRole("button", { name: "AURA kısayolları", exact: true }).click();
    const images = page.getByRole("button", { name: "Görüntü stüdyosu", exact: true });
    if (!await images.isVisible()) await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).click();
    await images.click();
    const panel = page.getByRole("region", { name: "Öykü görev rotası", exact: true });
    const open = panel.getByRole("button", { name: "Görev rotasını aç", exact: true });
    const choose = panel.getByLabel("Rota için öykü dosyası seç");
    assert.equal(await choose.count(), 0, "panel starts closed");
    await open.click();
    watch = true;
    await choose.setInputFiles(file("son-seferin-isigi.json", story));
    const review = panel.getByRole("button", { name: "Görev rotasını incele", exact: true });
    const save = panel.getByRole("button", { name: "İncelenen rotayı indir", exact: true });
    const undo = panel.getByRole("button", { name: "Rotayı geri al", exact: true });
    const redo = panel.getByRole("button", { name: "Rotayı yinele", exact: true });
    const hash = panel.locator("[data-quest=plan]");
    const rooms = () => panel.locator("[data-quest-room]").evaluateAll(list => list.map(el => el.getAttribute("data-quest-room")));
    assert.equal(await review.isDisabled(), true);
    assert.deepEqual(await rooms(), ["avlu", "atolye"]);
    const firstActor = panel.getByRole("combobox", { name: "1. durak karakteri" });
    const firstRoom = panel.getByRole("combobox", { name: "1. durak mekânı" });
    assert.equal(await firstRoom.locator('option[value="atolye"]').count(), 0);
    await firstActor.selectOption("duru");
    await firstRoom.selectOption("cati");
    assert.equal(await firstActor.inputValue(), "");
    await panel.getByText("Önceki karakter bu mekâna ait olmadığı için çıkarıldı.", { exact: true }).waitFor();
    await undo.click();
    assert.equal(await firstActor.inputValue(), "duru");
    const title = panel.getByRole("textbox", { name: "Görev rotasının adı", exact: true });
    await title.fill(expected.ad);
    await panel.getByRole("button", { name: "Durak ekle", exact: true }).click();
    for (const [i, step] of expected.adimlar.entries()) {
      await panel.getByRole("textbox", { name: `${i + 1}. durak hedefi`, exact: true }).fill(step.hedef);
      await panel.getByRole("textbox", { name: `${i + 1}. durak ipucu`, exact: true }).fill(step.ipucu);
    }
    await panel.getByRole("button", { name: "1. durak: arkaya taşı", exact: true }).press("Enter");
    assert.deepEqual(await rooms(), ["atolye", "avlu", "cati"]);
    assert.equal(await panel.getByRole("combobox", { name: "2. durak mekânı" }).evaluate(el => el === document.activeElement), true);
    await undo.click();
    assert.deepEqual(await rooms(), ["avlu", "atolye", "cati"]);
    await redo.click();
    assert.deepEqual(await rooms(), ["atolye", "avlu", "cati"]);
    await undo.click();

    await review.click();
    await hash.waitFor();
    const originalHash = await hash.textContent();
    assert.equal(await panel.locator("[data-quest=story]").textContent(), sha(story));
    await panel.getByRole("button", { name: "Rotayı önizle", exact: true }).click();
    const next = panel.getByRole("button", { name: "Sonraki durağa geç", exact: true });
    const clue = panel.getByRole("button", { name: "İpucunu incele", exact: true });
    const clueText = panel.locator("[data-quest=clue]");
    const focused = locator => locator.evaluate(el => document.activeElement === el);
    for (const [i, step] of expected.adimlar.entries()) {
      const roll = i === 2 ? panel.getByRole("button", { name: "Önizlemeyi tamamla", exact: true }) : next;
      assert.equal(await clueText.count(), 0, "clue is not visible on arrival");
      assert.equal(await roll.isDisabled(), true);
      assert.equal(await focused(clue), true, "arrival points keyboard to the clue action");
      await clue.press("Enter");
      assert.equal(await roll.isDisabled(), false);
      assert.equal(await focused(roll), true, "examining clue points keyboard to progression");
      assert.match(await clueText.textContent(), /İpucu:/);
      assert.ok((await clueText.textContent()).includes(step.ipucu));
      await roll.press("Enter");
    }
    await panel.getByText("Rota önizlemesi tamamlandı.", { exact: true }).waitFor();
    assert.equal(await focused(panel.getByRole("button", { name: "Önizlemeyi yeniden başlat", exact: true })), true);
    assert.equal(await hash.textContent(), originalHash);
    const full = await download(page, save);
    assert.equal(sha(full), originalHash);
    assert.deepEqual(JSON.parse(full), expected);
    await panel.getByRole("button", { name: "Önizlemeyi yeniden başlat", exact: true }).click();
    assert.equal(await next.isDisabled(), true);
    await panel.getByRole("button", { name: "3. durak: çıkar", exact: true }).click();
    assert.equal(await clue.count(), 0, "editing closes the retired preview");
    assert.equal(await save.isDisabled(), true);
    await review.click();
    await hash.waitFor();
    const short = await download(page, save);
    assert.deepEqual(JSON.parse(short), { ...expected, adimlar: expected.adimlar.slice(0, 2) });
    const load = panel.getByLabel("Yerel görev rotasını aç");
    await load.setInputFiles(file("rota.json", full));
    await panel.getByText("Yerel rota açıldı. Önizleme başlangıç konumunda.", { exact: true }).waitFor();
    assert.deepEqual(await rooms(), ["avlu", "atolye", "cati"]);
    assert.equal(await save.isDisabled(), true);
    const invalid = { ...expected, adimlar: [{ ...expected.adimlar[0], karakter: "ipek" }, ...expected.adimlar.slice(1)] };
    await load.setInputFiles(file("gecersiz.json", Buffer.from(JSON.stringify(invalid))));
    await panel.getByText("1. durak: karakter bu mekâna bağlı olmalı.", { exact: true }).waitFor();
    assert.equal(await firstActor.inputValue(), "duru");
    await review.click();
    await hash.waitFor();
    assert.equal(await hash.textContent(), originalHash);
    const bounds = await panel.evaluate(el => ({ width: el.clientWidth, content: el.scrollWidth }));
    assert.ok(bounds.content <= bounds.width + 2, JSON.stringify(bounds));

    await choose.setInputFiles(file("gecersiz-oyku.json", Buffer.from("[]")));
    await panel.getByText("Dosya AURA'nın yerel öykü veya kıyafet planı biçimine uymuyor.", { exact: true }).waitFor();
    assert.equal(await save.count(), 0, "old receipt retired even if replacement fails");
    assert.deepEqual(violations, []);
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await writeFile(join(evidence, `rota-${width}.json`), full);
      await writeFile(join(evidence, `rota-iki-${width}.json`), short);
    }
    proofs.push({ width, storyHash: sha(story), routeHash: sha(full), shortHash: sha(short) });
    await page.close();
  }
  assert.equal(proofs[0].routeHash, proofs[1].routeHash);
  assert.equal(proofs[0].shortHash, proofs[1].shortHash);
  console.log(JSON.stringify(proofs));
} finally {
  await browser.close();
}
