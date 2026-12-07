import { normalizeDesignBrief } from "./designRevision.ts";
import { parseTurkishMeasure } from "../spatial/turkishMeasure.ts";

export const TOY_ARM_IDS = ["toy.arm.left", "toy.arm.right"] as const;
export type ToyArmId = (typeof TOY_ARM_IDS)[number];
export type ToyArmPose = Readonly<Record<ToyArmId, number>>;
export const DEFAULT_TOY_ARM_POSE: ToyArmPose = { "toy.arm.left": 0, "toy.arm.right": 0 };
export type ToyArmOperation = { kind: "set-shoulder-angle"; partId: ToyArmId; angleDegrees: number };
export const MAX_TOY_ARM_ANGLE = 60;

const small = ["sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const tens = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış"];
const spokenAngles = new Map(Array.from({ length: MAX_TOY_ARM_ANGLE + 1 }, (_, value) => {
  const name = value < 10 ? small[value] : tens[Math.floor(value / 10)] + (value % 10 ? " " + small[value % 10] : "");
  return [name, value];
}));

export type ToyArmPitchOperation = { kind: "set-shoulder-pitch"; partId: ToyArmId; angleDegrees: number };

export function parseToyArmPitch(raw: string): ToyArmPitchOperation | "invalid" | null {
  const text = normalizeDesignBrief(raw);
  if (!/^(?:oyuncak robotun )?(?:(?:sol|sağ) )?(?:kolu|kolunu) x ekseninde\b/u.test(text)) return null;
  if (raw.length > 120 || /[\r\n]/u.test(raw)) return "invalid";
  const match = /^(?:oyuncak robotun )?(sol|sağ) (?:kolu|kolunu) x ekseninde (?:(eksi) )?(-?\d{1,2}|[a-zçğıöşü]+(?: [a-zçğıöşü]+)?) derece döndür(?:; (sol|sağ) kola dokunma)?$/u.exec(text);
  if (!match || match[4] === match[1] || (match[2] && match[3].startsWith("-"))) return "invalid";
  const amount = /^-?\d+$/u.test(match[3]) ? Number(match[3]) : spokenAngles.get(match[3]);
  const degrees = amount === undefined ? Number.NaN : (match[2] ? -amount : amount);
  if (!validToyArmPitch(degrees)) return "invalid";
  return { kind: "set-shoulder-pitch", partId: match[1] === "sol" ? "toy.arm.left" : "toy.arm.right", angleDegrees: degrees || 0 };
}

export const validToyArmPitch = (degree: unknown): degree is number =>
  typeof degree === "number" && Number.isInteger(degree) && Math.abs(degree) <= MAX_TOY_ARM_ANGLE;

/** Pitch is around the authored shoulder-parent X axis. Keep the existing side raise independent. */
export function changeToyArmPitch(current: ToyArmPose, operation: ToyArmPitchOperation): ToyArmPose {
  const { kind, partId, angleDegrees } = operation;
  if (kind !== "set-shoulder-pitch" || !TOY_ARM_IDS.includes(partId) || !validToyArmPitch(angleDegrees)
    || current[partId] === angleDegrees) return current;
  return { ...current, [partId]: angleDegrees };
}

/** Text is intent only: never evaluated as code or handed to a tool. */
export type ToyArmQuestion = { kind: "choose-arm"; angleDegrees: number };

export const DEFAULT_TOY_ARM_LENGTH: ToyArmPose = { "toy.arm.left": 100, "toy.arm.right": 100 };
export const validToyArmLength = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 80 && value <= 140;
type ArmLengthAmount = { mode: "absolute" | "relative"; percent: number };
export type ToyArmLengthOperation = { kind: "set-arm-length"; partId: ToyArmId; amount: ArmLengthAmount };
type ToyArmLengthRequest = { kind: "arm-length"; target: ToyArmId | "unspecified"; amount?: ArmLengthAmount | "invalid" };

const armSide = (side: string | undefined) => side === "sol" ? "toy.arm.left" : side === "sağ" ? "toy.arm.right" : "unspecified";

