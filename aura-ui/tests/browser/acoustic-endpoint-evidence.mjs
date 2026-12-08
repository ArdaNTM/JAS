/** Real Chromium / production worklet. No samples except authored sine envelopes, no microphone, no native runtime.
 * Set AURA_TEST_BROWSER_URL, AURA_TEST_PLAYWRIGHT and AURA_TEST_CHROMIUM.
 * Use --json for row-level evidence; Turkish Markdown on stdout by default.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { endpointStats, evaluateTrial, evidenceCases, pairedOnly } from "./acoustic-endpoint-evidence-cases.mjs";

const base = new URL(process.env.AURA_TEST_BROWSER_URL);
assert.equal(base.protocol, "http:");
assert.equal(base.hostname, "127.0.0.1");
const localWorklet = await readFile(new URL("../../public/aura-pcm-worklet.js", import.meta.url));
const sha256 = createHash("sha256").update(localWorklet).digest("hex");
const { chromium } = await import(pathToFileURL(process.env.AURA_TEST_PLAYWRIGHT).href);
const browser = await chromium.launch({
  executablePath: process.env.AURA_TEST_CHROMIUM,
  headless: true,
  args: ["--no-sandbox", "--disable-background-networking", "--mute-audio"],
});

try {
  const local = await browser.newContext({ serviceWorkers: "block" });
  await local.route("**/*", route => new URL(route.request().url()).origin === base.origin &&
    new URL(route.request().url()).pathname === "/aura-pcm-worklet.js" ? route.continue() : route.abort("blockedbyclient"));
  const page = await local.newPage();
  const actualPage = await page.goto(new URL("/aura-pcm-worklet.js", base).href);
  assert.equal(actualPage.status(), 200);
  assert.equal(createHash("sha256").update(await actualPage.body()).digest("hex"), sha256,
    "The preview must serve the exact source worklet being tested.");
  const output = await page.evaluate(async (cases) => {
    const results = [];
    async function run(test, mode) {
      const rate = 16000, frames = test.length * 16;
      const ctx = new OfflineAudioContext(1, frames, rate);
      await ctx.audioWorklet.addModule("/aura-pcm-worklet.js");
      const source = ctx.createBufferSource();
      const buffer = ctx.createBuffer(1, frames, rate);
      const waveform = buffer.getChannelData(0);
      for (let i = 0; i < frames; i++) {
        const tick = i / 16;
        const segment = test.intervals.find(([start, end]) => tick >= start && tick < end);
        const amplitude = segment?.[2] ?? (test.floor && Math.floor(tick / 20) % 2 ? test.floor : 0);
        waveform[i] = amplitude * Math.sin(2 * Math.PI * 200 * i / rate);
      }
      source.buffer = buffer;
      const processor = new AudioWorkletNode(ctx, "aura-pcm-processor", {
        processorOptions: mode === "compact" ? { acousticEndpoint: "compact" } : {},
      });
      const finals = [];
      let packets = 0, fault = false, invalid = false;
      const settled = Promise.withResolvers();
      processor.port.onmessage = ({ data }) => {
        if (data.captureFault) {
          fault = true;
          settled.resolve();
          return;
        }
        if (!(data.frames instanceof ArrayBuffer) || data.frames.byteLength !== 6400) {
          invalid = true;
          settled.resolve();
          return;
        }
        packets++;
        if (data.end) finals.push({ endMs: packets * 100, measuredTailMs: data.quietTailMs,
          policy: data.endpointPolicy ?? null });
        if (packets === test.length / 100) settled.resolve();
      };
      source.connect(processor);
      processor.connect(ctx.destination);
      source.start();
      const scheduled = [[test.armAt, "arm"], [test.revokeAt, "revoke"], [test.disconnectAt, "disconnect"]]
        .filter(([at]) => typeof at === "number").sort(([a],[b]) => a-b)
        .map(([at, action]) => [ctx.suspend(at / 1000), action]);
      const rendering = ctx.startRendering();
      for (const [suspended, action] of scheduled) {
        await suspended;
        if (action === "disconnect") source.disconnect(processor);
        else {
          processor.port.postMessage({ type: "acoustic-endpoint-arm", armed: action === "arm" });
          // Give the worklet messaging task a turn while the sample clock
          // is paused. This does not alter any measured PCM boundaries.
          await new Promise(resolve => setTimeout(resolve, 8));
        }
        await ctx.resume();
      }
      const output = (await rendering).getChannelData(0);
      let watchdog;
      try {
        await Promise.race([settled.promise, new Promise((_, reject) => {
          watchdog = setTimeout(() => reject(new Error("PCM worklet did not settle: " + test.id + "/" + mode)), 3000);
        })]);
      } finally {
        clearTimeout(watchdog);
        processor.port.close();
      }
      if (invalid) throw new Error("Unrecognized worklet packet: " + test.id);
      if (finals.some(final => final.policy === "compact"
          && (final.measuredTailMs < 320 || final.measuredTailMs > 800 || final.measuredTailMs % 20))) {
        throw new Error("Out-of-contract quiet interval: " + test.id);
      }
      return { finals, packets, fault, silent: output.every(value => value === 0) };
    }
    for (const test of cases) for (const mode of ["standard", "compact"]) {
      results.push(await run(test, mode));
    }
    return { trials: results, implementation: navigator.userAgent };
  }, evidenceCases);

  const rows = evidenceCases.flatMap((test, i) => ["standard", "compact"].map((mode, j) =>
    evaluateTrial(test, mode, output.trials[i * 2 + j])));
  const controls = rows.filter(row => row.kind !== "command");
  for (const row of rows) assert.equal(row.silent, true, row.id);
  for (const row of controls) {
    if (row.kind === "fallback") {
      const baseline = controls.find(other => other.id === row.id && other.mode === "standard");
      assert.deepEqual(row.boundaries, baseline.boundaries, row.id);
      assert.ok(row.boundaries.length === 1 && row.policies.every(policy => policy === null) && !row.fault, row.id);
    } else {
      assert.deepEqual(row.boundaries, [], row.id);
      assert.equal(row.fault, row.kind === "disconnect", row.id);
    }
  }
  const commands = rows.filter(row => row.kind === "command");
  const groups = [...new Set(commands.map(row => row.category))];
  const comparison = groups.map(group => {
    const subset = commands.filter(row => row.category === group);
    return { group, standard: endpointStats(subset.filter(row => row.mode === "standard")),
      compact: endpointStats(subset.filter(row => row.mode === "compact")), paired: pairedOnly(subset) };
  });
  const result = {
    type: "fixed-amplitude-synthetic-no-audible-acceptance", workletSha256: sha256,
    browser: output.implementation, standard: endpointStats(commands.filter(row => row.mode === "standard")),
    compact: endpointStats(commands.filter(row => row.mode === "compact")),
    paired: pairedOnly(commands), controlTrials: controls.length, comparison, rows,
  };
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const cell = row => `${row.early}/${row.trials} erken · ${row.missing} eksik · ${row.duplicate} çift · ${row.p50 ?? "—"}/${row.p95 ?? "—"} ms`;
    console.log([
      "# AURA: konuşma bitişi için sentetik A/B",
      "",
      "Ölçüm yalnızca tarayıcıdaki gerçek çalışma koduna verilen yapay sinyalleri kapsar. Mikrofon, Türkçe konuşma, model, hoparlör veya ilk duyulan ses ölçülmedi.",
      "",
      "Erken: işaretli cümle sonundan önce paket kapandı. Yüzdelikler yalnız tek, zamanından önce gelmeyen son işaretlerdedir. Kazanç yalnız iki tarafta da uygun kalan aynı örneklerde hesaplandı.",
      "",
      result.compact.early > result.standard.early
        ? "Bu koşuda deneme modu erken bitişleri artırdı. Bu sonuç varsayılan yapmayı veya doğal konuşma için güvenilir saymayı desteklemiyor."
        : "Bu yapay koşuda gözlenen oran gerçek konuşmada hata olmayacağını göstermez.",
      "",
      "| Senaryo | Standart: erken/örnek, eksik, çift, p50/p95 | Deneme: erken/örnek, eksik, çift, p50/p95 | Eşleşen örnekler: p50 / p95 kazanç |",
      "| --- | --- | --- | --- |",
      ...[...comparison, { group: "Toplam", ...result }].map(row =>
        `| ${row.group} | ${cell(row.standard)} | ${cell(row.compact)} | ${row.paired.p50 ?? "—"} / ${row.paired.p95 ?? "—"} ms (${row.paired.pairs}) |`),
      "",
      `Onay geri alma, geç/eksik uyandırma, sessizlik, parazit ve bağlantı kesiği: ${result.controlTrials} kontrol geçti.`,
      `Kod SHA-256: ${sha256}`,
    ].join("\n"));
  }
} finally {
  await browser.close();
}
