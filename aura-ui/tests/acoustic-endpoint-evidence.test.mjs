import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { link, lstat, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  assessEndpointClip, checkedEndpointWav, endpointEvidenceReport, openEndpointInput, parseEndpointManifest, validateObservedFrames,
} from "../scripts/lib/local-acoustic-endpoint-evidence.mjs";
import { collectEndpointEvidence } from "../scripts/local-acoustic-endpoint-evidence.mjs";
import { good, knownFailures, makeSelection, manifest, pcm16Fixture } from "./helpers/acoustic-endpoint-evidence-fixtures.mjs";

const exec = promisify(execFile);
const CLI = fileURLToPath(new URL("../scripts/local-acoustic-endpoint-evidence.mjs", import.meta.url));
const WORKLET = new URL("../public/aura-pcm-worklet.js", import.meta.url);
const fixtureHash = "ab".repeat(32);
const version = "149.0.7827.0";
const fmt = data => Buffer.from(JSON.stringify(data));
const one = good[0].row;
const parse = data => parseEndpointManifest(fmt(data));

test("an explicit local choice is needed before opening either audio files or browser tools", async () => {
  const fake = "/not-a-checked-path-sensitive-marker";
  await assert.rejects(collectEndpointEvidence({ directory: fake, executable: fake, playwright: fake }),
    /Açık yerel onay olmadan hiçbir ses dosyası okunmadı/u);
  await assert.rejects(exec(process.execPath, [CLI, "--dizin", fake]), error => {
    assert.equal(error.code, 2);
    assert.match(error.stderr, /Açık yerel onay/);
    assert.equal(error.stdout, "");
    assert.ok(!error.stderr.includes(fake));
    return true;
  });
  const result = await exec(process.execPath, [CLI, "--yardim"]);
  assert.match(result.stdout, /Yalnız sabit enerji sonlandırıcısı/);
});

test("strict manifest allows no extra data, duplicate decoded keys, traversal, secrets or ambiguous marks", () => {
  const labelled = parse(manifest([one]));
  assert.deepEqual(labelled[0].labels[0], { start: 3200, end: 7520, pauses: [] });
  assert.ok(Object.isFrozen(labelled) && Object.isFrozen(labelled[0].labels[0]));
  const valid = JSON.stringify(manifest([one]));
  assert.throws(() => parseEndpointManifest(Buffer.from(valid.replace('"surum":1', '"surum":0,"s\\u0075rum":1'))), /birden fazla/);
  assert.throws(() => parseEndpointManifest(Buffer.from(valid.replace('"son":7520', '"son":1,"s\\u006fn":7520'))), /birden fazla/);
  for (const changed of [
    { ...manifest([one]), dil: "en-US" },
    { ...manifest([one]), yerel_inceleme: false },
    { ...manifest([one]), transcript: "should-not-be-read" },
    manifest([]), manifest([one, one]), manifest(Array(21).fill(one)),
    ...["../evil.wav", "alt/evil.wav", "önem.wav", ".one.wav", "con.wav", "c:evil.wav", "https://example.com/a.wav"]
      .map(dosya => manifest([{ ...one, dosya }])),
    manifest([{ ...one, tur: "ortam" }]), manifest([{ ...one, tur: "ardisik" }]),
    manifest([{ ...one, tur: "duraklamali" }]),
    manifest([{ ...one, bitisler: [{ baslangic: 3200, son: 3150, ic_duraklar: [] }] }]),
    manifest([{ ...one, bitisler: [{ ...one.bitisler[0], ic_duraklar: [[3200, 7500]] }] }]),
    manifest([{ ...one, bitisler: [{ ...one.bitisler[0], ic_duraklar: [[4000, 5000], [4300, 4800]] }] }]),
    manifest([{ ...one, bitisler: [{ ...one.bitisler[0], ic_duraklar: [[4000, 7500]], cumle: "private" }] }]),
    manifest([{ ...good[3].row, bitisler: good[3].row.bitisler.toReversed() }]),
  ]) assert.throws(() => parse(changed));
  assert.throws(() => parseEndpointManifest(Buffer.alloc(12_289)), /boyut sınırını/);
  assert.throws(() => parseEndpointManifest(Buffer.from([0xff, 0xfd])), /UTF-8/);
});

