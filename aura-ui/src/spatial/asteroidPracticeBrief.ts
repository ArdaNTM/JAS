export const PRACTICE_DENSITIES = ["calm", "normal", "dense"] as const;
export type PracticeDensity = typeof PRACTICE_DENSITIES[number];
export type AsteroidPracticeBrief = Readonly<{ density: PracticeDensity; layout: number }>;

export const PRACTICE_LABELS: Record<PracticeDensity, string> = {
  calm: "Sakin", normal: "Normal", dense: "Yoğun",
};
export const DEFAULT_PRACTICE_BRIEF: AsteroidPracticeBrief = Object.freeze({ density: "normal", layout: 1 });
export const PRACTICE_LAYOUTS = Array.from({ length: 16 }, (_, index) => index + 1);

export function reviewAsteroidPracticeBrief(density: unknown, layout: unknown): AsteroidPracticeBrief | null {
  if (typeof layout !== "number" || !PRACTICE_LAYOUTS.includes(layout)) return null;
  if (density !== "calm" && density !== "normal" && density !== "dense") return null;
  return Object.freeze({ density, layout });
}

export function asteroidPracticeRules(density: PracticeDensity) {
  switch (density) {
    case "calm": return { interval: 26, baseFall: 1.4, maxFall: 3.2 };
    case "dense": return { interval: 12, baseFall: 2, maxFall: 4.3 };
    default: return { interval: 17, baseFall: 1.7, maxFall: 4 };
  }
}
