import { DEFAULT_SHOULDER_WIDTH, validShoulderWidth } from "./toyShoulderAssembly.ts";
import { isDesignColor, MAX_PAST_REVISIONS } from "./designRevision.ts";
import { MAX_TOY_ARM_ANGLE, TOY_ARM_IDS } from "./toyArmOperation.ts";
import type { ToyRobot, ToyRobotHistory } from "./toyRobotDesign.ts";

const FORMAT = "aura.toy-robot";
export const MAX_TOY_PROJECT_BYTES = 8 * 1024;
export const TOY_PROJECT_FILENAME = "aura-oyuncak-robot.json";

const record = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)));
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function decodeDesign(raw: unknown): ToyRobot | null {
  if (!record(raw, ["color", "scale", "arms"]) && !record(raw, ["color", "scale", "arms", "shoulderWidth"])) return null;
  const { color, scale, arms, shoulderWidth } = raw;
  if (Object.hasOwn(raw, "shoulderWidth") && (!validShoulderWidth(shoulderWidth) || shoulderWidth === DEFAULT_SHOULDER_WIDTH)) return null;
  if (typeof color !== "string" || !isDesignColor(color) || !integer(scale, 50, 200) || !record(arms, TOY_ARM_IDS)) return null;
  const [leftId, rightId] = TOY_ARM_IDS;
  const left = arms[leftId], right = arms[rightId];
  return integer(left, 0, MAX_TOY_ARM_ANGLE) && integer(right, 0, MAX_TOY_ARM_ANGLE)
    ? { color, scale, arms: { [leftId]: left, [rightId]: right }, ...(validShoulderWidth(shoulderWidth) ? { shoulderWidth } : {}) } : null;
}

function decodeHistory(raw: unknown): ToyRobotHistory | null {
  if (!record(raw, ["current", "past", "future"]) || !Array.isArray(raw.past) || !Array.isArray(raw.future) ||
      raw.past.length + raw.future.length > MAX_PAST_REVISIONS) return null;
  const current = decodeDesign(raw.current);
  if (!current) return null;
  const past: ToyRobot[] = [], future: ToyRobot[] = [];
  for (const [source, target] of [[raw.past, past], [raw.future, future]] as const) {
    for (const value of source) {
      const design = decodeDesign(value);
      if (!design) return null;
      target.push(design);
    }
  }
  return { current, past, future };
}

export function serializeToyRobotProject(history: ToyRobotHistory): string | null {
  const validated = decodeHistory(history);
  return validated ? JSON.stringify({ format: FORMAT, version: 1, revision: validated }, null, 2) + "\n" : null;
}

export type ToyProjectRead =
  | { kind: "ready"; history: ToyRobotHistory }
  | { kind: "size" | "invalid" | "read-error" };

export async function readToyRobotProject(file: Pick<Blob, "size" | "arrayBuffer">): Promise<ToyProjectRead> {
  if (file.size < 1 || file.size > MAX_TOY_PROJECT_BYTES) return { kind: "size" };
  let bytes: ArrayBuffer;
  try { bytes = await file.arrayBuffer(); }
  catch { return { kind: "read-error" }; }
  if (bytes.byteLength !== file.size || bytes.byteLength > MAX_TOY_PROJECT_BYTES) return { kind: "invalid" };
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!record(value, ["format", "version", "revision"]) || value.format !== FORMAT || value.version !== 1) return { kind: "invalid" };
    const history = decodeHistory(value.revision);
    return history ? { kind: "ready", history } : { kind: "invalid" };
  } catch { return { kind: "invalid" }; }
}
