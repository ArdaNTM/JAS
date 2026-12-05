import { pcmBytes } from "./localTtsBenchmark.ts";

export const LOCAL_STT_FIXTURE = "Bugün hava durumu nasıl?";
export const LOCAL_STT_CORPUS = Object.freeze([
  LOCAL_STT_FIXTURE,
  "Işıklar söndü mü?",
  "Öğleden önce küçük bir yürüyüşe çıkacağım.",
] as const);
type SyntheticWav = { mime_type?: unknown; audio_base64?: unknown };
type Sample = { mime_type: "audio/wav"; audio_base64: string };

function words(value: string) {
  return value.normalize("NFC").toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
}

/** Bounded word-level Levenshtein distance, using one dynamic programming row. */
function wordEdits(reference: readonly string[], actual: readonly string[]) {
  const row = Array.from({ length: reference.length + 1 }, (_, index) => index);
  for (const token of actual) {
    let diagonal = row[0];
    row[0]++;
    for (let index = 1; index < row.length; index++) {
      const above = row[index];
      row[index] = Math.min(row[index - 1] + 1, above + 1, diagonal + Number(token !== reference[index - 1]));
      diagonal = above;
    }
  }
  return row[reference.length];
}

/** Three serial recognitions: one repeated fixture or a short fixed corpus. Return aggregates only. */
export async function measureLocalStt(options: {
  signal: AbortSignal;
  profile?: "repeat" | "corpus";
  synthesize: (text: string, signal: AbortSignal) => Promise<SyntheticWav>;
  transcribe: (sample: Sample, signal: AbortSignal) => Promise<{ text?: unknown; language?: unknown }>;
  now?: () => number;
}) {
  const { signal } = options;
  const now = options.now ?? (() => performance.now());
  const fixtures = options.profile === "corpus" ? LOCAL_STT_CORPUS
    : [LOCAL_STT_FIXTURE, LOCAL_STT_FIXTURE, LOCAL_STT_FIXTURE];
  const observations: number[] = [];
  let previousFixture: string | null = null;
  let asset: Sample | undefined;
  let exactMatches = 0, wordErrors = 0, referenceWords = 0;
  for (const fixture of fixtures) {
    signal.throwIfAborted();
    if (!asset || fixture !== previousFixture) {
      const wav = await options.synthesize(fixture, signal);
      signal.throwIfAborted();
      pcmBytes(wav);
      asset = { mime_type: "audio/wav", audio_base64: wav.audio_base64 as string };
      previousFixture = fixture;
    }
    const reference = words(fixture);
    referenceWords += reference.length;
    const start = now();
    const result = await options.transcribe(asset, signal);
    const elapsed = now() - start;
    signal.throwIfAborted();
    if (!Number.isFinite(elapsed) || elapsed < 0 || !result || typeof result.text !== "string" ||
        result.text.length > 512 || result.language !== "tr") throw new Error("Geçerli Türkçe tanıma ölçümü alınamadı.");
    observations.push(Math.round(elapsed));
    const edits = wordEdits(reference, words(result.text));
    if (edits === 0) exactMatches++;
    wordErrors += edits;
  }
  return { firstRequestMs: observations[0], followingRequestMs: observations.slice(1), exactMatches,
    wordErrors, referenceWords };
}
