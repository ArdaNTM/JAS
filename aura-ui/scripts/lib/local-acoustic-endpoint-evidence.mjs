/** Offline acceptance for the *energy* endpoint. This is not a wake, ASR,
 * pronunciation, human voice, or endpoint-to-speaker latency measurement. */
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";

export const SAMPLE_RATE = 16_000;
export const FRAME_SAMPLES = 1_600;
export const MAX_SAMPLES = SAMPLE_RATE * 12;
const MIN_SAMPLES = SAMPLE_RATE * 2;
const MANIFEST_LIMIT = 12_288;
export const MAX_CASES = 20;
const MAX_TURNS = 4;
const MAX_PAUSES = 4;
const CLIP_PATTERN = /^[a-z0-9][a-z0-9_-]{0,30}\.wav$/u;
const CATEGORIES = ["kisa", "duraklamali", "yumusak_son", "ardisik", "ortam"];
const SHA = /^[a-f0-9]{64}$/u;

export class EndpointEvidenceError extends Error {}

function reject(message) { throw new EndpointEvidenceError(message); }
function exact(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function safeInt(value, low, high) {
  return Number.isSafeInteger(value) && value >= low && value <= high;
}

function rejectDuplicateJsonObjectKeys(text) {
  // JSON.parse has already validated the grammar. This pass only tracks
  // decoded object names before selecting any audio. Aliased Unicode escape
  // spellings must not silently override an owner's earlier mark.
  const keyOrContainer = /"(?:[^"\\]|\\.)*"|[{}\[\]:,]/gu;
  const stack = [];
  let priorString;
  for (const match of text.matchAll(keyOrContainer)) {
    const token = match[0];
    if (token[0] === '"') {
      priorString = token;
      continue;
    }
    if (token === "{" || token === "[") {
      stack.push(token === "{" ? new Set() : null);
      if (stack.length > 12) reject("Etiket belgesinin yapısı çok derin.");
    } else if (token === "}" || token === "]") {
      stack.pop();
    } else if (token === ":" && priorString !== undefined) {
      const current = stack.at(-1);
      const key = JSON.parse(priorString);
      if (!current || current.has(key)) reject("Bir etiket alanı birden fazla kez yazılmış.");
      current.add(key);
    }
    priorString = undefined;
  }
}

function readLabels(value) {
  // No free text, participant names, links or user notes accepted in this format.
  if (!exact(value, ["dosya", "tur", "bitisler"]) || typeof value.dosya !== "string"
    || !CLIP_PATTERN.test(value.dosya) || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\.wav$/u.test(value.dosya) || !CATEGORIES.includes(value.tur)
    || !Array.isArray(value.bitisler) || value.bitisler.length > MAX_TURNS) reject("Bir ses etiketinin biçimi geçersiz.");
  if ((value.tur === "ortam" && value.bitisler.length !== 0)
    || (value.tur === "ardisik" && value.bitisler.length < 2)
    || (!["ortam", "ardisik"].includes(value.tur) && value.bitisler.length !== 1)) {
    reject("Ses türü ile işaretlenen konuşma sayısı uyuşmuyor.");
  }
  let earlier = 0;
  let pauseCount = 0;
  const labels = value.bitisler.map(entry => {
    if (!exact(entry, ["baslangic", "son", "ic_duraklar"]) || !safeInt(entry.baslangic, earlier, MAX_SAMPLES - 1)
      || !safeInt(entry.son, entry.baslangic + 1, MAX_SAMPLES)
      || !Array.isArray(entry.ic_duraklar) || entry.ic_duraklar.length > MAX_PAUSES) {
      reject("Konuşma sınırları ya da iç duraklar geçersiz.");
    }
    earlier = entry.son;
    let lastPause = entry.baslangic;
    const pauses = entry.ic_duraklar.map(pair => {
      if (!Array.isArray(pair) || pair.length !== 2 || !safeInt(pair[0], lastPause + 1, entry.son - 1)
        || !safeInt(pair[1], pair[0] + 1, entry.son - 1)) reject("İç duraklar sıralı ve konuşmanın içinde olmalı.");
      lastPause = pair[1];
      pauseCount++;
      return Object.freeze([...pair]);
    });
    return Object.freeze({ start: entry.baslangic, end: entry.son, pauses: Object.freeze(pauses) });
  });
  if (value.tur === "duraklamali" && pauseCount === 0) reject("Duraklamalı bir örnekte en az bir iç durak işaretlenmeli.");
  return Object.freeze({ filename: value.dosya, category: value.tur, labels: Object.freeze(labels) });
}

