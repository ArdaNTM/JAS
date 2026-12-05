import { normalizeDesignBrief } from "./designRevision.ts";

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

/** Text is intent only: never evaluated as code or handed to a tool. */
export type ToyArmQuestion = { kind: "choose-arm"; angleDegrees: number };

export function inspectToyArmBrief(raw: string): ToyArmOperation | ToyArmQuestion | "invalid" | null {
  const text = normalizeDesignBrief(raw);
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
  if (request === null) return null;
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
