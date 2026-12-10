import { decodeBoundedLocalStoryObject, STORY_CAST_BATCH, STORY_LIMIT } from "./storyCostumeDraft";

export const STORY_BRIEF_LIMIT = 8192;
export const LEGACY_STORY_CAST_SIZE = 10;
const ID = /^[a-z][a-z0-9-]{0,31}(?![\s\S])/;
const UNSAFE_INLINE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const LANG = "tr-TR";
export const STORY_LAYOUTS = { entry: "Giriş", workshop: "Atölye", roof: "Çatı" } as const;
export const STORY_PALETTES = { turkuaz: "Turkuaz", mavi: "Mavi", kil: "Kil" } as const;
export const STORY_PROPS = {
  tabletlite: "Saha tableti",
  telsizcanta: "Telsiz sırt çantası",
  saksilik: "Tohum çantası",
  arsivkutusu: "Arşiv kutusu",
  kulaklik: "Akustik kulaklık",
  tasima: "Taşıma kutusu",
  kamera: "Kayıt makinesi",
  elFeneri: "El feneri",
  notDefteri: "Saha defteri",
  aletlik: "Düzenleme aletliği",
} as const;
export const STORY_ACTOR_DIMENSIONS = {
  height: { min: 80, max: 240, label: "Boy" },
  shoulders: { min: 18, max: 33, label: "Omuz" },
  arms: { min: 26, max: 42, label: "Kol" },
} as const;
export const STORY_CAST_TEXT_LIMITS = { title: 80, premise: 480, name: 52, role: 74, goal: 180, label: 80, hook: 260 } as const;

export type CastRoom = Readonly<{ id: string; label: string; kind: keyof typeof STORY_LAYOUTS; hook: string }>;
export type CastActor = Readonly<{
  id: string; name: string; role: string; location: string; goal: string; height: number; shoulders: number;
  arms: number; palette: keyof typeof STORY_PALETTES; prop: keyof typeof STORY_PROPS;
}>;
export type StoryCast = Readonly<{ title: string; premise: string; locations: readonly CastRoom[]; characters: readonly CastActor[] }>;
export type BriefReceipt = Readonly<{ bytes: Uint8Array<ArrayBuffer>; text: string; sourceHash: string; count: number }>;
export type CastReceipt = Readonly<{ bytes: Uint8Array<ArrayBuffer>; projectHash: string }>;
type Obj = Record<string, unknown>;
type Size = keyof typeof STORY_ACTOR_DIMENSIONS;

function row(value: unknown, fields: readonly string[], label: string): Obj {
  if (typeof value !== "object" || value === null || Array.isArray(value)
    || Object.keys(value).length !== fields.length || !fields.every(k => Object.hasOwn(value, k))) {
    throw Error(`${label}: tanınmayan veya eksik plan alanı var.`);
  }
  return value as Obj;
}
function inline(value: unknown, length: keyof typeof STORY_CAST_TEXT_LIMITS, label: string): string {
  const size = STORY_CAST_TEXT_LIMITS[length];
  if (typeof value !== "string" || !value.trim() || Array.from(value.trim()).length > size || UNSAFE_INLINE.test(value)) {
    throw Error(`${label}: 1–${size} arası görünür karakter yaz.`);
  }
  return value.trim();
}
function identifier(value: unknown, label: string) {
  if (typeof value !== "string" || !ID.test(value)) throw Error(`${label}: plan kimliği geçersiz.`);
  return value;
}
function known<Group extends Record<string, string>>(value: unknown, choices: Group, label: string): keyof Group & string {
  if (typeof value !== "string" || !Object.hasOwn(choices, value)) throw Error(`${label}: tanımlı seçeneklerden birini seç.`);
  return value;
}
function measure(value: unknown, key: Size, label: string) {
  const { min, max } = STORY_ACTOR_DIMENSIONS[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value < min / 100 || value > max / 100) {
    throw Error(`${label}: ${min}–${max} cm arasında ölçü gir.`);
  }
  return value;
}
function list(value: unknown, min: number, max: number|null, warning: string): unknown[] {
  if (!Array.isArray(value) || value.length < min || (max!==null&&value.length > max)) throw Error(warning);
  return Array.from(value);
}