export function parseEndpointManifest(input) {
  if (!(input instanceof Uint8Array) || !input.length || input.length > MANIFEST_LIMIT) reject("Etiket belgesi boş veya boyut sınırını aştı.");
  let data, text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(input);
    data = JSON.parse(text);
  } catch { reject("Etiket belgesi geçerli bir UTF-8 JSON dosyası değil."); }
  rejectDuplicateJsonObjectKeys(text);
  if (!exact(data, ["surum", "dil", "yerel_inceleme", "ornekler"]) || data.surum !== 1 || data.dil !== "tr-TR"
    || data.yerel_inceleme !== true || !Array.isArray(data.ornekler) || !data.ornekler.length || data.ornekler.length > MAX_CASES) {
    reject("Türkçe etiket belgesi, örnek sayısı veya yerel inceleme işareti geçersiz.");
  }
  const clips = data.ornekler.map(readLabels);
  if (new Set(clips.map(clip => clip.filename)).size !== clips.length) reject("Aynı ses dosyası iki kez seçilemez.");
  return Object.freeze(clips);
}

export function checkedEndpointWav(input, labels) {
  if (!(input instanceof Uint8Array) || input.length < 44 || input.length > 44 + 2 * MAX_SAMPLES) reject("WAV boyutu sınırı dışında.");
  const tag = start => String.fromCharCode(...input.subarray(start, start + 4));
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const number = (at, width = 4) => width === 4 ? view.getUint32(at, true) : view.getUint16(at, true);
  if (tag(0) !== "RIFF" || number(4) !== input.length - 8 || tag(8) !== "WAVE" || tag(12) !== "fmt "
    || number(16) !== 16 || number(20, 2) !== 1 || number(22, 2) !== 1 || number(24) !== SAMPLE_RATE
    || number(28) !== SAMPLE_RATE * 2 || number(32, 2) !== 2 || number(34, 2) !== 16
    || tag(36) !== "data" || number(40) !== input.length - 44 || (input.length - 44) % 2 !== 0) {
    reject("WAV, ek bölümsüz 16 kHz tek kanallı PCM16 olmalı.");
  }
  const samples = (input.length - 44) / 2;
  if (!safeInt(samples, MIN_SAMPLES, MAX_SAMPLES) || samples % FRAME_SAMPLES !== 0) {
    reject("WAV 2–12 saniye ve tam 100 ms bloklar halinde olmalı.");
  }
  for (const entry of labels) {
    // At least the stock 700 ms tail plus a block is present after the final
    // true endpoint. Never turn a truncated input file into a missed final.
    if (entry.end > samples - 8 * FRAME_SAMPLES) reject("İşaretli konuşmadan sonra en az 800 ms kayıt kalmalı.");
  }
  return samples;
}

