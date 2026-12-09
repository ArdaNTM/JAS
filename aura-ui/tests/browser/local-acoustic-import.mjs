import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

/** Real browser exports from two completed synthetic acoustic turns. This
 * checks local reading only, not hardware, language quality or speed. */
export async function inspectLocalAcousticImports(page, origin, receiptPaths) {
  const valid = await Promise.all(receiptPaths.slice(0, 2).map(path => readFile(path)));
  assert.equal(valid.length, 2);
  const external = [];
  const traffic = [];
  function track(request) {
    const url = new URL(request.url());
    if (url.origin !== origin.origin && !["blob:", "data:"].includes(url.protocol)) external.push(url.origin);
    if (url.pathname === "/api/assistant/respond/stream" || url.pathname === "/api/speech/sessions/speak"
      || url.pathname.startsWith("/api/speech/sessions/start")) traffic.push(url.pathname);
  }
  page.on("request", track);
  const initialViewport = page.viewportSize();
  const panel = page.getByText("Kayıtlı ses ölçümlerini karşılaştır", { exact: true });
  const selectedFile = (buffer, name = "bu-dosya-adi-arayuzde-gorunmemeli.json") =>
    ({ name, buffer, mimeType: "application/json" });
  try {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      const { before, after } = {
        before: page.getByLabel("Önceki ölçüm", { exact: true }),
        after: page.getByLabel("Yeni ölçüm", { exact: true }),
      };
      await panel.focus();
      await panel.press("Enter");
      await before.waitFor();
      const tables = panel.locator("..").getByRole("table");
      await before.setInputFiles(selectedFile(valid[0]));
      await tables.first().waitFor();
      assert.equal(await tables.first().getByRole("columnheader", { name: "Fark", exact: true }).count(), 0);

      await after.setInputFiles(selectedFile(valid[1]));
      const separate = tables.nth(2);
      const signal = separate.getByRole("row", { name: /İlk ses dosyasındaki belirgin sinyalin konumu/u });
      await signal.getByText("−100,227 ms", { exact: true }).waitFor();
      const partition = tables.nth(1);
      const values = valid.map(bytes => JSON.parse(bytes.toString("utf8")).asamalar);
      const toMicros = value => Math.round(value * 1000);
      const display = value => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 }).format(value / 1000) + " ms";
      const buckets = [
        ["Tanınan metinden istem kabulüne (hesaplanan)", values.map(stage => Math.max(0,
          toMicros(stage.taninan_metinden_oynatma_kabulune) - toMicros(stage.istem_kabulunden_ilk_seslendirme_istegine)
          - toMicros(stage.ilk_istekten_ilk_ses_paketine) - toMicros(stage.ilk_ses_paketinden_oynatma_kabulune)))],
        ["İlk metinden seslendirme isteğine (hesaplanan)", values.map(stage =>
          toMicros(stage.istem_kabulunden_ilk_seslendirme_istegine) - toMicros(stage.istem_kabulunden_ilk_yanit_metnine))],
      ];
      for (const [label, expected] of buckets) {
        const cells = partition.getByRole("row", { name: new RegExp(label.split(" (")[0], "u") }).getByRole("cell");
        assert.deepEqual((await cells.allTextContents()).slice(0, 2), expected.map(display));
      }
      assert.equal(await separate.getByRole("row", { name: /kesin dijital sessizlik/u })
        .getByText("Ölçülmedi", { exact: true }).count(), 2);
      assert.equal(await page.getByText(/Hoparlörden ilk sesi, mikrofon/u).isVisible(), true);
      assert.equal(await page.getByText(/bu-dosya-adi-arayuzde-gorunmemeli/u).count(), 0);
      assert.equal(await page.locator("#aura-text-panel").isVisible(), false);
      assert.ok(await tables.first().evaluate(node => {
        const rect = node.getBoundingClientRect();
        return rect.width >= 180 && rect.left >= 0 && rect.right <= document.documentElement.clientWidth;
      }), "the actual diagnostic table overflows the visible window");

      await after.setInputFiles(selectedFile(valid[0]));
      await page.getByText(/Temel süreler birebir aynı/u).waitFor();
      assert.equal(await tables.first().getByRole("columnheader", { name: "Fark", exact: true }).count(), 0);

      const mismatched = JSON.parse(valid[1].toString("utf8"));
      mismatched.asamalar.sessizlik_esigi += 200;
      mismatched.asamalar.son_sesli_bloktan_oynatma_kabulune_tahmin += 200;
      await after.setInputFiles(selectedFile(Buffer.from(JSON.stringify(mismatched, null, 2) + "\n")));
      await page.getByText(/Sessizlik eşikleri farklı/u).waitFor();
      assert.equal(await tables.first().getByRole("columnheader", { name: "Fark", exact: true }).count(), 0);

      // Real file picks can complete in a different order than their reads.
      // Hold the first Blob read, select the valid replacement, then release
      // an invalid older selection. Only the newly selected result may show.
      await page.evaluate(() => {
        const original = File.prototype.arrayBuffer;
        let release;
        const gate = new Promise(resolve => { release = resolve; });
        window.__auraFileGate = { original, release, blocked: false, finished: false };
        File.prototype.arrayBuffer = async function () {
          if (this.name === "bekletilen-eski-dosya.json") {
            window.__auraFileGate.blocked = true;
            await gate;
            window.__auraFileGate.finished = true;
          }
          return original.call(this);
        };
      });
      try {
        await after.setInputFiles(selectedFile(Buffer.from("{}"), "bekletilen-eski-dosya.json"));
        await page.waitForFunction(() => window.__auraFileGate.blocked);
        await after.setInputFiles(selectedFile(valid[1]));
        await signal.getByText("−100,227 ms", { exact: true }).waitFor();
        await page.evaluate(() => window.__auraFileGate.release());
        await page.waitForFunction(() => window.__auraFileGate.finished);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.equal(await signal.getByText("−100,227 ms", { exact: true }).isVisible(), true);
        assert.equal(await page.getByText(/değiştirilmemiş AURA ses ölçümü/u).count(), 0);
      } finally {
        await page.evaluate(() => {
          window.__auraFileGate.release();
          File.prototype.arrayBuffer = window.__auraFileGate.original;
        });
      }
      await after.setInputFiles(selectedFile(Buffer.alloc(16_385, 32)));
      await page.getByText(/16 KiB sınırını aşıyor/u).waitFor();
      assert.equal(await page.getByText(/Sessizlik eşikleri farklı/u).count(), 0);
      const clear = page.getByRole("button", { name: "Yeni ölçüm seçimini temizle", exact: true });
      await clear.focus();
      await clear.press("Enter");
      assert.equal(await after.evaluate(node => node === document.activeElement), true);
      assert.equal(await page.getByText(/16 KiB sınırını aşıyor/u).count(), 0);

      await inspectRepeats(page, panel, selectedFile, valid, width);
      await panel.focus();
      await panel.press("Enter");
      await before.waitFor({ state: "hidden" });
      // Visibility changes immediately; Chromium dispatches toggle later.
      // Ensure the old React results really unmounted before reopening.
      await panel.locator("..").locator("table").first().waitFor({ state: "detached" });
      await panel.press("Enter");
      assert.equal(await tables.count(), 0, "closing the local inspector destroys previous selections");
      await panel.press("Enter");
      await before.waitFor({ state: "hidden" });
      console.log("PASS acoustic receipt imports on " + width + " from actual browser files without devices or network");
    }
  } finally {
    page.off("request", track);
    if (initialViewport) await page.setViewportSize(initialViewport);
  }
  assert.deepEqual(external, []);
  assert.deepEqual(traffic, []);
}

