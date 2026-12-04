const REDUCTION = { light: 0.65, normal: 0.4, strong: 0.2 } as const;
const SPEECH = {
  single: [[400, 1400]],
  repeated: [[400, 1000], [1200, 1800]],
} as const;
export type DuckingStrength = keyof typeof REDUCTION;
export type DuckingScenario = keyof typeof SPEECH;
const ATTACK_MS = 150, RELEASE_MS = 450, SAMPLE_MS = 50;
export const DUCKING_LENGTH_MS = 2400;

/** Pure simulation. The envelope is not attached to any audio device. */
export function simulateLocalDucking(scenario: DuckingScenario, strength: DuckingStrength) {
  if (!Object.hasOwn(SPEECH, scenario) || !Object.hasOwn(REDUCTION, strength)) {
    throw new Error("Geçersiz ses önizlemesi.");
  }
  const intervals = SPEECH[scenario];
  const floor = REDUCTION[strength];
  let gain = 1;
  const samples: Array<{ timeMs: number; gain: number }> = [{ timeMs: 0, gain }];
  for (let timeMs = SAMPLE_MS; timeMs <= DUCKING_LENGTH_MS; timeMs += SAMPLE_MS) {
    const speaking = intervals.some(([start, end]) => timeMs > start && timeMs <= end);
    const step = (1 - floor) * SAMPLE_MS / (speaking ? ATTACK_MS : RELEASE_MS);
    gain = speaking ? Math.max(floor, gain - step) : Math.min(1, gain + step);
    samples.push({ timeMs, gain: Math.round(gain * 10000) / 10000 });
  }
  return { samples, intervals: intervals.map(([start, end]) => ({ start, end })), floor };
}