async function smallOrdinaryFile(root, leaf, limit) {
  let handle;
  try {
    const path = join(root, leaf);
    const before = await lstat(path);
    if (!before.isFile() || before.nlink !== 1 || await realpath(path) !== path || before.size > limit || before.size < 1) {
      reject("Seçilen dizinde normal ve sınırlı bir dosya gerekli.");
    }
    handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const exactFile = await handle.stat();
    const same = (left, right) => left.ino === right.ino && left.dev === right.dev && left.size === right.size
      && left.nlink === right.nlink && left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs;
    if (!exactFile.isFile() || !same(before, exactFile)) reject("Dosya okuma sırasında değişti.");
    const buffer = Buffer.alloc(exactFile.size);
    let cursor = 0;
    while (cursor < buffer.length) {
      const { bytesRead } = await handle.read(buffer, cursor, buffer.length - cursor, cursor);
      if (!bytesRead) reject("Dosya okuma sırasında değişti.");
      cursor += bytesRead;
    }
    if (!same(before, await handle.stat())) reject("Dosya okuma sırasında değişti.");
    return buffer;
  } catch (error) {
    if (error instanceof EndpointEvidenceError) throw error;
    reject("Açıkça seçilen yerel dosya okunamadı.");
  } finally { await handle?.close().catch(() => undefined); }
}

export async function openEndpointInput(directory) {
  if (typeof directory !== "string" || !isAbsolute(directory) || directory.startsWith("//") || directory.startsWith("\\\\")) {
    reject("Yalnız bu cihazdaki mutlak bir dizin seçilebilir.");
  }
  let root;
  try {
    root = await realpath(directory);
    if (!(await lstat(directory)).isDirectory() || relative(root, directory) !== "") reject("Dizin yerel, normal ve bağlantısız olmalı.");
  } catch (error) {
    if (error instanceof EndpointEvidenceError) throw error;
    reject("Seçilen yerel dizin okunamadı.");
  }
  const manifest = parseEndpointManifest(await smallOrdinaryFile(root, "ses-etiketleri.json", MANIFEST_LIMIT));
  const seen = new Set();
  return {
    selection: manifest,
    async read(clip) {
      if (!manifest.includes(clip)) reject("Seçilmemiş ses dosyası okunamaz.");
      const wav = await smallOrdinaryFile(root, clip.filename, 44 + 2 * MAX_SAMPLES);
      const samples = checkedEndpointWav(wav, clip.labels);
      const fingerprint = createHash("sha256").update(wav).digest("hex");
      if (seen.has(fingerprint)) reject("Aynı ses içeriği ikinci bir örnek olarak kullanılamaz.");
      seen.add(fingerprint);
      return { samples, pcm: wav.subarray(44) };
    },
  };
}

export function validateObservedFrames(observed, totalSamples) {
  const count = totalSamples / FRAME_SAMPLES;
  if (!exact(observed, ["blocks", "faults", "ends", "zero_render"])
    || observed.blocks !== count || observed.faults !== 0 || observed.zero_render !== true
    || !Array.isArray(observed.ends) || observed.ends.length > count) reject("Gerçek ses işleyicisinden sıralı ve sessiz bir ölçüm alınamadı.");
  let earlier = 0;
  for (const marker of observed.ends) {
    if (!Array.isArray(marker) || marker.length !== 2 || !safeInt(marker[0], earlier + FRAME_SAMPLES, totalSamples)
      || marker[0] % FRAME_SAMPLES || ![500, 700].includes(marker[1])) reject("Ses işleyicisi bitiş protokolü beklenen biçimde değil.");
    earlier = marker[0];
  }
  return observed.ends;
}

