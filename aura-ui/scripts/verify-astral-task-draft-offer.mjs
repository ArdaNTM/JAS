// Device-free production browser check: feature metadata is a fixture, never a tool call.
import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();
const title = "Yerel aydınlatma deneme kaydı";
const existing = "Şu 3B oda taslağını değiştirme: https://example.invalid/oda?renk=mavi";
const chatLink = "https://example.invalid/sohbet?koru=evet";
const capabilityFixture = {
  schema: "aura.capability-center.v1",
  feature_count: 117,
  features: Array.from({ length: 117 }, (_, i) => ({
    id: i + 1, name: i === 0 ? title : "Sentetik kaynak " + i,
    category: "Yerel deneme", phase: 1, status: "source_complete_bounded_v1",
    runtime_status: "metadata_only", mcp_capability_ids: [],
  })),
  tools: [], policy: "test",
};

for (const [width, height] of [[390, 760], [568, 320]]) {
  const browser = await chromium.launch({ executablePath, args: runtime?.args });
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
    const writes = [], errors = [], external = [];
    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: width === 568 ? "active" : "none" });
    await page.addInitScript(() => {
      window.mediaRequests = 0;
      navigator.mediaDevices.getUserMedia = () => { window.mediaRequests++; throw Error("Unexpected media request"); };
    });
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin.origin) { external.push(url.origin); return route.abort(); }
      if (url.pathname === "/api/capabilities/center") return route.fulfill({ json: capabilityFixture });
      if (url.pathname.endsWith("/health")) return route.fulfill({ json: { status: "healthy", components: {} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (req.method() !== "GET") writes.push(req.method() + " " + url.pathname);
      return route.fulfill({ status: 503, json: {} });
    });
    await page.goto(origin.href, { waitUntil: "domcontentloaded" });
    const open = page.getByRole("button", { name: "Yazı panelini aç", exact: true });
    const writer = page.locator("#aura-text-panel");
    const task = writer.getByRole("textbox", { name: "AURA görev taslağı", exact: true });
    const chat = writer.getByRole("textbox", { name: "AURA sohbet mesajı", exact: true });
    const offer = writer.getByRole("region", { name: "Görev taslağı önerisi", exact: true });
    const taskMode = writer.getByRole("button", { name: "Görev / 3B", exact: true });
    const chatMode = writer.getByRole("button", { name: "Sohbet", exact: true });
    async function capabilityOffer() {
      await page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }).tap();
      await page.getByRole("button", { name: "Yetenek merkezi", exact: true }).tap();
      await page.getByRole("button", { name: new RegExp(title) }).tap();
      const stage = page.getByRole("button", { name: /KOMUT ALANINA EKLE/ });
      await stage.focus();
      await page.keyboard.press("Enter");
    }
    const focusEditor = () => task.evaluate(el => document.activeElement === el);
    assert.equal(await writer.isVisible(), false);
    await open.tap();
    await chat.fill(chatLink);
    await taskMode.tap();
    await task.fill(existing);
    await task.evaluate(node => node.setSelectionRange(10, 25));
    await chatMode.tap();

    await capabilityOffer();
    assert.equal(await task.inputValue(), existing);
    assert.equal(await focusEditor(), true, "removed source control must not leave focus on BODY");
    assert.deepEqual(await task.evaluate(el => [el.selectionStart, el.selectionEnd]), [10, 25]);
    await offer.getByText(title, { exact: true }).waitFor();
    assert.match(await task.getAttribute("aria-describedby"), /aura-task-draft-offer/);
    const keep = offer.getByRole("button", { name: "Mevcut taslağı koru", exact: true });
    await keep.focus();
    await page.keyboard.press("Enter");
    assert.equal(await offer.isVisible(), false);
    assert.equal(await focusEditor(), true);
    assert.equal(await task.inputValue(), existing);

    await capabilityOffer();
    await offer.getByRole("button", { name: "Taslağı öneriyle değiştir", exact: true }).tap();
    assert.equal(await task.inputValue(), title);
    assert.equal(await focusEditor(), true);
    await chatMode.tap();
    assert.equal(await chat.inputValue(), chatLink);
    await taskMode.tap();

    const examples = page.getByText("Görev ve 3B örnekleri", { exact: true });
    await examples.tap();
    const example = page.getByRole("button", { name: "Küçük modern mavi ev tasarla", exact: true });
    await example.tap();
    assert.equal(await task.inputValue(), title);
    await offer.getByText("Küçük modern mavi ev tasarla", { exact: true }).waitFor();
    await task.fill(title + " (elle düzenlendi)");
    assert.equal(await offer.isVisible(), false, "editing invalidates an earlier replacement offer");

    await task.fill("");
    await page.keyboard.press("Escape");
    assert.equal(await writer.isVisible(), false);
    await capabilityOffer();
    assert.equal(await task.inputValue(), title, "an empty draft still gets the shortcut immediately");
    assert.equal(await focusEditor(), true);
    assert.equal(await offer.isVisible(), false);
    assert.deepEqual(writes, [], "none of the preparation choices executes or sends a command");
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => window.mediaRequests), 0);
    console.log(`PASS ${width}×${height}: untouched draft and selection, correct focus, explicit replacement, clean empty handoff`);
  } finally {
    await browser.close();
  }
}
