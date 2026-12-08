import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { readBenchRooms, type BenchRoom } from "./storyBenchDraft";

export const WALL_RACK_LIMIT = 8192;
export const WALL_RACK_WALL_CM = 230;
export const WALL_RACK_DEPTH_CM = 32;
export const WALL_RACK_HEIGHT_CM = 85.5;
export const WALL_RACK_SIDE_TRIM_CM = 4.6;
export const WALL_RACK_MODULE_GAP_CM = 3.1;
export const WALL_RACK_BIN_INSET_CM = 7.2;
export const WALL_RACK_BIN_TRAVEL_CM = 18;

export const WALL_RACK_DIMENSIONS = {
  x_cm: { min: -160, max: -115, label: "Raf merkezi (cm)" },
  genislik_cm: { min: 135, max: 180, label: "Raf genişliği (cm)" },
  alt_cm: { min: 120, max: 145, label: "Yerden raf altına (cm)" },
} as const;

export const WALL_RACK_MODS = {
  saklama: { label: "Çekilir kutu", short: "Kutu", color: "#447985" },
  dosya: { label: "Dosya bölmesi", short: "Dosya", color: "#b57b5c" },
  acik: { label: "Açık göz", short: "Açık", color: "#727f96" },
} as const;

export const WALL_RACK_FINISH = {
  petrol: { label: "Petrol mavisi", preview: "#31566a" },
  ceviz: { label: "Ceviz", preview: "#795138" },
  grafit: { label: "Grafit", preview: "#4b5360" },
} as const;

export type RackField = keyof typeof WALL_RACK_DIMENSIONS;
export type RackModule = keyof typeof WALL_RACK_MODS;
export type RackFinish = keyof typeof WALL_RACK_FINISH;
export type WallRack = Readonly<{
  id: string;
  renk: RackFinish;
  moduller: readonly RackModule[];
} & Record<RackField, number>>;
export type WallRackDraft = Readonly<{ surum: 1; mekan: string; raf: WallRack }>;
export type WallRackReceipt = Readonly<{ bytes: Uint8Array<ArrayBuffer>; storyHash: string; planHash: string }>;
type Row = Record<string, unknown>;

const ID = /^[a-z][a-z0-9-]{0,23}(?![\s\S])/;
const FIELDS = Object.keys(WALL_RACK_DIMENSIONS) as RackField[];

function hasFields(value: unknown, fields: readonly string[]): value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function integer(value: unknown, field: RackField): number {
  const { min, max, label } = WALL_RACK_DIMENSIONS[field];
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw Error(`${label}: ${min} ile ${max} arasında bir tam sayı gir.`);
  }
  return value;
}

function isModule(value: unknown): value is RackModule {
  return typeof value === "string" && Object.hasOwn(WALL_RACK_MODS, value);
}

function isFinish(value: unknown): value is RackFinish {
  return typeof value === "string" && Object.hasOwn(WALL_RACK_FINISH, value);
}

export function inspectWallRack(value: unknown, rooms: readonly BenchRoom[]): WallRackDraft {
  if (!hasFields(value, ["surum", "mekan", "raf"]) || value.surum !== 1) {
    throw Error("Duvar rafı planı sürüm 1 olmalı ve yalnız tanımlı alanları içermeli.");
  }
  const { mekan, raf } = value;
  if (typeof mekan !== "string" || !rooms.some(room => room.id === mekan)) {
    throw Error("Duvar rafı seçilen öyküdeki bir atölyeye yerleşmeli.");
  }
  if (!hasFields(raf, ["id", "renk", "moduller", ...FIELDS])) throw Error("Rafın alanları eksik veya fazladan.");
  const { id, renk, moduller } = raf;
  if (typeof id !== "string" || !ID.test(id)) {
    throw Error("Raf kimliği küçük bir Latin harfiyle başlamalı ve 24 karakteri aşmamalı.");
  }
  if (!isFinish(renk)) throw Error("Bu raf yüzeyi desteklenmiyor.");
  if (!Array.isArray(moduller) || moduller.length < 2 || moduller.length > 3 || !Array.from(moduller).every(isModule)) {
    throw Error("Soldan sağa iki veya üç geçerli raf bölmesi seç.");
  }
  if (!moduller.includes("saklama")) throw Error("Önizleme ve üretim için en az bir çekilir kutu ekle.");
  return {
    surum: 1, mekan,
    raf: {
      id,
      x_cm: integer(raf.x_cm, "x_cm"),
      genislik_cm: integer(raf.genislik_cm, "genislik_cm"),
      alt_cm: integer(raf.alt_cm, "alt_cm"),
      renk,
      moduller: Array.from(moduller),
    },
  };
}

export const newWallRackDraft = (mekan: string): WallRackDraft => ({
  surum: 1, mekan,
  raf: { id: "duzen", x_cm: -147, genislik_cm: 162, alt_cm: 130, renk: "petrol", moduller: ["saklama", "dosya", "acik"] },
});

export function readWallRack(bytes: ArrayBuffer, rooms: readonly BenchRoom[]): WallRackDraft {
  return inspectWallRack(decodeBoundedLocalStoryObject(bytes, WALL_RACK_LIMIT), rooms);
}

export function moveRackModule<T>(modules: readonly T[], index: number, step: -1 | 1): readonly T[] {
  const dst = index + step;
  if (!Number.isInteger(index) || index < 0 || index >= modules.length || dst < 0 || dst >= modules.length) return modules;
  const next = [...modules];
  [next[index], next[dst]] = [next[dst], next[index]];
  return next;
}

export function rackBinTravel(rack: WallRack, positions: readonly number[]) {
  return rack.moduller.map((kind, index) => {
    const value = positions[index];
    return kind === "saklama" && Number.isFinite(value) ? Math.min(WALL_RACK_BIN_TRAVEL_CM, Math.max(0, Math.round(value))) : 0;
  });
}

/** Measuring envelopes only: the native shelf has trim, dividers and distinct individual props. */
export function rackDimensions(raf: WallRack) {
  const left = raf.x_cm - raf.genislik_cm / 2;
  return {
    left, right: left + raf.genislik_cm,
    bottom: raf.alt_cm, top: raf.alt_cm + WALL_RACK_HEIGHT_CM,
    wall: WALL_RACK_WALL_CM, front: WALL_RACK_WALL_CM - WALL_RACK_DEPTH_CM,
    firstModule: left + WALL_RACK_SIDE_TRIM_CM,
    moduleWidth: (raf.genislik_cm - 2 * WALL_RACK_SIDE_TRIM_CM) / raf.moduller.length,
  };
}

export async function makeWallRackReceipt(plan: WallRackDraft, source: ArrayBuffer): Promise<WallRackReceipt> {
  const bytes = new TextEncoder().encode(JSON.stringify(inspectWallRack(plan, readBenchRooms(source)), null, 2) + "\n");
  if (bytes.length > WALL_RACK_LIMIT || !globalThis.crypto?.subtle) {
    throw Error("Dosya izini güvenli bir AURA oturumunda hesapla.");
  }
  const hash = async (value: BufferSource) => Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", value)),
    part => part.toString(16).padStart(2, "0"),
  ).join("");
  const [storyHash, planHash] = await Promise.all([hash(source), hash(bytes)]);
  return { bytes, storyHash, planHash };
}
