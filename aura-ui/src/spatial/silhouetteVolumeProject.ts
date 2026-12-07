import { reconstructSilhouettes, SILHOUETTE_LIMIT, trimSilhouetteVolume,
  type Silhouette, type Silhouettes, type SilhouetteVolume } from "./orthographicSilhouette.ts";

export const SILHOUETTE_PROJECT_LIMIT = 3072;
export const SILHOUETTE_PROJECT_FILENAME = "aura-uc-siluet-projesi.json";
const format = "aura.silhouette-volume";
const axes = "front-xy:side-zy:top-xz-v1";
const exact = (input: unknown, keys: readonly string[]): input is Record<string, unknown> =>
  Boolean(input && typeof input === "object" && !Array.isArray(input) &&
    Object.keys(input).length === keys.length && keys.every(key => Object.hasOwn(input, key)));
const integer = (input: unknown, min: number, max: number): input is number =>
  typeof input === "number" && Number.isInteger(input) && input >= min && input <= max;

function decodeMask(raw: unknown): Silhouette | null {
  if (!exact(raw, ["width", "height", "mask"])) return null;
  const { width, height, mask } = raw;
  if (!integer(width, 2, SILHOUETTE_LIMIT) || !integer(height, 2, SILHOUETTE_LIMIT)
    || typeof mask !== "string" || mask.length !== width * height || /[^01]/u.test(mask)) return null;
  return { width, height, bits: Array.from(mask, Number) };
}

export type SilhouetteProject = Readonly<{
  sources: Silhouettes;
  cellMm: number;
  cutLayers: number;
  original: SilhouetteVolume;
  applied: SilhouetteVolume;
}>;

function decode(raw: unknown): SilhouetteProject | null {
  if (!exact(raw, ["format", "version", "axes", "cellHundredthsMm", "cutLayers", "views"])
    || raw.format !== format || raw.version !== 1 || raw.axes !== axes
    || !integer(raw.cellHundredthsMm, 10, 5000) || !integer(raw.cutLayers, 1, SILHOUETTE_LIMIT)
    || !exact(raw.views, ["front", "side", "top"])) return null;
  const front = decodeMask(raw.views.front), side = decodeMask(raw.views.side), top = decodeMask(raw.views.top);
  if (!front || !side || !top) return null;
  const sources = { front, side, top }, cellMm = raw.cellHundredthsMm / 100;
  const result = reconstructSilhouettes(sources, cellMm);
  if (result.kind !== "ready") return null;
  const applied = trimSilhouetteVolume(result.volume, raw.cutLayers);
  return applied ? { sources, cellMm, cutLayers: raw.cutLayers, original: result.volume, applied } : null;
}

function encodeMask(source: Silhouette | undefined) {
  if (!source || !integer(source.width, 2, SILHOUETTE_LIMIT) || !integer(source.height, 2, SILHOUETTE_LIMIT)
    || source.bits.length !== source.width * source.height) return null;
  return { width: source.width, height: source.height, mask: source.bits.join("") };
}

export function serializeSilhouetteProject(sources: Partial<Silhouettes>, cellMm: number, cutLayers: number): string | null {
  const scale = Math.round(cellMm * 100);
  if (scale / 100 !== cellMm) return null;
  const value = { format, version: 1, axes, cellHundredthsMm: scale, cutLayers, views: {
    front: encodeMask(sources.front), side: encodeMask(sources.side), top: encodeMask(sources.top),
  } };
  if (!decode(value)) return null;
  const text = JSON.stringify(value) + "\n";
  return new TextEncoder().encode(text).byteLength <= SILHOUETTE_PROJECT_LIMIT ? text : null;
}

export type SilhouetteProjectRead =
  | { kind: "ready"; project: SilhouetteProject } | { kind: "invalid" | "cancelled" };

export async function readSilhouetteProject(file: Pick<Blob, "size" | "arrayBuffer">, signal: AbortSignal): Promise<SilhouetteProjectRead> {
  const invalid = (): SilhouetteProjectRead => ({ kind: signal.aborted ? "cancelled" : "invalid" });
  if (signal.aborted || !integer(file.size, 1, SILHOUETTE_PROJECT_LIMIT)) return invalid();
  try {
    const bytes = await file.arrayBuffer();
    if (signal.aborted || bytes.byteLength !== file.size || bytes.byteLength > SILHOUETTE_PROJECT_LIMIT) return invalid();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const project = decode(JSON.parse(text));
    return project && !signal.aborted ? { kind: "ready", project } : invalid();
  } catch { return invalid(); }
}