async function inspectRepeats(page, panel, inputFile, original, width) {
  const title = page.getByText("Tekrarlı ses denemelerini incele", { exact: true });
  const reader = title.locator("..");
  const cold = reader.getByLabel("Soğuk deneme dosyaları", { exact: true });
  const warm = reader.getByLabel("Sıcak deneme dosyaları", { exact: true });
  const tables = reader.getByRole("table");
  const samples = original.map((buffer, index) => inputFile(buffer, "secilen-yerel-" + index + ".json"));
  const elapsed = "taninan_metinden_oynatma_kabulune";
  const estimate = "son_sesli_bloktan_oynatma_kabulune_tahmin";
  const forecast = original.map((bytes, index) => {
    const edited = JSON.parse(bytes.toString("utf8"));
    edited.asamalar[elapsed] += 50 + index;
    edited.asamalar[estimate] += 50 + index;
    return edited;
  });
  const encode = (record, index) => inputFile(Buffer.from(JSON.stringify(record, null, 2) + "\n"),
    "yerel-sentetik-sicak-" + index + ".json");

  await title.focus();
  await title.press("Enter");
  await cold.setInputFiles(samples.slice(0, 1));
  await reader.getByText(/2 ile 20 arasında/u).waitFor();
  await cold.setInputFiles(samples);
  await tables.first().waitFor();
  await tables.first().getByRole("row", { name: /Son sesli bloktan tarayıcı/u })
    .getByText("2/2 ölçüm", { exact: true }).waitFor();
  assert.equal(await reader.getByText("Gözlemsel P95", { exact: true }).count(), 0);

  // The originals really came from two browser exports. Two edited files
  // are intentionally synthetic contrasts for the presentation contract.
  await warm.setInputFiles([samples[1], encode(forecast[0], 0)]);
  await reader.getByText(/İki grupta temel süreleri aynı/u).waitFor();
  assert.equal(await tables.first().getByRole("columnheader", { name: "Ortanca farkı" }).count(), 0);

  let downloadPausedWhileReading = false;
  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer;
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    window.__auraRepeatGate = { original, release, blocked: false, finished: false };
    File.prototype.arrayBuffer = async function () {
      if (this.name === "bekleyen-eski-tekrar.json") {
        window.__auraRepeatGate.blocked = true;
        await wait;
        window.__auraRepeatGate.finished = true;
      }
      return original.call(this);
    };
  });
  try {
    await warm.setInputFiles([inputFile(Buffer.from("{}"), "bekleyen-eski-tekrar.json"), samples[1]]);
    await page.waitForFunction(() => window.__auraRepeatGate.blocked);
    downloadPausedWhileReading = await reader.getByRole("button", { name: "Tekrar özetini indir", exact: true }).isDisabled();
    await warm.setInputFiles(forecast.map(encode));
    await reader.getByText("+50,5 ms", { exact: true }).first().waitFor();
    await page.evaluate(() => window.__auraRepeatGate.release());
    await page.waitForFunction(() => window.__auraRepeatGate.finished);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await reader.getByText(/1\. dosya geçerli/u).count(), 0, "a stale rejected group replaced the current group");
  } finally {
    await page.evaluate(() => {
      window.__auraRepeatGate.release();
      File.prototype.arrayBuffer = window.__auraRepeatGate.original;
    });
  }
  assert.equal(downloadPausedWhileReading, true);
  const total = tables.first().getByRole("row", { name: /Son sesli bloktan tarayıcı/u });
  await total.getByText("+50,5 ms", { exact: true }).waitFor();
  const saved = page.waitForEvent("download");
  await reader.getByRole("button", { name: "Tekrar özetini indir", exact: true }).click();
  const file = await saved;
  assert.equal(file.suggestedFilename(), "aura-ses-tekrar-ozeti.json");
  const download = await readFile(await file.path(), "utf8");
  assert.ok(download.length < 8192);
  assert.doesNotMatch(download, /secilen-yerel|yerel-sentetik-sicak|fingerprint|127\.0\.0|seq_id|Bearer|https?:/u);
  const summary = JSON.parse(download);
  assert.equal(summary.cihaz_olcumu, false);
  assert.equal(summary.karsilastirma, "ortak-dayanak");
  assert.equal(summary.soguk.sayi, 2);
  assert.equal(summary.sicak.sayi, 2);
  assert.equal(summary.ortanca_farklari.find(row => row.asama === estimate).ortanca_farki, 50.5);
  assert.equal(summary.soguk.asamalar.some(row => "gozlemsel_p95" in row), false);
  assert.equal(summary.soguk.tekil_en_uzun_asama.asamalar.reduce((n, row) => n + row.gozlem,
    summary.soguk.tekil_en_uzun_asama.esit_gozlem_sayisi), 2);
  assert.equal(await reader.getByText(/bir yavaşlığın nedenini kanıtlamaz/u).isVisible(), true);

  assert.equal(await tables.last().getByRole("row", { name: /kesin dijital sessizlik/u })
    .getByText("Karşılaştırılmadı", { exact: true }).count(), 1);
  assert.equal(await reader.getByText(/yerel-sentetik-sicak|secilen-yerel/u).count(), 0);
  assert.ok(await tables.first().evaluate(node => {
    const { left, right } = node.getBoundingClientRect();
    return left >= 0 && right <= document.documentElement.clientWidth;
  }));

  const incompatible = structuredClone(forecast);
  incompatible[1].asamalar.sessizlik_esigi += 200;
  incompatible[1].asamalar[estimate] += 200;
  await warm.setInputFiles(incompatible.map(encode));
  await reader.getByText(/Grupta sessizlik eşiği veya ses paketi aktarım dayanağı farklı/u).waitFor();
  assert.equal(await reader.getByText("+50,5 ms", { exact: true }).count(), 0);
  assert.equal(await cold.isVisible(), true);
  await warm.setInputFiles([...forecast.map(encode), inputFile(Buffer.from("{}"), "bozuk.json")]);
  await reader.getByText(/3\. dosya geçerli bir AURA ses ölçümü değil/u).waitFor();
  assert.equal(await tables.first().getByRole("columnheader", { name: "Ortanca farkı" }).count(), 0);

  // Closing the child keeps the selected two-file parent comparison. The
  // child results, however, must detach, not simply disappear from a11y.
  await title.focus();
  await title.press("Enter");
  await reader.locator("table").first().waitFor({ state: "detached" });
  assert.equal(await panel.locator("..").getByRole("table").count(), 3);
  await title.press("Enter");
  assert.equal(await tables.count(), 0);
  await cold.setInputFiles(samples);
  await tables.first().waitFor();
  await title.evaluate(element => { element.click(); element.click(); });
  await reader.locator("table").first().waitFor({ state: "detached" });
  assert.equal(await title.locator("..").evaluate(details => details.open), true, "rapid re-open restores no prior selections");
  await cold.setInputFiles(samples);
  await tables.first().waitFor();
  await panel.focus();
  await panel.press("Enter");
  await panel.locator("..").locator("table").first().waitFor({ state: "detached" });
  await panel.press("Enter");
  assert.equal(await title.getAttribute("aria-expanded"), null, "native details has no added aria override");
  assert.equal(await title.locator("..").evaluate(details => details.open), false);
  // Restore one parent result so its independent clearing check is useful.
  await panel.locator("..").getByLabel("Önceki ölçüm", { exact: true }).setInputFiles(samples[0]);
  await panel.locator("..").getByRole("table").first().waitFor();
  console.log("PASS selected local repeat receipt groups on " + width + " without a hardware claim");
}
