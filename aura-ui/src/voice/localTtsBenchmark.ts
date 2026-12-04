/** Fixed, non-private input. These timings do not measure microphone or playback. */
export const LOCAL_TTS_FIXTURE = "Merhaba. Bugün AURA'nın Türkçe ses üretimini ölçüyoruz.";
type Synthesized = { mime_type?: unknown; audio_base64?: unknown };
const MAX_BASE64 = 2_000_000;

export function pcmBytes(result: Synthesized) {
  const wav = result.audio_base64;
  if (result.mime_type !== "audio/wav" || typeof wav !== "string"
      || wav.length > MAX_BASE64 || wav.length < 60) throw new Error("Geçerli yerel WAV alınamadı.");
  const bytes = atob(wav);
  const u16 = (i: number) => bytes.charCodeAt(i) + bytes.charCodeAt(i + 1) * 256;
  const u32 = (i: number) => u16(i) + u16(i + 2) * 65536;
  if (bytes.slice(0, 4) !== "RIFF" || bytes.slice(8, 12) !== "WAVE" || u32(4) !== bytes.length - 8) {
    throw new Error("Geçerli yerel WAV alınamadı.");
  }
  let hasFormat = false;
  for (let i = 12; i + 8 <= bytes.length; ) {
    const size = u32(i + 4);
    const id = bytes.slice(i, i + 4);
    const end = i + 8 + size;
    if (end > bytes.length) break;
    if (id === "fmt " && size >= 16) hasFormat = u16(i + 8) === 1;
    if (id === "data" && hasFormat && size > 0) return size;
    i = end + (size % 2);
  }
  throw new Error("Geçerli yerel PCM alınamadı.");
}

export async function measureLocalTts(options: {
  signal: AbortSignal;
  synthesize: (text: string, signal: AbortSignal) => Promise<Synthesized>;
  now?: () => number;
}) {
  const now = options.now ?? (() => performance.now());
  const samples: number[] = [];
  for (let index = 0; index < 3; index++) {
    options.signal.throwIfAborted();
    const start = now();
    const reply = await options.synthesize(LOCAL_TTS_FIXTURE, options.signal);
    const duration = now() - start;
    options.signal.throwIfAborted();
    if (!Number.isFinite(duration) || duration < 0) throw new Error("Ölçüm saati geçersiz.");
    pcmBytes(reply);
    samples.push(Math.round(duration));
  }
  return { firstRequestMs: samples[0], followingRequestMs: samples.slice(1) };
}
