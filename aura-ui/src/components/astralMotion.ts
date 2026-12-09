import type { AstralSignalMode } from "./astralSignals";

export const ASTRAL_FOCUS_SWEEP_MS = 640;

export const astralMotionOptions = [
  { id: "flow", label: "Akış", description: "Yanıt hazırlanırken halka akmaya devam eder." },
  { id: "focus", label: "Odak", description: "Durum değiştiğinde kısa bir geçiş olur, ardından halka durur." },
  { id: "still", label: "Sabit", description: "Durum yazısı ve işaretleri kalır; amblem ve halkalar hareket etmez." },
] as const;
export type AstralMotionId = typeof astralMotionOptions[number]["id"];
export const DEFAULT_ASTRAL_MOTION: AstralMotionId = "flow";

export function astralMotionName(id: AstralMotionId) {
  return astralMotionOptions.find(item => item.id === id)?.label ?? astralMotionOptions[0].label;
}

export function resolveAstralMotion(
  requested: AstralMotionId,
  systemReduced: boolean,
  sessionFixed: boolean,
): AstralMotionId {
  return systemReduced || sessionFixed ? "still" : requested;
}

/**
 * What the person can see, not merely the committed profile. System colors
 * use a static SVG; demo step changes under those colors are still possible
 * and are not motion of the live emblem.
 */
export function astralDisplayedMotion(requested: AstralMotionId, {
  systemReduced, fixed, forcedColors,
}: { systemReduced: boolean; fixed: boolean; forcedColors: boolean }) {
  const actual = resolveAstralMotion(requested, systemReduced || forcedColors, fixed);
  const reasons = [
    ...(systemReduced ? ["Sistem ayarı hareketi azaltıyor."] : []),
    ...(fixed ? ["Bu sekmede hareket sabitlendi."] : []),
    ...(forcedColors ? ["Sistem renklerinde halka sabit çizilir."] : []),
  ];
  return {
    id: actual,
    label: astralMotionName(actual),
    selection: astralMotionName(requested),
    differs: actual !== requested,
    reasons: reasons.join(" "),
  };
}

export function astralWorkMotion(profile: AstralMotionId, mode: AstralSignalMode, elapsedSeconds: number) {
  const work = mode === "processing" || mode === "responding";
  if (!work || profile === "still") return { clock: 0, continues: false };
  if (profile === "flow") return { clock: elapsedSeconds, continues: true };
  const time = Math.min(1, Math.max(0, elapsedSeconds * 1000 / ASTRAL_FOCUS_SWEEP_MS));
  // One short 80-degree sweep, easing as it settles into a fixed pose.
  return { clock: 2 * (1 - (1 - time) ** 3), continues: time < 1 };
}

export const astralMotionDemoSteps = [
  { mode: "idle", duration: 450, tip: "İşaret sabit; AURA bir görev yürütmüyor." },
  { mode: "wake", duration: 850, tip: "İki yandaki kısa işaretler uyandırma sözünün beklendiğini gösterir." },
  { mode: "listening", duration: 800, tip: "İki yandaki kavisler etkin dinlemeyi gösterir." },
  { mode: "processing", duration: 1400, tip: "Karşılıklı yaylar yanıtın hazırlandığını gösterir; ilerleme yüzdesi değildir." },
  { mode: "speaking", duration: 1000, tip: "Üst ve alt işaretler sesli yanıtı gösterir." },
] as const satisfies readonly { mode: AstralSignalMode; duration: number; tip: string }[];

export const ASTRAL_DEMO_DURATION = astralMotionDemoSteps.reduce((sum, step) => sum + step.duration, 0);

export function astralDemoFrame(elapsedMilliseconds: number) {
  const total = Number.isFinite(elapsedMilliseconds) ? Math.max(0, elapsedMilliseconds) : 0;
  let remainder = total;
  for (const [index, step] of astralMotionDemoSteps.entries()) {
    if (remainder < step.duration) return { index, elapsed: remainder / 1000, complete: false, untilNext: step.duration - remainder };
    remainder -= step.duration;
  }
  return { index: astralMotionDemoSteps.length - 1, elapsed: 0, complete: true, untilNext: 0 };
}

/** A delayed browser callback may advance one named example, not skip others. */
export function heldAstralDemoFrame(index: number, elapsedMilliseconds: number) {
  const step = astralMotionDemoSteps[index];
  if (!step) return { index: 0, elapsed: 0, complete: false, untilNext: astralMotionDemoSteps[0].duration };
  const time = Number.isFinite(elapsedMilliseconds) ? Math.max(0, elapsedMilliseconds) : 0;
  if (time < step.duration) return { index, elapsed: time / 1000, complete: false, untilNext: step.duration - time };
  const next = astralMotionDemoSteps[index + 1];
  return next ? { index: index + 1, elapsed: 0, complete: false, untilNext: next.duration }
    : { index, elapsed: 0, complete: true, untilNext: 0 };
}
