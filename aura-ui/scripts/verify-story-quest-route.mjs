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
const realPackage = process.env.AURA_QUEST_MODEL_PACKAGE;
const dialoguePackage = process.env.AURA_QUEST_DIALOGUE_PACKAGE;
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
    const player = panel.getByRole("combobox", { name: "Oynanabilir karakter", exact: true });
    const badge = panel.locator("[data-quest=player]");
    assert.equal(await badge.textContent(), "Işık işareti");
    assert.equal(await player.locator('option[value="duru"]').evaluate(el => el.disabled), true, "the route guide cannot play her own clue");
    assert.equal(await player.locator('option[value="jale"]').evaluate(el => el.disabled), false);
    await player.selectOption("jale");
    assert.equal(await save.isDisabled(), true, "choosing a playable actor retires the V1 approval");
    await panel.getByText("Jale Tan oynanabilir karakter olarak seçildi.", { exact: true }).waitFor();
    assert.equal(await badge.textContent(), "Jale Tan");
    assert.equal(await firstActor.locator('option[value="jale"]').count(), 0, "chosen player is not also a guide");
    assert.equal(await firstActor.inputValue(), "duru", "choosing a different player preserves the authored guide");
    assert.ok((await panel.locator(".story-quest-player-summary").textContent()).includes(await firstRoom.locator("option:checked").textContent()));
    await review.click();
    await hash.waitFor();
    const actorHash = await hash.textContent();
    assert.notEqual(actorHash, originalHash);
    const withPlayer = await download(page, save);
    const v2 = { surum: 2, ad: expected.ad, oyuncu: "jale", adimlar: expected.adimlar };
    assert.deepEqual(JSON.parse(withPlayer), v2);
    assert.equal(sha(withPlayer), actorHash);

    await panel.getByRole("button", { name: "Rotayı önizle", exact: true }).click();
    assert.equal(await panel.locator("[data-quest=current-player]").textContent(), "Oyuncu: Jale Tan");
    await panel.getByText("Karakter: Duru Akça", { exact: true }).waitFor();
    await clue.press("Enter");
    await next.press("Enter");
    assert.equal(await panel.locator("[data-quest=current-player]").textContent(), "Oyuncu: Jale Tan");
    assert.equal(await panel.getByText("Karakter: Duru Akça", { exact: true }).count(), 0);
    assert.equal(await hash.textContent(), actorHash, "preview never writes to the approved plan");
    await player.selectOption("");
    assert.equal(await player.inputValue(), "");
    assert.equal(await clue.count(), 0, "changing player closes the obsolete preview");
    assert.equal(await save.isDisabled(), true);
    assert.equal(await firstActor.locator('option[value="jale"]').count(), 1);
    await review.click();
    await hash.waitFor();
    assert.equal(await hash.textContent(), originalHash, "returning to V1 keeps the original signature");
    assert.deepEqual(await download(page, save), full);
    await undo.click();
    assert.equal(await player.inputValue(), "jale");
    assert.equal(await save.isDisabled(), true);
    await redo.click();
    assert.equal(await player.inputValue(), "");
    await load.setInputFiles(file("oyuncu.json", withPlayer));
    await panel.getByText("Yerel rota açıldı. Önizleme başlangıç konumunda.", { exact: true }).waitFor();
    assert.equal(await player.inputValue(), "jale");
    await load.setInputFiles(file("cakisan.json", Buffer.from(JSON.stringify({ ...v2, oyuncu: "duru" }))));
    await panel.getByText("Oyuncu aynı rotada rehber olamaz.", { exact: true }).waitFor();
    assert.equal(await player.inputValue(), "jale", "invalid V2 import leaves the last valid choice intact");
    assert.equal(await save.isDisabled(), true);
    await review.click();
    await hash.waitFor();
    assert.equal(await hash.textContent(), actorHash);
    if (realPackage) {
      // The verification reads a real Blender export, never a fake browser mesh.
      const packageBytes = await readFile(join(realPackage, "manifest.json"));
      const modelBytes = await readFile(join(realPackage, "karakter-jale.glb"));
      const meta = JSON.parse(packageBytes);
      const proofBox = panel.getByRole("region", { name: "Oyuncu dosyası denetimi", exact: true });
      const expectedModel = proofBox.getByLabel("Seçili oyuncunun GLB dosyası");
      const fileEntry = proofBox.getByLabel("Oyuncu için paket bildirimi");
      const verified = proofBox.locator("[data-quest=verified-model]");
      const glb = (name, buffer) => ({ name, buffer, mimeType: "model/gltf-binary" });
      await proofBox.getByRole("button", { name: "Oyuncu dosyasını denetle", exact: true }).click();
      assert.equal(await expectedModel.count(), 0, "a GLB cannot be attached before linking its package");
      const mislinked = Buffer.from(JSON.stringify({ ...meta, brief_sha256: "0".repeat(64) }));
      await fileEntry.setInputFiles(file("manifest.json", mislinked));
      await proofBox.getByText("Paket bildirimi seçilen öykü dosyasının iziyle eşleşmiyor.", { exact: true }).waitFor();
      assert.equal(await expectedModel.count(), 0);
      assert.equal(await hash.textContent(), actorHash, "file audit cannot act on the route approval");
      await fileEntry.setInputFiles(file("manifest.json", packageBytes));
      await expectedModel.waitFor();
      await expectedModel.setInputFiles(glb("karakter-duru.glb", modelBytes));
      await proofBox.getByText("Oyuncu için karakter-jale.glb dosyasını seç.", { exact: true }).waitFor();
      await expectedModel.setInputFiles(glb("karakter-jale.glb", modelBytes));
      await verified.waitFor();
      assert.equal(await verified.locator("code").textContent(), sha(modelBytes));
      const observed = await verified.locator("dd").allTextContents();
      assert.equal(observed[0], "karakter-jale.glb");
      assert.ok(Number(observed[2]) > 10, "actual authored actor has a nontrivial skeleton");
      assert.ok(Number(observed[3]) >= 1);
      const channels = observed.slice(4).map(text => Number(text.split(" ")[0]));
      assert.equal(channels.length, 2);
      assert.ok(channels.every(count => count > 0), "idle and walk must animate bound joints");
      const damaged = Buffer.from(modelBytes);
      damaged[damaged.length - 1] ^= 0x7;
      await expectedModel.setInputFiles(glb("karakter-jale.glb", damaged));
      await proofBox.getByText("Oyuncu dosyasının izi bildirimle eşleşmiyor.", { exact: true }).waitFor();
      assert.equal(await verified.count(), 0);
      await expectedModel.setInputFiles(glb("karakter-jale.glb", modelBytes));
      await verified.waitFor();
      await player.selectOption("");
      assert.equal(await proofBox.count(), 0, "changing to marker closes the linked evidence panel");
      await undo.click();
      assert.equal(await player.inputValue(), "jale");
      assert.equal(await verified.count(), 0, "an older verification is never restored through undo");
      await proofBox.getByRole("button", { name: "Oyuncu dosyasını denetle", exact: true }).click();
      assert.equal(await expectedModel.count(), 0);
      proofs.push({ width, actorEvidence: sha(modelBytes), joints: Number(observed[2]), channels });
    }
    const authored = {
      soru: "Çizelgede hangi işaret eksik?",
      secenekler: ["Kırmızı yıldız", "Mavi daire"],
      dogru: 1,
      yanit: "Doğru. Atölyedeki çizimleri artık karşılaştırabilirsin.",
    };
    const addDialogue = panel.getByRole("button", { name: "1. durak: rehber konuşması ekle", exact: true });
    const dropDialogue = panel.getByRole("button", { name: "1. durak: rehber konuşmasını kaldır", exact: true });
    await addDialogue.press("Enter");
    assert.equal(await save.isDisabled(), true);
    assert.equal(await review.isDisabled(), true, "an empty conversation is not exportable");
    const question = panel.getByRole("textbox", { name: "1. durak rehberin sorusu", exact: true });
    assert.equal(await focused(question), true);
    await question.fill(authored.soru);
    await panel.getByRole("textbox", { name: "1. durak cevap 1", exact: true }).fill(authored.secenekler[0]);
    const secondOption = panel.getByRole("textbox", { name: "1. durak cevap 2", exact: true });
    await secondOption.fill("KIRMIZI YILDIZ");
    await panel.getByRole("combobox", { name: "1. durak doğru cevap", exact: true }).selectOption("1");
    await panel.getByRole("textbox", { name: "1. durak rehberin yanıtı", exact: true }).fill(authored.yanit);
    assert.equal(await review.isDisabled(), true, "Turkish case variants are not two distinct choices");
    await secondOption.fill(authored.secenekler[1]);
    assert.equal(await player.locator('option[value=""]').evaluate(el => el.disabled), true);
    await review.click();
    await hash.waitFor();
    const conversationHash = await hash.textContent();
    const withDialogue = await download(page, save);
    const v3 = { ...v2, surum: 3, adimlar: v2.adimlar.map((row, i) => ({ ...row, sohbet: i === 0 ? authored : null })) };
    assert.deepEqual(JSON.parse(withDialogue), v3);
    assert.equal(sha(withDialogue), conversationHash);
    assert.notEqual(conversationHash, actorHash);
    await panel.getByRole("button", { name: "Rotayı önizle", exact: true }).click();
    const optionOne = panel.getByRole("button", { name: authored.secenekler[0], exact: true });
    const optionTwo = panel.getByRole("button", { name: authored.secenekler[1], exact: true });
    const guideReply = panel.locator("[data-quest=guide-reply]");
    assert.equal(await focused(optionOne), true);
    assert.equal(await clueText.count(), 0);
    assert.equal(await guideReply.count(), 0);
    assert.equal(await next.isDisabled(), true, "no route advance before an answer");
    await optionOne.press("Enter");
    await panel.getByText("Bu cevap ipucunu açmadı. Yeniden dene.", { exact: true }).waitFor();
    assert.equal(await next.isDisabled(), true);
    assert.equal(await clueText.count(), 0);
    assert.equal(await guideReply.count(), 0);
    await optionTwo.press("Enter");
    assert.equal(await next.isEnabled(), true);
    assert.equal(await focused(next), true);
    assert.ok((await guideReply.textContent()).includes(authored.yanit));
    assert.ok((await clueText.textContent()).includes(expected.adimlar[0].ipucu));
    await next.press("Enter");
    assert.equal(await guideReply.count(), 0, "another stop does not reuse an old guide reply");
    assert.equal(await focused(clue), true);
    assert.equal(await hash.textContent(), conversationHash, "route play never reauthorizes persisted bytes");
    await dropDialogue.press("Enter");
    assert.equal(await focused(addDialogue), true);
    assert.equal(await save.isDisabled(), true, "conversation edit invalidates exact receipt");
    await review.click();
    await hash.waitFor();
    assert.equal(await hash.textContent(), actorHash, "removing the only conversation restores byte-identical V2");
    await undo.click();
    assert.equal(await question.inputValue(), authored.soru);
    assert.equal(await save.isDisabled(), true, "undo does not recover the old approval");
    await firstActor.selectOption("");
    assert.equal(await question.count(), 0, "changing a guide removes their authored lines");
    await undo.click();
    assert.equal(await question.inputValue(), authored.soru);
    await load.setInputFiles(file("sohbet.json", withDialogue));
    await panel.getByText("Yerel rota açıldı. Önizleme başlangıç konumunda.", { exact: true }).waitFor();
    assert.equal(await question.inputValue(), authored.soru);
    assert.equal(await save.isDisabled(), true);
    await load.setInputFiles(file("yetkisiz-sohbet.json", Buffer.from(JSON.stringify({
      ...v3, adimlar: [{ ...v3.adimlar[0], karakter: null }, ...v3.adimlar.slice(1)],
    }))));
    await panel.getByText("1. durak: konuşma için bu mekândan bir rehber seç.", { exact: true }).waitFor();
    assert.equal(await question.inputValue(), authored.soru);
    assert.equal(await save.isDisabled(), true);

    if (dialoguePackage) {
      await review.click();
      await hash.waitFor();
      const dossier = panel.getByRole("region", { name: "Oyuncu dosyası denetimi", exact: true });
      await dossier.getByRole("button", { name: "Oyuncu dosyasını denetle", exact: true }).click();
      const actual = await readFile(join(dialoguePackage, "manifest.json"));
      const props = JSON.parse(actual);
      assert.equal(props.local_quest_route.sha256, conversationHash, "production consumed the Chromium bytes");
      const tampered = structuredClone(props);
      tampered.local_quest_route.plan.adimlar[0].sohbet.dogru ^= 1;
      const manifestFile = dossier.getByLabel("Oyuncu için paket bildirimi");
      const verification = dossier.locator("[data-quest=verified-dialogue]");
      await manifestFile.setInputFiles(file("manifest.json", Buffer.from(JSON.stringify(tampered))));
      await dossier.getByText("Paket bildirimi incelenen rehber konuşması ve rota iziyle eşleşmiyor.", { exact: true }).waitFor();
      assert.equal(await verification.count(), 0, "a copied hash does not verify changed authored words");
      await manifestFile.setInputFiles(file("manifest.json", actual));
      await verification.waitFor();
      assert.equal(await verification.locator("code").textContent(), conversationHash);
      const actualModel = await readFile(join(dialoguePackage, "karakter-jale.glb"));
      await dossier.getByLabel("Seçili oyuncunun GLB dosyası").setInputFiles({
        name: "karakter-jale.glb", buffer: actualModel, mimeType: "model/gltf-binary",
      });
      const assetHash = await dossier.locator("[data-quest=verified-model] code").textContent();
      assert.equal(assetHash, sha(actualModel));
      await question.fill("Düzenlenen soru eski paket kanıtını kaldırır.");
      assert.equal(await verification.count(), 0);
      assert.equal(await save.isDisabled(), true);
      await undo.click();
      assert.equal(await question.inputValue(), authored.soru);
      assert.equal(await verification.count(), 0, "undo does not recover retired package verification");
      proofs.push({ width, publishedConversation: conversationHash, verifiedActor: assetHash });
    }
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
      await writeFile(join(evidence, `rota-oyuncu-${width}.json`), withPlayer);
      await writeFile(join(evidence, `rota-sohbet-${width}.json`), withDialogue);
    }
    proofs.push({ width, storyHash: sha(story), routeHash: sha(full), shortHash: sha(short), actorHash: sha(withPlayer), dialogueHash: sha(withDialogue) });
    await page.close();
  }
  const recipes = proofs.filter(row => row.routeHash);
  assert.equal(recipes.length, 2);
  assert.equal(recipes[0].routeHash, recipes[1].routeHash);
  assert.equal(recipes[0].shortHash, recipes[1].shortHash);
  assert.equal(recipes[0].actorHash, recipes[1].actorHash);
  assert.equal(recipes[0].dialogueHash, recipes[1].dialogueHash);
  if (realPackage) {
    const models = proofs.filter(row => row.actorEvidence);
    assert.equal(models.length, 2);
    assert.equal(models[0].actorEvidence, models[1].actorEvidence);
  }
  if (dialoguePackage) {
    const exact = proofs.filter(row => row.publishedConversation);
    assert.equal(exact.length, 2);
    assert.equal(exact[0].publishedConversation, exact[1].publishedConversation);
    assert.equal(exact[0].verifiedActor, exact[1].verifiedActor);
  }
  console.log(JSON.stringify(proofs));
} finally {
  await browser.close();
}
