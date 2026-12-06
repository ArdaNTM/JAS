import { isDesignColor, recordRevision, startDesign } from "./designRevision.ts";
import { lampBodyLength, lampSceneKey, LAMP_BODY_LENGTH, SHADE_WIDTH, type LampDesign, type LampHistory } from "./lampDesign.ts";

const FORMAT = "aura.lamp";
export const MAX_LAMP_PROJECT_BYTES = 1024;
export const LAMP_PROJECT_FILENAME = "aura-masa-lambasi.json";

type ProjectRejection = { kind: "size" | "invalid" | "read-error" };
export type LampProjectRead = { kind: "ready"; design: LampDesign } | ProjectRejection;

const record = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)));
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function decodeLamp(raw: unknown): LampDesign | null {
  if (!record(raw, ["color", "scale", "shadeWidth", "bodyLength", "arrangement"])) return null;
  const { color, scale, shadeWidth, bodyLength, arrangement } = raw;
  if (typeof color !== "string" || !isDesignColor(color) || !integer(scale, 50, 200) ||
      !integer(shadeWidth, SHADE_WIDTH.min, SHADE_WIDTH.max) ||
      !integer(bodyLength, LAMP_BODY_LENGTH.min, LAMP_BODY_LENGTH.max) ||
      (arrangement !== "assembled" && arrangement !== "separated")) return null;
  return { color, scale, shadeWidth, ...(bodyLength === LAMP_BODY_LENGTH.standard ? {} : { bodyLength }),
    ...(arrangement === "separated" ? { arrangement } : {}) };
}

function snapshot(design: LampDesign) {
  return { color: design.color, scale: design.scale, shadeWidth: design.shadeWidth, bodyLength: lampBodyLength(design),
    arrangement: design.arrangement ?? "assembled" };
}

export function serializeLampProject(design: LampDesign): string | null {
  const values = snapshot(design);
  return decodeLamp(values) ? JSON.stringify({ format: FORMAT, version: 1, design: values }, null, 2) + "\n" : null;
}

export async function readLampProject(file: Pick<Blob, "size" | "arrayBuffer">): Promise<LampProjectRead> {
  const size = file.size;
  if (!integer(size, 1, MAX_LAMP_PROJECT_BYTES)) return { kind: "size" };
  let bytes: ArrayBuffer;
  try { bytes = await file.arrayBuffer(); }
  catch { return { kind: "read-error" }; }
  if (bytes.byteLength !== size) return { kind: "invalid" };
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!record(value, ["format", "version", "design"]) || value.format !== FORMAT || value.version !== 1) return { kind: "invalid" };
    const design = decodeLamp(value.design);
    return design ? { kind: "ready", design } : { kind: "invalid" };
  } catch { return { kind: "invalid" }; }
}

/** App must still hold the exact baseline accepted during the preview. */
export function applyLampProject(current: LampHistory | null, expected: LampHistory | null, imported: LampDesign): LampHistory | null {
  if (current !== expected) return current;
  const validated = decodeLamp(snapshot(imported));
  if (!validated) return current;
  if (!current) return startDesign(validated);
  const key = (design: LampDesign) => lampSceneKey({ modelId: "lamp-v1", design });
  return key(current.current) === key(validated) ? current : recordRevision(current, validated);
}