// Unicode NFKC + Turkish case rules catch accidental duplicate display names;
// opaque wire IDs themselves remain the stable joins for asset generation.
const displayKey = (name: string) => name.normalize("NFKC").trim().replace(/ +/g, " ").toLocaleLowerCase(LANG);

function inspectLocalStory(value: unknown, packageBound:boolean): StoryCast {
  const data = row(value, ["title", "premise", "locations", "characters"], "Öykü");
  const title = inline(data.title, "title", "Öykü adı");
  const premise = inline(data.premise, "premise", "Öykünün konusu");
  const roomIds = new Set<string>();
  const roomNames = new Set<string>();
  const locations = list(data.locations, 1, packageBound ? 3 : null, packageBound
    ? "Bu yerel öykü paketinde bir ile üç mekân olmalı." : "Portre öyküsünde en az bir mekân olmalı.").map((candidate, i): CastRoom => {
    const label = `${i + 1}. mekân`;
    const item = row(candidate, ["id", "label", "kind", "hook"], label);
    const id = identifier(item.id, label);
    if (roomIds.has(id)) throw Error("Mekân kimlikleri yinelenemez.");
    roomIds.add(id);
    const name = inline(item.label, "label", label);
    const visibleName = displayKey(name);
    if (roomNames.has(visibleName)) throw Error("Mekân adları birbirinden farklı olmalı.");
    roomNames.add(visibleName);
    return { id, label: name, kind: known(item.kind, STORY_LAYOUTS, label), hook: inline(item.hook, "hook", `${label} olayı`) };
  });
  const actorIds = new Set<string>();
  const actorNames = new Set<string>();
  const actorGoals = new Set<string>();
  const occupied = new Set<string>();
  const characters = list(data.characters, 1, packageBound ? STORY_CAST_BATCH : null, packageBound
    ? `Bu üretim paketinde 1–${STORY_CAST_BATCH} karakter olmalı. Daha geniş kadroyu ayrı üretim paketlerine böl; hiçbir karakter kırpılmaz.`
    : "Portre öyküsünde en az bir karakter olmalı.")
    .map((candidate, i): CastActor => {
      const label = `${i + 1}. karakter`;
      const item = row(candidate, ["id", "name", "role", "location", "goal", "height", "shoulders", "arms", "palette", "prop"], label);
      const id = identifier(item.id, label);
      if (actorIds.has(id)) throw Error("Karakter kimlikleri yinelenemez.");
      actorIds.add(id);
      const name = inline(item.name, "name", label);
      const visibleName = displayKey(name);
      if (actorNames.has(visibleName)) throw Error("Karakter adları birbirinden farklı olmalı.");
      actorNames.add(visibleName);
      const location = identifier(item.location, label);
      if (!roomIds.has(location)) throw Error(`${label}: öyküde var olan bir mekâna bağla.`);
      occupied.add(location);
      const goal = inline(item.goal, "goal", `${label} hedefi`);
      const visibleGoal = displayKey(goal);
      if (actorGoals.has(visibleGoal)) throw Error("Her karakterin amacı farklı olmalı.");
      actorGoals.add(visibleGoal);
      return {
        id, name, role: inline(item.role, "role", `${label} rolü`), location, goal,
        height: measure(item.height, "height", `${label} boyu`),
        shoulders: measure(item.shoulders, "shoulders", `${label} omzu`),
        arms: measure(item.arms, "arms", `${label} kolu`),
        palette: known(item.palette, STORY_PALETTES, label), prop: known(item.prop, STORY_PROPS, label),
      };
    });
  const empty = locations.find(location => !occupied.has(location.id));
  if (empty) throw Error(`${empty.label} mekânına en az bir karakter bağla.`);
  return { title, premise, locations, characters };
}

