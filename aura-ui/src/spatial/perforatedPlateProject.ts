import { reviewPerforatedContourPlate, type PerforatedContourPlate } from "./localContourPlate.ts";
import { inspectPerforatedPlate } from "./perforatedPlateValidation.ts";

const SCHEMA = "aura-dekoratif-iki-delikli-plaka";
const UNIT = "0.01 mm";
export const MAX_PERFORATED_PROJECT_BYTES = 2048;
const invalid = () => new Error("Bu dosya geçerli bir AURA iki delikli plaka projesi değil.");
const decimal = (n: number) => String(n / 100).replace(".", ",");
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

export type LocalPerforatedProject = Readonly<{
  rings: readonly [string, string, string]; depth: string; plate: PerforatedContourPlate;
  surface: ReturnType<typeof inspectPerforatedPlate>;
}>;

function ringText(ring: unknown): string {
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > 16) throw invalid();
  return ring.map(point => {
    if (!Array.isArray(point) || point.length !== 2 || !point.every(n => integer(n, -25000, 25000))) throw invalid();
    return point.map(decimal).join("; ");
  }).join("\n");
}

function validate(rings: unknown, thickness: unknown): LocalPerforatedProject {
  if (!Array.isArray(rings) || rings.length !== 3 || !integer(thickness, 100, 4000)) throw invalid();
  const depth = decimal(thickness);
  const fields = [ringText(rings[0]), ringText(rings[1]), ringText(rings[2])] as const;
  const reviewed = reviewPerforatedContourPlate(...fields, depth);
  if (reviewed.kind !== "ready") throw invalid();
  const surface = inspectPerforatedPlate(reviewed.plate);
  if (!surface.clean) throw invalid();
  return { rings: fields, depth, plate: reviewed.plate, surface };
}

/** The local file contains coordinates only, never generated mesh or provenance. */
export function encodePerforatedPlateProject(plate: PerforatedContourPlate): string {
  const { plate: safe } = validate([plate.points, ...plate.holes], plate.thickness);
  const json = JSON.stringify({ schema: SCHEMA, version: 1, unit: UNIT,
    rings: [safe.points, ...safe.holes], thickness: safe.thickness });
  if (new TextEncoder().encode(json).byteLength > MAX_PERFORATED_PROJECT_BYTES) throw invalid();
  return json;
}

export async function readPerforatedPlateProject(file: File): Promise<LocalPerforatedProject> {
  if (!/\.json$/iu.test(file.name)) throw new Error("İki delikli plaka için yerel bir JSON projesi seç.");
  if (!integer(file.size, 1, MAX_PERFORATED_PROJECT_BYTES)) throw new Error("Proje boş olamaz ve 2 KiB sınırını aşamaz.");
  try {
    const bytes = await file.slice(0, MAX_PERFORATED_PROJECT_BYTES + 1).arrayBuffer();
    if (bytes.byteLength !== file.size || bytes.byteLength > MAX_PERFORATED_PROJECT_BYTES) throw invalid();
    const raw: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid();
    const keys = ["schema", "version", "unit", "rings", "thickness"];
    if (Object.keys(raw).length !== keys.length || keys.some(key => !Object.hasOwn(raw, key))) throw invalid();
    const { schema, version, unit, rings, thickness } = raw as Record<string, unknown>;
    if (schema !== SCHEMA || version !== 1 || unit !== UNIT) throw invalid();
    return validate(rings, thickness);
  } catch { throw invalid(); }
}
