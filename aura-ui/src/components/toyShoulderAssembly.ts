import { parseTurkishMeasure } from "../spatial/turkishMeasure.ts";
import { type ToyRobotHistory } from "./toyRobotDesign.ts";
import { recordRevision } from "./designRevision.ts";

export const DEFAULT_SHOULDER_WIDTH = 90;
export const SHOULDER_FRAME_ID = "toy.body";
export const SHOULDER_SOCKETS = [
  { id: "toy.shoulder.left", side: -1, label: "Sol omuz bağlantısı", armId: "toy.arm.left" },
  { id: "toy.shoulder.right", side: 1, label: "Sağ omuz bağlantısı", armId: "toy.arm.right" },
] as const;
export type ShoulderReview = Readonly<{ origin: ToyRobotHistory; before: number; after: number }>;

export function validShoulderWidth(width: unknown): width is number {
  return typeof width === "number" && Number.isInteger(width) && width >= 90 && width <= 150;
}

export function previewShoulderWidth(history: ToyRobotHistory, raw: string): ShoulderReview | null {
  if (raw.length > 48 || /[\r\n]/u.test(raw)) return null;
  const parsed = parseTurkishMeasure(raw.toLocaleLowerCase("tr-TR").normalize("NFC").trim());
  if (parsed === null) return null;
  const after = Math.round(Number(parsed.replace(",", ".")) * 100);
  if (!validShoulderWidth(after)) return null;
  return { origin: history, before: history.current.shoulderWidth ?? DEFAULT_SHOULDER_WIDTH, after };
}

export function applyShoulderWidth(history: ToyRobotHistory, review: ShoulderReview): ToyRobotHistory {
  if (review.origin !== history || !validShoulderWidth(review.after) ||
      review.before !== (history.current.shoulderWidth ?? DEFAULT_SHOULDER_WIDTH) || review.before === review.after) return history;
  const { shoulderWidth: _previous, ...design } = history.current;
  return recordRevision(history, review.after === DEFAULT_SHOULDER_WIDTH ? design : { ...design, shoulderWidth: review.after });
}
