import { pcmBytes } from "./localTtsBenchmark.ts";

export const LOCAL_STT_FIXTURE = "Bugün hava durumu nasıl?";
type SyntheticWav = { mime_type?: unknown; audio_base64?: unknown };
type Sample = { mime_type: "audio/wav"; audio_base64: string };

function words(value: string) {
  return value.normalize("NFC").toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** One generated fixture, three serial recognitions. Retain times and count, never text or audio. */
export async function measureLocalStt(options: {
  signal: AbortSignal;
  synthesize: (text: string, signal: AbortSignal) => Promise<SyntheticWav>;
  transcribe: (sample: Sample, signal: AbortSignal) => Promise<{ text?: unknown; language?: unknown }>;
  now?: () => number;
}) {
  const { signal } = options;
  const now = options.now ?? (() => performance.now());
  signal.throwIfAborted();
  const wav = await options.synthesize(LOCAL_STT_FIXTURE, signal);
  signal.throwIfAborted();
  pcmBytes(wav);
  const asset: Sample = { mime_type: "audio/wav", audio_base64: wav.audio_base64 as string };
  const observations: number[] = [];
  let exactMatches = 0;
  for (let i = 0; i < 3; i++) {
    signal.throwIfAborted();
    const start = now();
    const result = await options.transcribe(asset, signal);
    const elapsed = now() - start;
    signal.throwIfAborted();
    if (!Number.isFinite(elapsed) || elapsed < 0 || !result || typeof result.text !== "string" ||
        result.text.length > 512 || result.language !== "tr") throw new Error("Geçerli Türkçe tanıma ölçümü alınamadı.");
    observations.push(Math.round(elapsed));
    if (words(result.text) === words(LOCAL_STT_FIXTURE)) exactMatches++;
  }
  return { firstRequestMs: observations[0], followingRequestMs: observations.slice(1), exactMatches };
}