test("canonical PCM16 WAV limits and labels reject alternate formats and truncated tail", () => {
  const labels = parse(manifest([one]))[0].labels;
  assert.equal(checkedEndpointWav(good[0].wav, labels), 32_000);
  for (const [offset, value] of [[4, 100], [16, 40], [20, 3], [22, 2], [24, 48_000], [28, 96_000], [32, 4], [34, 24], [40, 100]]) {
    const bad = Buffer.from(good[0].wav);
    bad.writeUInt16LE(value > 65535 ? 1000 : value, offset);
    assert.throws(() => checkedEndpointWav(bad, labels), /PCM16/);
  }
  assert.throws(() => checkedEndpointWav(good[0].wav.subarray(0, -2), labels), /PCM16/);
  assert.throws(() => checkedEndpointWav(pcm16Fixture(2101), labels), /100 ms/);
  assert.throws(() => checkedEndpointWav(pcm16Fixture(1000), labels), /2–12/);
  assert.throws(() => checkedEndpointWav(pcm16Fixture(12100), labels), /boyutu/);
  assert.throws(() => checkedEndpointWav(good[0].wav, [{ start: 100, end: 25000 }]), /800 ms/);
});

test("exact directory and one manifest only: symlinks, duplicate WAV bytes, unknown files are not admitted", async t => {
  const duplicate = { row: { ...good[0].row, dosya: "other.wav" }, wav: good[0].wav };
  const dir = await makeSelection([good[0], duplicate]);
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "unrelated-secret.txt"), "must not be read");
  const input = await openEndpointInput(dir);
  await assert.rejects(input.read(Object.freeze({ ...input.selection[0] })), /Seçilmemiş/);
  const loaded = await input.read(input.selection[0]);
  assert.equal(loaded.pcm.length, 64000);
  await assert.rejects(input.read(input.selection[1]), /Aynı ses içeriği/);
  const linkPath = join(dir, "link");
  await symlink(dir, linkPath, "junction");
  await assert.rejects(openEndpointInput(linkPath), /bağlantısız/);
  assert.ok((await lstat(linkPath)).isSymbolicLink());
  await rm(join(dir, duplicate.row.dosya));
  await link(join(dir, good[0].row.dosya), join(dir, duplicate.row.dosya));
  await assert.rejects(input.read(input.selection[1]), /normal ve sınırlı/);
  if (process.platform !== "win32") {
    await rm(join(dir, duplicate.row.dosya));
    await symlink(join(dir, good[0].row.dosya), join(dir, duplicate.row.dosya));
    await assert.rejects(input.read(input.selection[1]), /normal ve sınırlı/);
  }
  assert.deepEqual((await readdir(dir)).sort(), [good[0].row.dosya, "link", "other.wav", "ses-etiketleri.json", "unrelated-secret.txt"].sort());
});

test("runtime observation accepts only exact ordered marker contract and verified zero output", () => {
  const observed = { blocks: 20, faults: 0, ends: [[16_000, 500]], zero_render: true };
  assert.deepEqual(validateObservedFrames(observed, 32_000), [[16_000, 500]]);
  for (const change of [
    { blocks: 19 }, { faults: 1 }, { zero_render: false }, { raw_pcm: "ignored?no" },
    { ends: [[16000, 300]] }, { ends: [[16001, 500]] }, { ends: [[16000, 500], [16000, 700]] },
    { ends: [[32000, 700], [28800, 500]] }, { ends: [[33600, 700]] }, { ends: [[1600, 500, "hidden"]] },
  ]) assert.throws(() => validateObservedFrames({ ...observed, ...change }, 32_000), /ölçüm|protokol/);
});

test("early and duplicate boundaries never enter favorable percentile evidence; ambient is not a false wake", () => {
  const clip = parse(manifest([knownFailures[0].row]))[0];
  const notClean = assessEndpointClip(clip, [[1600, 500], [17600, 500], [35200, 500]]);
  assert.deepEqual(notClean, { expected: 1, matched: [], preEnd: 1, insidePause: 1, missing: 0, unpaired: 1, ambient: 0 });
  const duplicate = assessEndpointClip(clip, [[35200, 500], [41600, 500]]);
  assert.equal(duplicate.unpaired, 1);
  assert.deepEqual(duplicate.matched, []);
  const missed = assessEndpointClip(clip, []);
  assert.equal(missed.missing, 1);
  const ambient = parse(manifest([good[4].row]))[0];
  const room = assessEndpointClip(ambient, [[24000, 500]]);
  assert.equal(room.ambient, 1);
  assert.equal(room.preEnd + room.unpaired + room.missing, 0);
  const summary = endpointEvidenceReport([{ category: ambient.category, result: room }], fixtureHash, version);
  assert.equal(summary.etiketlerle_uyum, "degerlendirme_yok");
  assert.equal(summary.uyandirma_yanko_ve_asr_olculdu, false);
});

