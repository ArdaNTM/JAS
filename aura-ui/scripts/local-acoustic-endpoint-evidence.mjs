/** Run the shipped capture worklet against explicitly selected offline PCM. */
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  assessEndpointClip, EndpointEvidenceError, endpointEvidenceReport, FRAME_SAMPLES, openEndpointInput,
  SAMPLE_RATE, validateObservedFrames,
} from "./lib/local-acoustic-endpoint-evidence.mjs";

const ORIGIN = "http://127.0.0.1:49147";
const TEST_DOCUMENT = ORIGIN + "/";
const WORKLET_FILE = new URL("../public/aura-pcm-worklet.js", import.meta.url);

const HELP = [
  "Kullanım: node scripts/local-acoustic-endpoint-evidence.mjs --dizin MUTLAK --chromium MUTLAK --playwright MUTLAK --onay",
  "seçilen dizin: ses-etiketleri.json ve yalnız açıkça listelenen yerel PCM16 WAV dosyaları.",
  "--onay: Bu kayıtları bu cihazda incelemeye yetkim ve gereken kişilerin izni var; sayısal özet oluştur.",
  "Yalnız sabit enerji sonlandırıcısı ölçülür. Mikrofon, hoparlör, uyandırma, yankı, sözcük tanıma ve model kullanılmaz.",
  "Varsayılan sessizlik eşiği ve üretim kaynakları değişmez. Ham ses, metin, dosya adı ve kişi bilgisi rapora girmez.",
].join("\n");

async function installedPath(value, execute = false) {
  if (typeof value !== "string" || !isAbsolute(value) || value.startsWith("//") || value.startsWith("\\\\")) {
    throw new EndpointEvidenceError("Önceden kurulu ve yerel tarayıcı aracı için mutlak yol gir.");
  }
  try {
    await access(value, execute ? constants.X_OK : constants.R_OK);
    if (!(await stat(value)).isFile()) throw Error();
  } catch { throw new EndpointEvidenceError("Önceden kurulu yerel tarayıcı aracı bulunamadı."); }
  return value;
}

async function withinBrowserDeadline(operation, timeout) {
  let timer;
  try {
    return await Promise.race([operation, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new EndpointEvidenceError(
        "Yerel ses işleyicisi zamanında tamamlanmadı; rapor oluşturulmadı.")), timeout);
    })]);
  } finally { clearTimeout(timer); }
}

async function observeClip(page, pcm, samples, workletSource) {
  // The transfer is directly to the owned browser process in volatile
  // memory, never through an HTTP request, a file, or browser storage.
  const encoded = pcm.toString("base64");
  return page.evaluate(async ({ encoded, samples, sampleRate, blockSamples, workletSource }) => {
    const data = atob(encoded);
    if (data.length !== samples * 2) throw Error("PCM");
    const context = new OfflineAudioContext(1, samples, sampleRate);
    const moduleUrl = URL.createObjectURL(new Blob([workletSource], { type: "text/javascript" }));
    try { await context.audioWorklet.addModule(moduleUrl); }
    finally { URL.revokeObjectURL(moduleUrl); }
    const input = context.createBuffer(1, samples, sampleRate);
    const floats = input.getChannelData(0);
    for (let i = 0; i < samples; i++) {
      const pair = data.charCodeAt(2 * i) | data.charCodeAt(2 * i + 1) << 8;
      floats[i] = (pair > 32767 ? pair - 65536 : pair) / 32768;
    }

    const source = context.createBufferSource();
    source.buffer = input;
    const processor = new AudioWorkletNode(context, "aura-pcm-processor");
    const expected = samples / blockSamples;
    const ends = [];
    let blocks = 0;
    let faults = 0;
    const allFrames = Promise.withResolvers();
    const timeout = setTimeout(() => allFrames.reject(Error("Frames")), 3000);
    processor.onprocessorerror = () => allFrames.reject(Error("Worklet"));
    processor.port.onmessage = ({ data: packet }) => {
      if (!packet || typeof packet.end !== "boolean" || !(packet.frames instanceof ArrayBuffer)
        || packet.frames.byteLength !== blockSamples * 4 || packet.endFrame !== (blocks + 1) * blockSamples
        || packet.captureFault) {
        faults++;
        allFrames.reject(Error("Contract"));
        return;
      }
      blocks++;
      if (packet.end) ends.push([packet.endFrame, packet.quietTailMs]);
      if (blocks === expected) allFrames.resolve();
    };
    // This graph renders to a zero-only memory buffer. Never use navigator
    // media devices or a hardware AudioContext for either input or output.
    source.connect(processor);
    processor.connect(context.destination);
    source.start();
    try {
      const [rendered] = await Promise.all([context.startRendering(), allFrames.promise]);
      const zero_render = rendered.length === samples && rendered.getChannelData(0).every(sample => sample === 0);
      return { blocks, faults, ends, zero_render };
    } finally {
      clearTimeout(timeout);
      processor.port.close();
      processor.disconnect();
      source.disconnect();
    }
  }, { encoded, samples, sampleRate: SAMPLE_RATE, blockSamples: FRAME_SAMPLES, workletSource });
}

