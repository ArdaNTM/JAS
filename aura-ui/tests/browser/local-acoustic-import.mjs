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

      await panel.focus();
      await panel.press("Enter");
      await before.waitFor({ state: "hidden" });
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
