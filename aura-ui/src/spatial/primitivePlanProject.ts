import { emptyPlanHistory, reviewPrimitivePlan, type PlanHistory, type PlanReview, type PrimitivePlan } from "./localPrimitivePlan.ts";

const SCHEMA = "aura-geometrik-kompozisyon";
export const MAX_PRIMITIVE_PROJECT_BYTES = 1024;
const invalid = () => new Error("Bu dosya geçerli bir AURA geometrik kompozisyon projesi değil.");
const recordWith = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)));
const triple = (value: unknown): value is [number, number, number] => Array.isArray(value) && value.length === 3
  && value.every(n => typeof n === "number" && Number.isFinite(n)
    && /^-?(?:0|[1-9][0-9]{0,2})(?:\.[0-9]{1,2})?$/u.test(String(n)));
const knownColors = new Set(["mavi", "sarı", "yeşil", "kırmızı"]);

/** Only the existing local primitive grammar may create an applicable plan. */
function toReview(base: PlanHistory, parts: unknown): { text: string; review: PlanReview } {
  if (!Array.isArray(parts) || parts.length < 2 || parts.length > 4) throw invalid();
  const lines = parts.map((value: unknown) => {
    if (!recordWith(value, ["kind", "color", "dimensions", "center"])) throw invalid();
    const { kind, color, dimensions, center } = value;
    if ((kind !== "kutu" && kind !== "silindir") || typeof color !== "string" || !knownColors.has(color)
      || !triple(dimensions) || !triple(center) || (kind === "silindir" && dimensions[0] !== dimensions[2])) throw invalid();
    const sizes = kind === "kutu" ? dimensions : dimensions.slice(0, 2);
    const format = (nums: number[]) => nums.map(n => String(n).replace(".", ",")).join(" × ");
    return `${color} ${kind} ${format(sizes)} mm; merkez ${format(center)} mm`;
  });
  const text = lines.join("\n");
  const review = reviewPrimitivePlan(base, text);
  if (!review) throw invalid();
  return { text, review };
}

export function encodePrimitivePlanProject(parts: PrimitivePlan): string {
  const validated = toReview(emptyPlanHistory(), parts).review.next;
  const content = JSON.stringify({ schema: SCHEMA, version: 1, unit: "mm", parts: validated });
  if (new TextEncoder().encode(content).byteLength > MAX_PRIMITIVE_PROJECT_BYTES) throw invalid();
  return content;
}

export async function readPrimitivePlanProject(file: File, base: PlanHistory) {
  if (!/\.json$/iu.test(file.name)) throw new Error("Bir AURA JSON proje dosyası seç.");
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_PRIMITIVE_PROJECT_BYTES) {
    throw new Error("Proje dosyası en fazla 1 KiB olabilir ve boş olamaz.");
  }
  let raw: unknown;
  try {
    const bytes = await file.slice(0, MAX_PRIMITIVE_PROJECT_BYTES + 1).arrayBuffer();
    if (bytes.byteLength !== file.size || bytes.byteLength > MAX_PRIMITIVE_PROJECT_BYTES) throw invalid();
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch { throw invalid(); }
  if (!recordWith(raw, ["schema", "version", "unit", "parts"]) || raw.schema !== SCHEMA
    || raw.version !== 1 || raw.unit !== "mm") throw invalid();
  return toReview(base, raw.parts);
}