export function inspectStoryCast(value: unknown): StoryCast {
  return inspectLocalStory(value,true);
}

/** Read the cast for one portrait without applying a render package's row budget. */
export function readPortraitStoryCast(bytes:ArrayBuffer): StoryCast {
  return inspectLocalStory(decodeBoundedLocalStoryObject(bytes,STORY_LIMIT),false);
}

export function readStoryCast(bytes: ArrayBuffer): StoryCast {
  return inspectStoryCast(decodeBoundedLocalStoryObject(bytes, STORY_LIMIT));
}

export function makeStoryBrief(value: string) {
  const lineEndings = value.replace(/\r\n?/gu, "\n");
  const text = lineEndings.trim();
  const bytes = new TextEncoder().encode(text + "\n");
  if (!text || bytes.byteLength > STORY_BRIEF_LIMIT || UNSAFE_INLINE.test(lineEndings.replace(/[\n\t]/gu, ""))) {
    throw Error("Öykü başlangıcı boş, 8 KiB üzerinde veya görünmeyen denetim karakteri içeriyor.");
  }
  const normalized = text.replace(/\s+/gu, " ");
  if (Array.from(normalized).length > STORY_CAST_TEXT_LIMITS.premise) {
    throw Error("Kurgu başlangıcını en fazla 480 görünür karakterde anlat.");
  }
  return { bytes, text: normalized };
}

export function reviseCastActor(story: StoryCast, id: string, patch: Partial<Omit<CastActor, "id">>): StoryCast {
  if (!story.characters.some(row => row.id === id)) return story;
  return { ...story, characters: story.characters.map(row => row.id === id ? { ...row, ...patch, id: row.id } : row) };
}

export function reviseCastRoom(story: StoryCast, id: string, patch: Partial<Omit<CastRoom, "id">>): StoryCast {
  if (!story.locations.some(row => row.id === id)) return story;
  return { ...story, locations: story.locations.map(row => row.id === id ? { ...row, ...patch, id: row.id } : row) };
}

const different = <T extends object>(left: T, right: T | undefined) =>
  !right || Object.keys(left).some(key => left[key as keyof T] !== right[key as keyof T]);
export function castChanges(current: StoryCast, original: StoryCast) {
  return {
    story: current.title !== original.title || current.premise !== original.premise,
    rooms: current.locations.filter(item => different(item, original.locations.find(before => before.id === item.id))).map(item => item.id),
    actors: current.characters.filter(item => different(item, original.characters.find(before => before.id === item.id))).map(item => item.id),
  };
}
export function castRoomCounts(story: StoryCast) {
  const counts = new Map(story.locations.map(room => [room.id, 0]));
  for (const actor of story.characters) if (counts.has(actor.location)) counts.set(actor.location, counts.get(actor.location)! + 1);
  return counts;
}

async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  if (!globalThis.crypto?.subtle) throw Error("Dosya izini güvenli bir AURA oturumunda hesapla.");
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, part => part.toString(16).padStart(2, "0")).join("");
}

export function parseStoryCastCount(value: string) {
  if (!/^[1-9][0-9]?$/u.test(value) || Number(value) > STORY_CAST_BATCH) {
    throw Error(`Bu üretim paketi için 1–${STORY_CAST_BATCH} arasında bir karakter sayısı yaz.`);
  }
  return Number(value);
}

export async function makeBriefReceipt(brief: string, count = LEGACY_STORY_CAST_SIZE): Promise<BriefReceipt> {
  const size = parseStoryCastCount(String(count));
  const { bytes, text } = makeStoryBrief(brief);
  return { bytes, text, sourceHash: await sha256(bytes), count: size };
}

export async function makeCastReceipt(story: StoryCast): Promise<CastReceipt> {
  const bytes = new TextEncoder().encode(JSON.stringify(inspectStoryCast(story), null, 2) + "\n");
  if (bytes.length > STORY_LIMIT) throw Error("Öykü taslağı 32 KiB sınırını aşıyor.");
  return { bytes, projectHash: await sha256(bytes) };
}