export function assessEndpointClip(clip, markers) {
  if (clip.category === "ortam") {
    // An energy marker on ambient content is not a false acoustic wake.
    return { expected: 0, matched: [], preEnd: 0, insidePause: 0, missing: 0, unpaired: 0, ambient: markers.length };
  }
  const result = { expected: clip.labels.length, matched: [], preEnd: 0, insidePause: 0, missing: 0, unpaired: 0, ambient: 0 };
  const accounted = new Set();
  for (const [position, label] of clip.labels.entries()) {
    const nextStart = clip.labels[position + 1]?.start ?? Infinity;
    const early = [];
    const after = [];
    for (const [index, [at, tailMs]] of markers.entries()) {
      if (at >= label.start && at < label.end) {
        early.push(at);
        accounted.add(index);
      } else if (at >= label.end && at < nextStart) {
        after.push({ at, tailMs, index });
        accounted.add(index);
      }
    }
    result.preEnd += early.length;
    result.insidePause += early.filter(at => label.pauses.some(([from, to]) => at >= from && at < to)).length;
    if (!after.length) result.missing++;
    // A clipped utterance cannot contribute favorable samples even if a
    // second marker eventually follows the intended natural ending.
    if (after.length === 1 && !early.length) result.matched.push({
      samples: after[0].at - label.end,
      tailMs: after[0].tailMs,
    });
    result.unpaired += Math.max(0, after.length - 1);
  }
  result.unpaired += markers.length - accounted.size;
  return result;
}

function nearestRank(values, percentile) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * percentile) - 1] / (SAMPLE_RATE / 1000);
}
function reportGroup(rows) {
  const entry = {
    dosya_sayisi: rows.length, etiketli_bitis: 0, sonrasi_isaretli_bitis: 0, eksik_bitis: 0,
    erken_bitis: 0, ic_durakta_bitis: 0, eslesmeyen_isaret: 0, ortam_enerji_isareti: 0,
    temiz_gecikme_ornekleri: 0, son_sesli_ornekten_isarete_ms: { p50: null, p95: null },
    uretilen_sessizlik_bloklari: { "500_ms": 0, "700_ms": 0 },
  };
  const samples = [];
  for (const row of rows) {
    entry.etiketli_bitis += row.expected;
    entry.eksik_bitis += row.missing;
    entry.sonrasi_isaretli_bitis += row.expected - row.missing;
    entry.erken_bitis += row.preEnd;
    entry.ic_durakta_bitis += row.insidePause;
    entry.eslesmeyen_isaret += row.unpaired;
    entry.ortam_enerji_isareti += row.ambient;
    for (const item of row.matched) {
      samples.push(item.samples);
      entry.uretilen_sessizlik_bloklari[item.tailMs + "_ms"]++;
    }
  }
  entry.temiz_gecikme_ornekleri = samples.length;
  if (samples.length) entry.son_sesli_ornekten_isarete_ms.p50 = nearestRank(samples, .50);
  if (samples.length >= 20) entry.son_sesli_ornekten_isarete_ms.p95 = nearestRank(samples, .95);
  return entry;
}

export function endpointEvidenceReport(checkedRows, workletSha, chromiumVersion) {
  if (!SHA.test(workletSha) || !/^\d{2,3}\.\d{1,4}\.\d{1,8}\.\d{1,8}$/u.test(chromiumVersion)) {
    reject("Ses işleyicisinin veya tarayıcının kaynak izi doğrulanamadı.");
  }
  const all = reportGroup(checkedRows.map(entry => entry.result));
  return {
    bicim: "aura.yerel-enerji-sonu-denemesi.v1", tur: "yalniz-yazilim",
    dil: "tr-TR", hiz: "16_kHz", yuzdelik_yontemi: "en_yakin_sira", isleyici_sha256: workletSha, chromium_surumu: chromiumVersion,
    mikrofon: false, hoparlor: false, uyandirma_yanko_ve_asr_olculdu: false,
    ses_yaniti_veya_sunucu_gecikmesi_olculdu: false, ses_ve_metin_saklandi: false,
    toplam: all,
    gruplar: Object.fromEntries(CATEGORIES.map(category => [
      category, reportGroup(checkedRows.filter(entry => entry.category === category).map(entry => entry.result)),
    ])),
    etiketlerle_uyum: all.etiketli_bitis === 0 ? "degerlendirme_yok"
      : all.erken_bitis || all.eksik_bitis || all.eslesmeyen_isaret ? "aykiri_isaretler_var" : "bu_etiketlerle_uyumlu",
  };
}
