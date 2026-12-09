/** Browser review plus actual local CLI wire against a synthetic, explicitly cloud-disabled Ollama. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
const repo = fileURLToPath(new URL("../../", import.meta.url));
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against a local review build.");
const native = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({ executablePath: process.env.AURA_BROWSER_EXECUTABLE || await native?.executablePath(),
  args: native?.args.filter(arg => !["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content", "--single-process"].includes(arg)),
  headless: true });
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const story = JSON.parse(await readFile(join(repo, "core/tests/fixtures/son-seferin-isigi.json"), "utf8"));
const exercise = "Bulut bahçesinde kaybolan ışığı bul.\n\nÖyküde Ela ve mevsimleri izleyen bir atölye olsun.";
const expectedPremise = exercise.replace(/\s+/gu, " ");
const requestLog = [];
const pack = { ...story, premise: expectedPremise };
const extended = count => ({
  ...pack,
  characters: Array.from({ length: count }, (_, i) => i < pack.characters.length ? pack.characters[i] : {
    ...pack.characters[i % pack.characters.length], id: `gezgin-${i + 1}`, name: `Gezgin ${i + 1}`,
    role: `Çırak ${i + 1}`, location: i < 18 ? pack.locations[0].id : pack.characters[i % pack.characters.length].location,
    goal: `Öyküde ${i + 1}. parçanın izini sür.`,
  }),
});
const binary = process.env.AURA_TEST_PYTHON || "python";
const folder = await mkdtemp(join(tmpdir(), "aura-local-cast-"));
const evidence = process.env.AURA_EVIDENCE_DIR;
const proofs = [];

const model = createServer(async (req, res) => {
  const received = [];
  for await (const chunk of req) received.push(chunk);
  const payload = received.length ? JSON.parse(Buffer.concat(received)) : null;
  requestLog.push({ method: req.method, route: req.url, payload });
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/api/status") return res.end(JSON.stringify({ cloud: { disabled: true } }));
  if (req.url === "/api/show") return res.end(JSON.stringify({ capabilities: ["completion"] }));
  if (req.url !== "/api/chat") { res.statusCode = 404; return res.end("{}"); }
  return res.end(JSON.stringify({ model: "test-cast:local", done: true, done_reason: "stop",
    message: { role: "assistant", content: JSON.stringify(extended(payload.format.properties.characters.maxItems)) } }));
});
await new Promise(resolve => model.listen(0, "127.0.0.1", resolve));
const port = String(model.address().port);
const file = (name, buffer) => ({ name, buffer, mimeType: "application/json" });
async function download(page, button) {
  const [value] = await Promise.all([page.waitForEvent("download"), button.click()]);
  return { bytes: await readFile(await value.path()), name: value.suggestedFilename() };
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
    const region = page.getByRole("region", { name: "Öykü ve karakter kadrosu", exact: true });
    const open = region.getByRole("button", { name: "Öykü taslağını aç", exact: true });
    await open.click();
    watch = true;
    const brief = region.getByRole("textbox", { name: "Türkçe kurgu başlangıcı" });
    const briefReview = region.getByRole("button", { name: "Başlangıç metninin izini hesapla" });
    const briefSave = region.getByRole("button", { name: "Kurgu başlangıcını indir" });
    assert.equal(await briefSave.isDisabled(), true);
    await brief.fill("a".repeat(481));
    await region.getByText("Kurgu başlangıcını en fazla 480 görünür karakterde anlat.", { exact: true }).waitFor();
    assert.equal(await briefReview.isDisabled(), true);
    await brief.fill(exercise);
    await briefReview.click();
    const oralHash = region.locator("[data-cast=brief]");
    await oralHash.waitFor();
    const sourceHash = await oralHash.textContent();
    const source = await download(page, briefSave);
    assert.equal(source.name, "oyku-baslangici.txt");
    assert.equal(source.bytes.toString(), exercise + "\n");
    assert.equal(sha(source.bytes), sourceHash);
    const briefPath = join(folder, `brief-${width}.txt`);
    const draftPath = join(folder, `draft-${width}.json`);
    await writeFile(briefPath, source.bytes);
    const before = requestLog.length;
    const ran = await execute(binary, ["-B", "core/scripts/story_narrative_ollama.py", "--oyku", briefPath,
      "--plan", draftPath, "--model", "test-cast:local", "--port", port, "--on-karakter", "--kaynak-onayi", sourceHash], { cwd: repo });
    assert.match(ran.stdout, new RegExp(sourceHash));
    const calls = requestLog.slice(before);
    assert.deepEqual(calls.map(row => [row.method, row.route]), [["GET", "/api/status"], ["POST", "/api/show"], ["POST", "/api/chat"]]);
    assert.deepEqual(calls[1].payload, { model: "test-cast:local" });
    assert.equal(calls[2].payload.format.properties.characters.minItems, 10);
    assert.equal(calls[2].payload.format.properties.locations.minItems, 2);
    assert.equal(calls[2].payload.stream, false);

    const proposed = await readFile(draftPath);
    const importPlan = region.getByLabel("Karakter kadrosu JSON taslağı");
    await importPlan.setInputFiles(file("taslak.json", proposed));
    await region.getByText("10 karakter ve bağlı mekânlar açıldı. Kurgu doğruluğunu sen incele.").waitFor();
    assert.match(await region.locator("[data-cast=source-match]").textContent(), /metinle aynı/);
    assert.match(await region.locator("[data-cast=counts]").textContent(), /10 karakter · 3 mekân/);
    const castNames = await region.getByRole("combobox", { name: "Düzenlenen karakter", exact: true }).locator("option").allTextContents();
    assert.deepEqual(castNames, pack.characters.map(actor => actor.name));
    const first = pack.characters[0];
    const roomBefore = pack.locations.find(row => row.id === first.location);
    const roomAfter = pack.locations.find(row => row.id !== first.location);
    await region.getByRole("combobox", { name: "Karakterin bağlı mekânı", exact: true }).selectOption(roomAfter.id);
    const count = id => region.locator(`[data-cast-room="${id}"] [data-cast-room-count]`).getAttribute("data-cast-room-count");
    assert.equal(Number(await count(roomBefore.id)), pack.characters.filter(actor => actor.location === roomBefore.id).length - 1);
    assert.equal(Number(await count(roomAfter.id)), pack.characters.filter(actor => actor.location === roomAfter.id).length + 1);
    await region.getByRole("textbox", { name: "Karakterin amacı", exact: true }).fill("Bahçenin ışıklarını tek tek yeniden yakar.");
    await region.getByRole("slider", { name: "Boy (cm)", exact: true }).fill("175");
    await region.getByRole("combobox", { name: "Düzenlenen mekân", exact: true }).selectOption(roomAfter.id);
    await region.getByRole("textbox", { name: "Mekândaki olay", exact: true }).fill("İlk ışık cam tavanın altından görünür.");
    await region.getByRole("textbox", { name: "Öykü adı", exact: true }).fill("Bulut Bahçesinin İlk Işığı");
    assert.match(await region.locator("[data-cast=changes]").textContent(), /Öykü değişti · 1 mekân ve 1 karakter/);

    const review = region.getByRole("button", { name: "Düzenlenen öyküyü incele", exact: true });
    const save = region.getByRole("button", { name: "İncelenen öyküyü indir", exact: true });
    await region.getByRole("textbox", { name: "Karakter adı", exact: true }).fill(castNames[1].toLocaleUpperCase("tr-TR"));
    await region.getByText("Karakter adları birbirinden farklı olmalı.", { exact: true }).waitFor();
    assert.equal(await review.isDisabled(), true);
    await region.getByRole("textbox", { name: "Karakter adı", exact: true }).fill(first.name);
    await review.click();
    const planHash = region.locator("[data-cast=sha]");
    await planHash.waitFor();
    const approvedHash = await planHash.textContent();
    const edited = await download(page, save);
    const doc = JSON.parse(edited.bytes);
    assert.equal(edited.name, "oyku-karakter-kadrosu.json");
    assert.equal(sha(edited.bytes), approvedHash);
    assert.equal(doc.characters.length, 10);
    assert.equal(doc.characters[0].id, first.id);
    assert.equal(doc.characters[0].height, 1.75);
    assert.equal(doc.characters[0].location, roomAfter.id);
    assert.equal(doc.characters[0].goal, "Bahçenin ışıklarını tek tek yeniden yakar.");
    assert.equal(doc.locations.find(row => row.id === roomAfter.id).hook, "İlk ışık cam tavanın altından görünür.");
    assert.deepEqual(doc.characters.slice(1), JSON.parse(proposed).characters.slice(1));

    const finalPath = join(folder, `reviewed-${width}.json`);
    await writeFile(finalPath, edited.bytes);
    const nativeReview = await execute(binary, ["-B", "core/scripts/story_narrative_review.py", "goster", "--plan", finalPath], { cwd: repo });
    assert.match(nativeReview.stdout, new RegExp(approvedHash));
    await region.getByRole("button", { name: "İlk karakter taslağına dön", exact: true }).click();
    assert.equal(await save.isDisabled(), true);
    assert.equal(await region.getByRole("combobox", { name: "Karakterin bağlı mekânı", exact: true }).inputValue(), first.location);
    await brief.fill("Başka bir öykü taslağı.");
    assert.equal(await briefSave.isDisabled(), true);
    await briefReview.click();
    await oralHash.waitFor();
    assert.match(await region.locator("[data-cast=source-match]").textContent(), /metinden farklı/);

    await brief.fill(exercise);
    const countField = region.getByRole("textbox", { name: "Bu paketteki karakter sayısı", exact: true });
    await countField.fill("26");
    assert.equal(await briefReview.isDisabled(), true);
    assert.equal(await briefSave.isDisabled(), true);
    const large = [];
    for (const count of [20, 25]) {
      await countField.fill(String(count));
      assert.equal(await oralHash.count(), 0, "edit retires the old exact count request");
      await briefReview.click();
      await oralHash.waitFor();
      assert.match(await region.locator("[data-cast=count-flag]").textContent(), new RegExp(`--karakter-sayisi ${count}$`));
      assert.equal(await oralHash.textContent(), sourceHash, "the owner is reusing the same exact story bytes");
      await region.getByText(new RegExp(`İstenen ${count} karakterle dosyadaki`)).waitFor();
      assert.equal(await review.isDisabled(), true, "wrong-size import is not silently accepted");
      const plannedPath = join(folder, `planned-${width}-${count}.json`);
      const before = requestLog.length;
      await execute(binary, ["-B", "core/scripts/story_narrative_ollama.py", "--oyku", briefPath,
        "--plan", plannedPath, "--model", "test-cast:local", "--port", port, "--karakter-sayisi", String(count),
        "--kaynak-onayi", sourceHash], { cwd: repo });
      const calls = requestLog.slice(before);
      const envelope = calls.find(x => x.route === "/api/chat").payload.format.properties.characters;
      assert.equal(envelope.minItems, count);
      assert.equal(envelope.maxItems, count);
      const proposal = await readFile(plannedPath);
      await importPlan.setInputFiles(file("kadrom.json", proposal));
      await region.getByText(`${count} karakter ve bağlı mekânlar açıldı. Kurgu doğruluğunu sen incele.`, { exact: true }).waitFor();
      assert.equal(await region.getByText(new RegExp(`İstenen ${count} karakterle dosyadaki`)).count(), 0);
      assert.equal(await region.getByRole("combobox", { name: "Düzenlenen karakter", exact: true }).locator("option").count(), count);
      await region.getByRole("combobox", { name: "Düzenlenen karakter", exact: true }).selectOption(`gezgin-${count}`);
      await region.getByRole("textbox", { name: "Karakterin amacı", exact: true }).fill(`${count}. kayıp levhayı atölyeye götürür.`);
      await review.click();
      await planHash.waitFor();
      const whole = await download(page, save);
      const exact = JSON.parse(whole.bytes);
      assert.equal(exact.characters.length, count);
      assert.deepEqual(exact.characters.slice(0, -1), JSON.parse(proposal).characters.slice(0, -1));
      assert.equal(exact.characters.at(-1).goal, `${count}. kayıp levhayı atölyeye götürür.`);
      assert.equal(sha(whole.bytes), await planHash.textContent());
      await writeFile(plannedPath, whole.bytes);
      assert.match((await execute(binary, ["-B", "core/scripts/story_narrative_review.py", "goster",
        "--plan", plannedPath], { cwd: repo })).stdout, new RegExp(sha(whole.bytes)));
      if (evidence) {
        await mkdir(evidence, { recursive: true });
        await writeFile(join(evidence, `kadrolu-${count}-${width}.json`), whole.bytes);
      }
      large.push(sha(whole.bytes));
    }
    await importPlan.setInputFiles(file("fazla.json", Buffer.from(JSON.stringify(extended(26)))));
    await region.getByText(/Daha geniş kadroyu ayrı üretim paketlerine böl/).waitFor();
    assert.match(await region.locator("[data-cast=counts]").textContent(), /25 karakter/);
    assert.equal(await save.isDisabled(), true);
    const bounds = await region.evaluate(el => ({ width: el.clientWidth, content: el.scrollWidth }));
    assert.ok(bounds.content <= bounds.width + 2, JSON.stringify(bounds));
    await region.getByRole("button", { name: "Öykü taslağını kapat", exact: true }).click();
    await open.click();
    assert.equal(await brief.inputValue(), "");
    assert.equal(await review.count(), 0);
    if (process.env.AURA_CAST_PACKAGE_25) {
      const root = process.env.AURA_CAST_PACKAGE_25;
      const nativePanel = page.getByRole("region", { name: "Öykü paketi incelemesi", exact: true });
      await nativePanel.getByRole("button", { name: "Öykü paketi incelemesini aç", exact: true }).click();
      const nativeRaw = await readFile(join(root, "manifest.json"));
      const data = JSON.parse(nativeRaw);
      assert.equal(data.brief_sha256, large[1], "the native build used the exact 25-character Chromium receipt");
      await nativePanel.getByLabel("Öykü paketi bildirimi", { exact: true }).setInputFiles(file("manifest.json", nativeRaw));
      await nativePanel.getByText("25 karakter · 3 mekân · 56 dosya", { exact: true }).waitFor();
      const sourceName = "oyku-kaynagi-onayli.json";
      const proofInput = nativePanel.getByLabel("Geniş kadronun onaylı kaynak dosyası", { exact: true });
      const approved = await readFile(join(root, sourceName));
      assert.equal(sha(approved), large[1]);
      await proofInput.setInputFiles(file(sourceName, Buffer.concat([approved, Buffer.from(" ")])));
      await nativePanel.getByText("Öykü kaynağının dosya izi paket bildirimiyle eşleşmiyor.", { exact: true }).waitFor();
      await proofInput.setInputFiles(file(sourceName, approved));
      await nativePanel.getByText(/Kadro sırası ve mekânlar onaylı kaynakla eşleşti/).waitFor();
      const last = data.characters.at(-1), room = data.locations.find(row => row.id === last.location);
      await nativePanel.getByRole("combobox", { name: "Karakterleri mekâna göre süz", exact: true }).selectOption(room.id);
      await nativePanel.getByRole("heading", { name: `${last.name} · ${last.role}`, exact: true }).waitFor();
      await nativePanel.getByRole("combobox", { name: "Karakterleri mekâna göre süz", exact: true }).selectOption("");
      const files = [...data.characters, ...data.locations].flatMap(actor => Object.values(actor.files).map(asset => join(root, asset.file)));
      assert.equal(files.length, 56);
      await nativePanel.getByLabel("Karşılaştırılacak GLB ve Blender dosyaları", { exact: true }).setInputFiles(files);
      await nativePanel.getByRole("button", { name: "Seçili dosyaları yerelde doğrula", exact: true }).click();
      await nativePanel.getByText("56 / 56 dosya bildirimle eşleşti.", { exact: true }).waitFor({ timeout: 20_000 });
      const report = await download(page, nativePanel.getByRole("button", { name: "Doğrulama özetini indir", exact: true }));
      const summary = JSON.parse(report.bytes);
      assert.equal(summary.doğrulanan, 56);
      assert.equal(summary.öykü_taslağının_bildirilen_özeti, large[1]);
      assert.equal(await nativePanel.getByText(/onaylı kaynakla eşleşti/).count(), 1);
    }
    assert.deepEqual(violations, []);
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await writeFile(join(evidence, `baslangic-${width}.txt`), source.bytes);
      await writeFile(join(evidence, `on-karakter-${width}.json`), edited.bytes);
    }
    proofs.push({ width, sourceHash, approvedHash, cast: doc.characters.length, rooms: doc.locations.length, large });
    await page.close();
  }
  assert.equal(proofs[0].sourceHash, proofs[1].sourceHash);
  assert.equal(proofs[0].approvedHash, proofs[1].approvedHash);
  assert.deepEqual(proofs[0].large, proofs[1].large);
  console.log(JSON.stringify(proofs));
} finally {
  await browser.close();
  model.closeAllConnections();
  await new Promise(resolve => model.close(resolve));
  await rm(folder, { recursive: true, force: true });
}
