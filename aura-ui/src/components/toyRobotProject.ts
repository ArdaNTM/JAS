import { DEFAULT_SHOULDER_WIDTH, validShoulderWidth } from "./toyShoulderAssembly.ts";
import { isDesignColor, MAX_PAST_REVISIONS } from "./designRevision.ts";
import { MAX_TOY_ARM_ANGLE, TOY_ARM_IDS, validToyArmPitch, validToyArmLength } from "./toyArmOperation.ts";
import type { ToyRobot, ToyRobotHistory } from "./toyRobotDesign.ts";

const FORMAT = "aura.toy-robot";
export const MAX_TOY_PROJECT_BYTES = 8 * 1024;
export const TOY_PROJECT_FILENAME = "aura-oyuncak-robot.json";

const record = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)));
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function decodeDesign(raw: unknown, version: 1 | 2 | 3): ToyRobot | null {
  if (!raw || typeof raw !== "object") return null;
  const keys = ["color", "scale", "arms"];
  if (Object.hasOwn(raw, "shoulderWidth")) keys.push("shoulderWidth");
  if (version >= 2 && Object.hasOwn(raw, "armPitch")) keys.push("armPitch");
  if (version === 3 && Object.hasOwn(raw, "armLength")) keys.push("armLength");
  if (!record(raw, keys)) return null;
  const { color, scale, arms, shoulderWidth, armPitch, armLength } = raw;
  if (Object.hasOwn(raw, "shoulderWidth") && (!validShoulderWidth(shoulderWidth) || shoulderWidth === DEFAULT_SHOULDER_WIDTH)) return null;
  if (typeof color !== "string" || !isDesignColor(color) || !integer(scale, 50, 200) || !record(arms, TOY_ARM_IDS)) return null;
  const [leftId, rightId] = TOY_ARM_IDS;
  const left = arms[leftId], right = arms[rightId];
  if (!integer(left, 0, MAX_TOY_ARM_ANGLE) || !integer(right, 0, MAX_TOY_ARM_ANGLE)) return null;
  const base = { color, scale, arms: { [leftId]: left, [rightId]: right }, ...(validShoulderWidth(shoulderWidth) ? { shoulderWidth } : {}) };
  let design: ToyRobot = base;
  if (Object.hasOwn(raw, "armPitch")) {
    if (!record(armPitch, TOY_ARM_IDS)) return null;
    const pitchLeft = armPitch[leftId], pitchRight = armPitch[rightId];
    if (!validToyArmPitch(pitchLeft) || !validToyArmPitch(pitchRight) || (!pitchLeft && !pitchRight)) return null;
    design = { ...design, armPitch: { [leftId]: pitchLeft, [rightId]: pitchRight } };
  }
  if (Object.hasOwn(raw, "armLength")) {
    if (!record(armLength, TOY_ARM_IDS)) return null;
    const lengthLeft = armLength[leftId], lengthRight = armLength[rightId];
    if (!validToyArmLength(lengthLeft) || !validToyArmLength(lengthRight) || (lengthLeft === 100 && lengthRight === 100)) return null;
    design = { ...design, armLength: { [leftId]: lengthLeft, [rightId]: lengthRight } };
  }
  return design;
}

function decodeHistory(raw: unknown, version: 1 | 2 | 3): ToyRobotHistory | null {
  if (!record(raw, ["current", "past", "future"]) || !Array.isArray(raw.past) || !Array.isArray(raw.future) ||
      raw.past.length + raw.future.length > MAX_PAST_REVISIONS) return null;
  const current = decodeDesign(raw.current, version);
  if (!current) return null;
  const past: ToyRobot[] = [], future: ToyRobot[] = [];
  for (const [source, target] of [[raw.past, past], [raw.future, future]] as const) {
    for (const value of source) {
      const design = decodeDesign(value, version);
      if (!design) return null;
      target.push(design);
    }
  }
  return { current, past, future };
}

const requiredVersion = (history: ToyRobotHistory) => {
  const all = [history.current, ...history.past, ...history.future];
  return all.some(design => design.armLength !== undefined) ? 3 : all.some(design => design.armPitch !== undefined) ? 2 : 1;
};

export function serializeToyRobotProject(history: ToyRobotHistory): string | null {
  const validated = decodeHistory(history, 3);
  return validated ? JSON.stringify({ format: FORMAT, version: requiredVersion(validated), revision: validated }, null, 2) + "\n" : null;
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
    if (!record(value, ["format", "version", "revision"]) || value.format !== FORMAT || (value.version !== 1 && value.version !== 2 && value.version !== 3)) return { kind: "invalid" };
    const history = decodeHistory(value.revision, value.version);
    return history && value.version === requiredVersion(history) ? { kind: "ready", history } : { kind: "invalid" };
  } catch { return { kind: "invalid" }; }
}
