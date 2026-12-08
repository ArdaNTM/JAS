/** Exact packaged AURA; browser-exported bytes can be consumed by native engines. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Use a local loopback AURA build.");
const browser = await chromium.launch({ executablePath: process.env.AURA_BROWSER_EXECUTABLE, headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"] });
const fixtures = fileURLToPath(new URL("../../core/tests/fixtures/", import.meta.url));
const story = join(fixtures, "son-seferin-isigi.json");
const draft = join(fixtures, "son-seferin-diyalogu.json");
const sha = data => createHash("sha256").update(data).digest("hex");
const output = process.env.AURA_EVIDENCE_DIR;
if (output) await mkdir(output, { recursive: true });
const receipts = [];
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
    const error = [], external = [], writes = [];
    let active = false;
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value() { throw Error("No devices in the dialogue studio"); } });
    });
    page.on("pageerror", problem => error.push(problem.message));
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { external.push(url.origin); return route.abort(); }
      if (url.pathname === "/health") return route.fulfill({ json: { status:"healthy", core:"healthy", gateway:"healthy" } });
      if (url.pathname.startsWith("/api/")) {
        if (active && request.method() !== "GET") writes.push(url.pathname);
        return route.fulfill({ status:503, json:{ detail:"local UI-only verification" } });
      }
      return route.continue();
    });
    await page.goto(origin.href);
    const studio = page.getByRole("button", { name:"Görüntü stüdyosu", exact:true });
    if (!await studio.isVisible()) await page.getByRole("button", { name:"Ayarlar ve araçlar", exact:true }).click();
    await studio.click();
    const card = page.getByRole("region", { name:"Karakter diyalog atölyesi" });
    const open = card.getByRole("button", { name:"Diyalog atölyesini aç" });
    await open.focus();
    await page.keyboard.press("Enter");
    active = true;
    const source = card.getByLabel("Diyalog için öykü dosyası seç");
    const planFile = card.getByLabel("Diyalog taslağı aç");
    await source.setInputFiles(story);
    await card.getByText("Öykü açıldı. Düzenlemek için karakteri seç.").waitFor();
    assert.equal(await card.getByLabel("Konuşan karakter").locator("option").count(), 10);
    await planFile.setInputFiles({ name:"invalid.json", mimeType:"application/json",
      buffer:Buffer.from('{"surum":1,"\\u0073urum":1}') });
    await card.getByText("Dosyada yinelenen bir alan var.").waitFor();
    await planFile.setInputFiles(draft);
    await card.getByText("Diyalog planı açıldı. İndirmeden önce tekrar incele.").waitFor();
    assert.equal(await card.getByLabel("Konuşan karakter").inputValue(), "ipek");
    const sliders = card.getByLabel("Önizleme karesi");
    const diagram = card.locator("svg path").first();
    const initial = await diagram.getAttribute("d");
    await card.getByRole("button", { name:"Kare 14 anahtarına git", exact:true }).click();
    assert.equal(await sliders.inputValue(), "14");
    assert.notEqual(await diagram.getAttribute("d"), initial);

    const row = card.getByRole("spinbutton", { name:"Kare 2", exact:true });
    await row.fill("7");
    assert.equal(await row.inputValue(), "7");
    await card.getByRole("button", { name:"Diyaloğu geri al" }).click();
    assert.equal(await row.inputValue(), "6");
    await card.getByRole("button", { name:"Diyaloğu yinele" }).click();
    assert.equal(await row.inputValue(), "7");
    const review = card.getByRole("button", { name:"Diyalog planını incele" });
    const save = card.getByRole("button", { name:"İncelenen diyalog planını indir" });
    const hash = card.locator(".aura-dialogue-hashes code");
    assert.equal(await save.isEnabled(), false);
    await review.click();
    await hash.first().waitFor();
    assert.equal(await hash.first().textContent(), sha(await readFile(story)));
    const first = await hash.last().textContent();
    await card.getByRole("button", { name:"Ara anahtar ekle" }).click();
    assert.equal(await save.isEnabled(), false, "editing revokes previous receipt");
    await card.getByRole("button", { name:"Diyaloğu geri al" }).click();
    await review.click();
    await hash.last().waitFor();
    assert.equal(await hash.last().textContent(), first, "undo recovers exact plan bytes");

    const download = page.waitForEvent("download");
    await save.click();
    const artifact = await download;
    assert.equal(artifact.suggestedFilename(), "oyku-diyalogu.json");
    const bytes = await readFile(await artifact.path());
    assert.equal(sha(bytes), first);
    assert.deepEqual(JSON.parse(bytes).kareler[1], { kare:7, agiz:"m" });
    const overflow = await card.locator(".aura-dialogue").evaluate(el => {
      const bound = el.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth + 1 ? [] : [...el.querySelectorAll("*")]
        .filter(node => node.getBoundingClientRect().right > bound.right + 1)
        .map(node => [node.nodeName, node.className, Math.round(node.getBoundingClientRect().right - bound.right)]);
    });
    assert.deepEqual(overflow, [], `Dialogue studio overflows at ${width}px`);
    receipts.push(sha(bytes));
    if (output) await artifact.saveAs(join(output,"diyalog-" + width + ".json"));

    await card.getByRole("button", { name:"Diyalog atölyesini kapat" }).click();
    await card.getByRole("button", { name:"Diyalog atölyesini aç" }).click();
    assert.equal(await card.getByLabel("Diyalog taslağı aç").isEnabled(), false);
    assert.deepEqual(writes, []);
    assert.deepEqual(error, []);
    assert.deepEqual(external, []);
    await page.close();
  }
} finally { await browser.close(); }
assert.equal(receipts[0], receipts[1]);
console.log("PASS AURA dialogue authoring and exact download at both widths:", receipts[0]);
