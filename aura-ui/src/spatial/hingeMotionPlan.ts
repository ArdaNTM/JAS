export const HINGE_MAX_DEGREES = 75;
export const HINGE_MIN_MS = 500;
export const HINGE_MAX_MS = 4000;
type Keyframe = Readonly<{ ms: number; degrees: number }>;
export type HingeMotionPlan = Readonly<{ keyframes: readonly [Keyframe, Keyframe, Keyframe]; durationMs: number }>;
type HingeReview = { kind: "ready"; plan: HingeMotionPlan } | { kind: "angle" | "duration" };

export function planHingeMotion(degrees: number, durationMs: number): HingeMotionPlan | null {
  if (!Number.isInteger(degrees) || degrees < 0 || degrees > HINGE_MAX_DEGREES ||
      !Number.isInteger(durationMs) || durationMs < HINGE_MIN_MS || durationMs > HINGE_MAX_MS ||
      durationMs % 100 !== 0) return null;
  const keyframes = Object.freeze([
    Object.freeze({ ms: 0, degrees: 0 }),
    Object.freeze({ ms: durationMs / 2, degrees }),
    Object.freeze({ ms: durationMs, degrees: 0 }),
  ] as const);
  return Object.freeze({ keyframes, durationMs });
}

export function reviewHingeMotion(angle: string, seconds: string): HingeReview {
  const clean = angle.trim();
  const degrees = /^[0-9]{1,2}$/.test(clean) ? Number(clean) : -1;
  if (degrees < 0 || degrees > HINGE_MAX_DEGREES) return { kind: "angle" };
  const time = /^([0-4])(?:[.,]([0-9]))?$/.exec(seconds.trim());
  const ms = time ? Number(time[1]) * 1000 + Number(time[2] ?? "0") * 100 : 0;
  const plan = planHingeMotion(degrees, ms);
  return plan ? { kind: "ready", plan } : { kind: "duration" };
}

export function hingeAngleAt(plan: HingeMotionPlan, ms: number) {
  if (!Number.isFinite(ms) || ms < 0 || ms > plan.durationMs) return null;
  const [, peak] = plan.keyframes;
  const step = ms <= peak.ms ? ms / peak.ms : (plan.durationMs - ms) / peak.ms;
  return step * peak.degrees;
}