export async function collectEndpointEvidence({ directory, executable, playwright, confirmed }) {
  if (confirmed !== true) throw new EndpointEvidenceError("Açık yerel onay olmadan hiçbir ses dosyası okunmadı.");
  const chosen = await openEndpointInput(directory);
  const localTools = await Promise.all([installedPath(executable, true), installedPath(playwright)]);
  const worklet = await readFile(WORKLET_FILE);
  if (!worklet.length || worklet.length > 32_768) throw new EndpointEvidenceError("Yerel ses işleyicisi hazır değil.");
  const source = new TextDecoder("utf-8", { fatal: true }).decode(worklet);
  if (!Buffer.from(source, "utf8").equals(worklet)) throw new EndpointEvidenceError("Yerel ses işleyicisi doğrulanamadı.");
  const sha = createHash("sha256").update(worklet).digest("hex");
  let browser;
  try {
    const { chromium } = await import(pathToFileURL(localTools[1]).href);
    browser = await chromium.launch({
      executablePath: localTools[0], headless: true, timeout: 8000, args: [
        "--no-sandbox", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--mute-audio",
        "--host-resolver-rules=MAP * ~NOTFOUND",
      ],
    });
    const isolated = await browser.newContext({ serviceWorkers: "block", permissions: [], acceptDownloads: false });
    let blocked = 0;
    await isolated.route("**/*", route => {
      const request = route.request();
      if (request.method() === "GET" && request.url() === TEST_DOCUMENT) return route.fulfill({
        status: 200, contentType: "text/html; charset=utf-8",
        headers: {
          "Content-Security-Policy": "default-src 'none'; script-src blob:; worker-src blob:; connect-src 'none'",
          "Cache-Control": "no-store",
          "Permissions-Policy": "microphone=(), camera=(), speaker-selection=()",
        },
        body: "<!doctype html><meta charset=utf-8><title>AURA yerel enerji sonu denemesi</title>",
      });
      blocked++;
      return route.abort();
    });
    try {
      const page = await isolated.newPage();
      await page.goto(TEST_DOCUMENT, { timeout: 5000, waitUntil: "domcontentloaded" });
      const results = [];
      for (const clip of chosen.selection) {
        const { pcm, samples } = await chosen.read(clip);
        let observed;
        try {
          observed = await withinBrowserDeadline(observeClip(page, pcm, samples, source), 6500);
        } finally {
          pcm.fill(0); // Keep no CLI-managed input buffer following this trial.
        }
        const markers = validateObservedFrames(observed, samples);
        results.push({ category: clip.category, result: assessEndpointClip(clip, markers) });
      }
      if (blocked) throw new EndpointEvidenceError("Yerel deneme beklenmedik bir ağ isteğini durdurdu; rapor oluşturulmadı.");
      return endpointEvidenceReport(results, sha, browser.version());
    } finally { await isolated.close(); }
  } catch (error) {
    if (error instanceof EndpointEvidenceError) throw error;
    throw new EndpointEvidenceError("Yalıtılmış tarayıcıda enerji sonu denemesi doğrulanamadı; rapor oluşturulmadı.");
  } finally { await browser?.close().catch(() => undefined); }
}

async function main(args) {
  try {
    const { values } = parseArgs({ args, allowPositionals: false, strict: true, options: {
      dizin: { type: "string" }, chromium: { type: "string" }, playwright: { type: "string" },
      onay: { type: "boolean" }, yardim: { type: "boolean" },
    } });
    if (values.yardim) { console.log(HELP); return 0; }
    if (values.onay !== true) throw new EndpointEvidenceError("Açık yerel onay olmadan hiçbir ses dosyası okunmadı.");
    if (!values.dizin || !values.chromium || !values.playwright) throw new EndpointEvidenceError("Dizin ve kurulu tarayıcı yolları gerekli.");
    const report = await collectEndpointEvidence({
      directory: values.dizin, executable: values.chromium, playwright: values.playwright, confirmed: values.onay,
    });
    console.log(JSON.stringify(report, null, 2));
    return 0;
  } catch (error) {
    // The safe error messages contain no source paths, raw labels or bytes.
    console.error(error instanceof EndpointEvidenceError ? error.message : "Yerel deneme seçenekleri geçersiz. --yardim kullan.");
    return 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