function inspectArmLength(text: string): ToyArmLengthRequest | null {
  const relative = /^(?:(?:onu|bunu)|(?:oyuncak robotun )?(?:(sol|sağ) )?(?:kolu|kolunu)) (?:(biraz)|(?:yüzde |% *)(.+))? *(uzat|kısalt)$/u.exec(text);
  const absolute = /^(?:oyuncak robotun )?(?:(sol|sağ) )?kolun uzunluğunu (?:yüzde |% *)(.+) (?:yap|olarak ayarla)$/u.exec(text);
  const matched = relative ?? absolute;
  if (!matched) return null;
  const target = armSide(matched[1]);
  const rawAmount = relative ? relative[3] : absolute?.[2];
  if (!rawAmount) return { kind: "arm-length", target };
  const measure = parseTurkishMeasure(rawAmount);
  const percent = measure === null ? Number.NaN : Number(measure);
  const amount: ToyArmLengthRequest["amount"] = relative
    ? Number.isInteger(percent) && percent >= 1 && percent <= 40
      ? { mode: "relative", percent: relative[4] === "uzat" ? percent : -percent } : "invalid"
    : validToyArmLength(percent) ? { mode: "absolute", percent } : "invalid";
  return { kind: "arm-length", target, amount };
}

export function changeToyArmLength(current: ToyArmPose, operation: ToyArmLengthOperation): ToyArmPose | null {
  const { partId, amount } = operation;
  if (!TOY_ARM_IDS.includes(partId) || !validToyArmLength(current[partId])) return null;
  const next = amount.mode === "absolute" ? amount.percent
    : amount.mode === "relative" && Number.isInteger(amount.percent) && Math.abs(amount.percent) >= 1 && Math.abs(amount.percent) <= 40
      ? Math.round(current[partId] * (100 + amount.percent) / 100) : Number.NaN;
  if (!validToyArmLength(next)) return null;
  return next === current[partId] ? current : { ...current, [partId]: next };
}

export function inspectToyArmBrief(raw: string): ToyArmOperation | ToyArmQuestion | ToyArmLengthRequest | "invalid" | null {
  const text = normalizeDesignBrief(raw);
  if (raw.length <= 120 && !/[\r\n]/u.test(raw)) {
    const length = inspectArmLength(text);
    if (length) return length;
  }
  if (!/^(?:oyuncak robotun )?(?:(?:sol|sağ) )?(?:kolu|kolunu)\b/u.test(text)) return null;
  if (raw.length > 120 || /[\r\n]/.test(raw)) return "invalid";
  const match = /^(?:oyuncak robotun )?(?:(sol|sağ) )?(?:kolu|kolunu) (?:yukarı )?(\d{1,2}|[a-zçğıöşü]+(?: [a-zçğıöşü]+)?) derece (?:kaldır|ayarla|yap)$/u.exec(text);
  if (!match) return "invalid";
  const angleDegrees = /^\d+$/.test(match[2]) ? Number(match[2]) : spokenAngles.get(match[2]);
  if (angleDegrees === undefined || angleDegrees > MAX_TOY_ARM_ANGLE) return "invalid";
  if (!match[1]) return { kind: "choose-arm", angleDegrees };
  return { kind: "set-shoulder-angle", partId: match[1] === "sol" ? "toy.arm.left" : "toy.arm.right", angleDegrees };
}

export function parseToyArmOperation(raw: string): ToyArmOperation | "ambiguous" | "invalid" | null {
  const request = inspectToyArmBrief(raw);
  if (request === null || (request !== "invalid" && request.kind === "arm-length")) return null;
  if (request === "invalid") return "invalid";
  return request.kind === "choose-arm" ? "ambiguous" : request;
}

export function parseToyArmChoice(raw: string): ToyArmId | null {
  if (raw.length > 35 || /[\r\n]/.test(raw)) return null;
  const match = /^(sol|sağ) kolu(?: seç)?$/u.exec(normalizeDesignBrief(raw));
  return match ? match[1] === "sol" ? "toy.arm.left" : "toy.arm.right" : null;
}

export function resolveToyArmChoice<T extends object>(
  pending: { revision: T; question: ToyArmQuestion } | null,
  activeRevision: T | null,
  partId: ToyArmId,
): ToyArmOperation | null {
  if (!pending || activeRevision !== pending.revision || !TOY_ARM_IDS.includes(partId)) return null;
  const angleDegrees = pending.question.angleDegrees;
  if (!Number.isInteger(angleDegrees) || angleDegrees < 0 || angleDegrees > MAX_TOY_ARM_ANGLE) return null;
  return { kind: "set-shoulder-angle", partId, angleDegrees };
}

export function changeToyArmPose(current: ToyArmPose, operation: ToyArmOperation): ToyArmPose {
  const {kind, partId, angleDegrees} = operation;
  if (kind !== "set-shoulder-angle" || !(partId === "toy.arm.left" || partId === "toy.arm.right")
    || !Number.isInteger(angleDegrees) || angleDegrees < 0 || angleDegrees > MAX_TOY_ARM_ANGLE
    || current[partId] === angleDegrees) return current;
  return { ...current, [partId]: angleDegrees };
}