test("nearest-rank p95 is held back below 20 qualified rows and no per-case fields leave memory", () => {
  const item = index => ({ category: "kisa", result: { expected: 1, preEnd: 0, insidePause: 0,
    missing: 0, unpaired: 0, ambient: 0, matched: [{ samples: 8000 + index * 16, tailMs: 500 }] } });
  const summarize = count => endpointEvidenceReport(Array.from({ length: count }, (_, n) => item(n + 1)), fixtureHash, version);
  const short = summarize(19);
  assert.equal(short.toplam.son_sesli_ornekten_isarete_ms.p50, 510);
  assert.equal(short.toplam.son_sesli_ornekten_isarete_ms.p95, null);
  const enough = summarize(20);
  assert.equal(enough.toplam.son_sesli_ornekten_isarete_ms.p95, 519);
  assert.equal(enough.etiketlerle_uyum, "bu_etiketlerle_uyumlu");
  const output = JSON.stringify(enough);
  assert.doesNotMatch(output, /ses-etiketleri|matched|secret|\.wav|file:/);
  assert.throws(() => endpointEvidenceReport([], "file:///private", version));
  assert.throws(() => endpointEvidenceReport([], fixtureHash, "untrusted-tool-version"));
});

const browser = process.env.AURA_TEST_CHROMIUM;
const playwright = process.env.AURA_TEST_PLAYWRIGHT;
test("installed Chromium actually renders the shipped energy worklet with safe and deliberately false endpoints", {
  skip: !browser || !playwright ? "Set the already-installed AURA_TEST_CHROMIUM and AURA_TEST_PLAYWRIGHT tool paths" : false,
  timeout: 30_000,
}, async t => {
  const input = await makeSelection(good);
  const adversarial = await makeSelection(knownFailures);
  t.after(() => Promise.all([input, adversarial].map(dir => rm(dir, { recursive: true, force: true }))));
  async function throughActualCommand(directory) {
    const previous = (await readdir(directory)).sort();
    const { stdout, stderr } = await exec(process.execPath, [CLI, "--dizin", directory,
      "--chromium", browser, "--playwright", playwright, "--onay"], { timeout: 12_000 });
    assert.equal(stderr, "");
    assert.deepEqual((await readdir(directory)).sort(), previous, "no recordings, per-input logs or report written beside sources");
    assert.doesNotMatch(stdout, /\.wav|secret|ses-etiketleri|\/tmp|https?:|pcm_base64/);
    return JSON.parse(stdout);
  }
  const exact = createHash("sha256").update(await readFile(WORKLET)).digest("hex");
  const pass = await throughActualCommand(input);
  assert.equal(pass.isleyici_sha256, exact);
  assert.equal(pass.etiketlerle_uyum, "bu_etiketlerle_uyumlu");
  assert.equal(pass.toplam.temiz_gecikme_ornekleri, 5);
  assert.deepEqual(pass.gruplar.kisa.son_sesli_ornekten_isarete_ms, { p50: 530, p95: null });
  assert.deepEqual(pass.gruplar.duraklamali.son_sesli_ornekten_isarete_ms, { p50: 520, p95: null });
  assert.deepEqual(pass.gruplar.yumusak_son.son_sesli_ornekten_isarete_ms, { p50: 80, p95: null });
  assert.deepEqual(pass.gruplar.ardisik.uretilen_sessizlik_bloklari, { "500_ms": 1, "700_ms": 1 });
  assert.equal(pass.gruplar.ortam.ortam_enerji_isareti, 1);
  assert.equal(pass.toplam.erken_bitis + pass.toplam.eksik_bitis, 0);

  const observed = await throughActualCommand(adversarial);
  assert.equal(observed.etiketlerle_uyum, "aykiri_isaretler_var");
  assert.equal(observed.gruplar.duraklamali.ic_durakta_bitis, 1);
  assert.equal(observed.gruplar.duraklamali.temiz_gecikme_ornekleri, 0);
  assert.equal(observed.gruplar.yumusak_son.erken_bitis, 1);
  assert.equal(observed.gruplar.kisa.eksik_bitis, 1);
  assert.equal(observed.gruplar.ardisik.eksik_bitis, 1);
  assert.equal(observed.uyandirma_yanko_ve_asr_olculdu, false);
  assert.equal(observed.ses_yaniti_veya_sunucu_gecikmesi_olculdu, false);
  assert.equal(observed.mikrofon || observed.hoparlor || observed.ses_ve_metin_saklandi, false);
});
