import { reviewContourPlate, type ContourPlate } from "./localContourPlate.ts";

const SCHEMA = "aura-dekoratif-kontur";
const UNIT = "0.01 mm";
export const MAX_CONTOUR_PROJECT_BYTES = 1024;
const invalid = () => new Error("Bu dosya geçerli bir AURA kontur projesi değil.");
const decimal = (n: number) => String(n / 100).replace(".", ",");
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

export type LocalContourProject = Readonly<{ pointsText: string; depthText: string; plate: ContourPlate }>;

function validated(points: unknown, thickness: unknown): LocalContourProject {
  if (!Array.isArray(points) || points.length < 3 || points.length > 16 || !integer(thickness, 100, 4000)) throw invalid();
  const pointsText = points.map((point: unknown) => {
    if (!Array.isArray(point) || point.length !== 2 || !point.every(n => integer(n, -25000, 25000))) throw invalid();
    return point.map(decimal).join("; ");
  }).join("\n");
  const depthText = decimal(thickness);
  const review = reviewContourPlate(pointsText, depthText);
  if (review.kind !== "ready") throw invalid();
  return { pointsText, depthText, plate: review.plate };
}

/** A copied project contains only the reviewed editable contour, in exact hundredths of a millimetre. */
export function encodeContourProject(plate: ContourPlate) {
  const { plate: safe } = validated(plate.points, plate.thickness);
  const json = JSON.stringify({ schema: SCHEMA, version: 1, unit: UNIT, points: safe.points, thickness: safe.thickness });
  if (new TextEncoder().encode(json).byteLength > MAX_CONTOUR_PROJECT_BYTES) throw invalid();
  return json;
}

export async function readContourProject(file: File): Promise<LocalContourProject> {
  if (!/\.json$/iu.test(file.name)) throw new Error("Bir AURA kontur JSON dosyası seç.");
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_CONTOUR_PROJECT_BYTES) {
    throw new Error("Kontur dosyası en fazla 1 KiB olabilir ve boş olamaz.");
  }
  let raw: unknown;
  try {
    const bytes = await file.slice(0, MAX_CONTOUR_PROJECT_BYTES + 1).arrayBuffer();
    if (bytes.byteLength !== file.size || bytes.byteLength > MAX_CONTOUR_PROJECT_BYTES) throw invalid();
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch { throw invalid(); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid();
  const keys = ["schema", "version", "unit", "points", "thickness"];
  const { schema, version, unit, points, thickness } = raw as Record<string, unknown>;
  if (schema !== SCHEMA || version !== 1 || unit !== UNIT) throw invalid();
  if (Object.keys(raw).some(key => !keys.includes(key))) {
    throw new Error("Kontur dosyasında geometri dışında alanlar var. Mevcut taslak değişmedi.");
  }
  if (keys.some(key => !Object.hasOwn(raw, key))) throw invalid();
  return validated(points, thickness);
}
