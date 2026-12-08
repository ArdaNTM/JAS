import type { AstralSignalMode } from "./astralSignals";

export const ASTRAL_BAND_FLOOR = .035;
const RETENTION_MS = 350;
const BAND_COUNT = 64;

function expectedSource(mode: AstralSignalMode) {
  return mode === "listening" ? "microphone" : mode === "speaking" ? "playback" : null;
}

/** Bounded, visual-only spectrum; unrelated or silent samples never prolong it. */
export function createAstralLiveBands() {
  const values = new Float32Array(BAND_COUNT);
  let sampleMode: AstralSignalMode | null = null;
  let expiresAt = -Infinity;
  return {
    accept(mode: AstralSignalMode, source: string, bands: readonly number[], now: number) {
      const expected = expectedSource(mode);
      if (!expected || expected !== source || bands.length !== BAND_COUNT || !Number.isFinite(now)) return false;
      if (!bands.some(value => Number.isFinite(value) && value >= ASTRAL_BAND_FLOOR)) return false;
      for (let i = 0; i < BAND_COUNT; i++) {
        const sample = bands[i];
        values[i] = Number.isFinite(sample) ? Math.max(0, Math.min(1, sample)) : 0;
      }
      sampleMode = mode;
      expiresAt = now + RETENTION_MS;
      return true;
    },
    read(mode: AstralSignalMode, now: number) {
      return mode === sampleMode && now < expiresAt ? values : null;
    },
    remaining(now: number) { return Math.max(0, expiresAt - now); },
    reset() { values.fill(0); sampleMode = null; expiresAt = -Infinity; },
  };
}
