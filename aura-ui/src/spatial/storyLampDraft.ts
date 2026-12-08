import { STORY_LIMIT, decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { readStagingStory, type StagingStory } from "./storyStagingDraft";

export const LAMP_LIMIT = 8192;
export const LAMP_MAX = 4;
export const LAMP_SEPARATION_CM = 90;
export const LAMP_BOUNDS = {
  x_cm: [-220, 220], y_cm: [-90, 120], yukseklik_cm: [145, 245], guc: [55, 240], menzil_cm: [180, 500],
} as const;
export const LAMP_FIELD_LABELS = {
  x_cm: "Sağ / sol (cm)", y_cm: "İleri / geri (cm)", yukseklik_cm: "Işık yüksekliği (cm)",
  guc: "Işık gücü", menzil_cm: "Işık menzili (cm)",
} as const;
export const LAMP_TONES = {
  kehribar: { label: "Kehribar", swatch: "#fdaf72" },
  gunisigi: { label: "Gün ışığı", swatch: "#fdf2e2" },
  ayisigi: { label: "Ay ışığı", swatch: "#90c5fd" },
} as const;
type NumericField = keyof typeof LAMP_BOUNDS;
type Fields = { readonly [K in NumericField]: number };
export type Lamp = Readonly<{ id: string; renk: keyof typeof LAMP_TONES }> & Fields;
export type LampDraft = Readonly<{ surum: 1; mekan: string; lambalar: readonly Lamp[] }>;
export type LampReceipt = Readonly<{ bytes: Uint8Array<ArrayBuffer>; storyHash: string; planHash: string }>;
type Row = Record<string, unknown>;
type Kind = "entry" | "workshop" | "roof";
type NamedRoom = Readonly<{ id: string; label: string; kind: Kind }>;
export type LampStory = Readonly<Omit<StagingStory, "rooms"> & { rooms: readonly NamedRoom[] }>;
type Keepout = Readonly<{ x1: number; x2: number; y1: number; y2: number }>;
const KEEP_OUT: Readonly<Record<Kind, readonly Keepout[]>> = {
  entry: [{ x1: 105, x2: 220, y1: 80, y2: 120 }],
  workshop: [{ x1: -220, x2: -26, y1: -24, y2: 120 }, { x1: 105, x2: 220, y1: 83, y2: 120 }],
  roof: [{ x1: -220, x2: -65, y1: -47, y2: 120 }, { x1: 65, x2: 220, y1: -47, y2: 120 }],
};
const ID = /^[a-z][a-z0-9-]{0,23}(?![\s\S])/;
const FIELDS = Object.keys(LAMP_BOUNDS) as NumericField[];

function hasFields(value: unknown, fields: readonly string[]): value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function numeric(key: NumericField, input: unknown): number {
  const [min, max] = LAMP_BOUNDS[key];
  if (typeof input !== "number" || !Number.isInteger(input) || input < min || input > max) {
    throw Error(`${LAMP_FIELD_LABELS[key]} için ${min} ile ${max} arasında bir tam sayı yaz.`);
  }
  return input;
}

function readLamp(value: unknown): Lamp {
  if (!hasFields(value, ["id", "renk", ...FIELDS])) throw Error("Lambada eksik veya fazladan alan var.");
  const { id, renk } = value;
  if (typeof id !== "string" || !ID.test(id)) throw Error("Lamba kimliği 1–24 Latin harfi, rakam veya kısa çizgi içermeli; harfle başlamalı.");
  if (typeof renk !== "string" || !Object.hasOwn(LAMP_TONES, renk)) throw Error("Bu ışık rengi desteklenmiyor.");
  return {
    id, x_cm: numeric("x_cm", value.x_cm), y_cm: numeric("y_cm", value.y_cm),
    yukseklik_cm: numeric("yukseklik_cm", value.yukseklik_cm), renk: renk as Lamp["renk"],
    guc: numeric("guc", value.guc), menzil_cm: numeric("menzil_cm", value.menzil_cm),
  };
}
export function readLampStory(source: ArrayBuffer): LampStory {
  const story = readStagingStory(source);
  const object = decodeBoundedLocalStoryObject(source, STORY_LIMIT);
  const locations = object.locations;
  if (!Array.isArray(locations)) throw Error("Öyküde ışık yerleşimi için mekân bulunamadı.");
  const rooms = story.rooms.map(room => {
    const kind = locations.find(location => location?.id === room.id)?.kind;
    if (kind !== "entry" && kind !== "workshop" && kind !== "roof") {
      throw Error("Işık yerleşimi için mekân türü tanınmadı: " + room.label + ".");
    }
    return { ...room, kind } as NamedRoom;
  });
  return { ...story, rooms };
}

export function lampKeepout(plan: LampDraft, story: LampStory): readonly Keepout[] {
  const room = story.rooms.find(item => item.id === plan.mekan);
  return room ? KEEP_OUT[room.kind] : [];
}

function shape(value: unknown, story: LampStory): LampDraft {
  if (!hasFields(value, ["surum", "mekan", "lambalar"]) || value.surum !== 1) {
    throw Error("Işık planı sürüm 1 olmalı ve yalnız tanımlı alanları içermeli.");
  }
  const { mekan, lambalar } = value;
  if (typeof mekan !== "string" || !story.rooms.some(room => room.id === mekan)) {
    throw Error("Bu ışık mekânı seçilen öyküde yok.");
  }
  if (!Array.isArray(lambalar) || lambalar.length < 1 || lambalar.length > LAMP_MAX) {
    throw Error("Bir ışık planında 1–4 lamba olmalı.");
  }
  return { surum: 1, mekan, lambalar: lambalar.map(readLamp) };
}

function separated(a: Lamp, b: Lamp) {
  return (a.x_cm - b.x_cm) ** 2 + (a.y_cm - b.y_cm) ** 2 >= LAMP_SEPARATION_CM ** 2;
}

function roomAllows(room: NamedRoom, lamp: Lamp) {
  return !KEEP_OUT[room.kind].some(({ x1, x2, y1, y2 }) =>
    x1 <= lamp.x_cm && lamp.x_cm <= x2 && y1 <= lamp.y_cm && lamp.y_cm <= y2);
}

export function inspectLampPlan(plan: LampDraft, story: LampStory): readonly string[] {
  try {
    const checked = shape(plan, story);
    const room = story.rooms.find(item => item.id === checked.mekan)!;
    const issues: string[] = [];
    const ids = new Set<string>();
    for (const [index, item] of checked.lambalar.entries()) {
      if (ids.has(item.id)) issues.push(item.id + " lamba kimliği yalnız bir kez kullanılabilir.");
      ids.add(item.id);
      if (!roomAllows(room, item)) issues.push((index + 1) + ". lamba sabit bir mekân öğesine çok yakın.");
      for (let k = 0; k < index; k++) {
        if (!separated(item, checked.lambalar[k])) {
          issues.push((k + 1) + ". ve " + (index + 1) + ". lamba arasında en az 90 cm olmalı.");
        }
      }
    }
    return [...new Set(issues)];
  } catch (error) {
    return [error instanceof Error ? error.message : "Işık taslağı geçersiz."];
  }
}

export function nextLamp(plan: LampDraft, story: LampStory): Lamp | null {
  const room = story.rooms.find(item => item.id === plan.mekan);
  if (!room || plan.lambalar.length >= LAMP_MAX) return null;
  let index = 1;
  while (plan.lambalar.some(item => item.id === "lamba-" + index)) index++;
  for (const [x_cm, y_cm] of [[-193, -63], [153, -38], [-192, 106], [196, 102], [-85, -78], [64, 106], [10, -85], [-88, 8], [0, 100], [197, -87]]) {
    const lamp: Lamp = { id: "lamba-" + index, x_cm, y_cm, yukseklik_cm: 190, renk: "kehribar", guc: 140, menzil_cm: 360 };
    if (roomAllows(room, lamp) && plan.lambalar.every(other => separated(other, lamp))) return lamp;
  }
  return null;
}

function checked(value: unknown, story: LampStory): LampDraft {
  const result = shape(value, story);
  const reason = inspectLampPlan(result, story)[0];
  if (reason) throw Error(reason);
  return result;
}

export function readLampDraft(bytes: ArrayBuffer, story: LampStory): LampDraft {
  return checked(decodeBoundedLocalStoryObject(bytes, LAMP_LIMIT), story);
}

export async function makeLampReceipt(plan: LampDraft, source: ArrayBuffer): Promise<LampReceipt> {
  const normalized = checked(plan, readLampStory(source));
  const bytes = new TextEncoder().encode(JSON.stringify(normalized, null, 2) + "\n");
  if (bytes.length > LAMP_LIMIT || !globalThis.crypto?.subtle) {
    throw Error("Dosya izini güvenli bir AURA oturumunda hesapla.");
  }
  const sha = async (value: BufferSource) => Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", value)),
    part => part.toString(16).padStart(2, "0"),
  ).join("");
  const [storyHash, planHash] = await Promise.all([sha(source), sha(bytes)]);
  return { bytes, storyHash, planHash };
}
