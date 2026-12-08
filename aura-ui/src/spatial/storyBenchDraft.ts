import { STORY_LIMIT, decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { readStagingStory } from "./storyStagingDraft";

export const BENCH_LIMIT = 8192;
export const BENCH_DEPTH = 48;
export const BENCH_DIMENSIONS = {
  x_cm: [55, 170],
  y_cm: [10, 65],
  genislik_cm: [100, 140],
  cekmece_sayisi: [2, 3],
  acilim_cm: [18, 30],
} as const;
export const BENCH_LABELS = {
  x_cm: "Tezgâh yatay konumu (cm)",
  y_cm: "Tezgâh derinlik konumu (cm)",
  genislik_cm: "Tezgâh genişliği (cm)",
  cekmece_sayisi: "Çekmece sayısı",
  acilim_cm: "Çekmece açıklığı (cm)",
} as const;
export const BENCH_FINISH = {
  petrol: { label: "Petrol mavisi", preview: "#22617a" },
  ceviz: { label: "Ceviz", preview: "#8b5a3b" },
  grafit: { label: "Grafit", preview: "#56616e" },
} as const;
type NumberField = keyof typeof BENCH_DIMENSIONS;
type Row = Record<string, unknown>;
export type Bench = Readonly<{ id: string; renk: keyof typeof BENCH_FINISH } & Record<NumberField, number>>;
export type BenchDraft = Readonly<{ surum: 1; mekan: string; tezgah: Bench }>;
export type BenchReceipt = Readonly<{ bytes: Uint8Array<ArrayBuffer>; storyHash: string; planHash: string }>;
export type BenchRoom = Readonly<{ id: string; label: string }>;
const ID = /^[a-z][a-z0-9-]{0,23}(?![\s\S])/;
const FIELDS = Object.keys(BENCH_DIMENSIONS) as NumberField[];

function hasFields(value: unknown, fields: readonly string[]): value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

export function readBenchRooms(source: ArrayBuffer): readonly BenchRoom[] {
  const story = readStagingStory(source);
  const object = decodeBoundedLocalStoryObject(source, STORY_LIMIT);
  const { locations } = object;
  if (!Array.isArray(locations)) return [];
  return story.rooms.filter(room => locations.some(location => location?.id === room.id && location.kind === "workshop"));
}

function bounded(value: unknown, field: NumberField): number {
  const [min, max] = BENCH_DIMENSIONS[field];
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw Error(`${BENCH_LABELS[field]} için ${min} ile ${max} arasında bir tam sayı yaz.`);
  }
  return value;
}

export function inspectBenchDraft(value: unknown, rooms: readonly BenchRoom[]): BenchDraft {
  if (!hasFields(value, ["surum", "mekan", "tezgah"]) || value.surum !== 1) {
    throw Error("Tezgâh planı sürüm 1 olmalı ve yalnız tanımlı alanları içermeli.");
  }
  const { mekan, tezgah } = value;
  if (typeof mekan !== "string" || !rooms.some(room => room.id === mekan)) {
    throw Error("Tezgâh seçilen öyküdeki bir atölyeye yerleşmeli.");
  }
  if (!hasFields(tezgah, ["id", "renk", ...FIELDS])) throw Error("Tezgâhta eksik veya fazladan alan var.");
  const { id, renk } = tezgah;
  if (typeof id !== "string" || !ID.test(id)) throw Error("Tezgâh kimliği küçük bir Latin harfiyle başlamalı ve 24 karakteri aşmamalı.");
  if (typeof renk !== "string" || !Object.hasOwn(BENCH_FINISH, renk)) throw Error("Bu tezgâh yüzeyi desteklenmiyor.");
  return {
    surum: 1,
    mekan,
    tezgah: {
      id,
      x_cm: bounded(tezgah.x_cm, "x_cm"),
      y_cm: bounded(tezgah.y_cm, "y_cm"),
      genislik_cm: bounded(tezgah.genislik_cm, "genislik_cm"),
      cekmece_sayisi: bounded(tezgah.cekmece_sayisi, "cekmece_sayisi"),
      acilim_cm: bounded(tezgah.acilim_cm, "acilim_cm"),
      renk: renk as Bench["renk"],
    },
  };
}

export function readBenchDraft(bytes: ArrayBuffer, rooms: readonly BenchRoom[]): BenchDraft {
  return inspectBenchDraft(decodeBoundedLocalStoryObject(bytes, BENCH_LIMIT), rooms);
}

export const newBenchDraft = (mekan: string): BenchDraft => ({
  surum: 1, mekan,
  tezgah: { id: "onarim", x_cm: 110, y_cm: 35, genislik_cm: 124, cekmece_sayisi: 3, acilim_cm: 26, renk: "petrol" },
});

export function drawerTravel(bench: Bench, preview: readonly number[]) {
  return Array.from({ length: bench.cekmece_sayisi }, (_, index) => {
    const candidate = preview[index] ?? 0;
    return Number.isFinite(candidate) ? Math.min(bench.acilim_cm, Math.max(0, Math.round(candidate))) : 0;
  });
}

export function benchFootprint(bench: Bench, preview: readonly number[]) {
  const travel = drawerTravel(bench, preview);
  return {
    left: bench.x_cm - bench.genislik_cm / 2,
    back: bench.y_cm + BENCH_DEPTH / 2,
    right: bench.x_cm + bench.genislik_cm / 2,
    front: bench.y_cm - BENCH_DEPTH / 2,
    opened: bench.y_cm - BENCH_DEPTH / 2 - Math.max(0, ...travel),
  };
}

const LAMP_MARGIN = 18;

export function benchLampConflict(bench: Bench, lamp: Readonly<{ x_cm: number; y_cm: number }>) {
  const { left, back, right, opened } = benchFootprint(bench, [bench.acilim_cm]);
  return left - LAMP_MARGIN <= lamp.x_cm && lamp.x_cm <= right + LAMP_MARGIN
    && opened - LAMP_MARGIN <= lamp.y_cm && lamp.y_cm <= back + LAMP_MARGIN;
}

export async function makeBenchReceipt(plan: BenchDraft, source: ArrayBuffer): Promise<BenchReceipt> {
  const rooms = readBenchRooms(source);
  const bytes = new TextEncoder().encode(JSON.stringify(inspectBenchDraft(plan, rooms), null, 2) + "\n");
  if (bytes.length > BENCH_LIMIT || !globalThis.crypto?.subtle) throw Error("Dosya izini güvenli bir AURA oturumunda hesapla.");
  const hash = async (value: BufferSource) => Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", value)),
    part => part.toString(16).padStart(2, "0"),
  ).join("");
  const [storyHash, planHash] = await Promise.all([hash(source), hash(bytes)]);
  return { bytes, storyHash, planHash };
}
