import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { readStagingStory } from "./storyStagingDraft";

export const QUEST_LIMIT = 8192;
export const QUEST_TEXT = { ad: 64, hedef: 140, ipucu: 200 } as const;
const BAD_TEXT = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
type Item = Record<string, unknown>;
export type QuestActor = Readonly<{ id: string; name: string }>;
export type QuestRoom = Readonly<{ id: string; name: string; actors: readonly QuestActor[] }>;
export type QuestStory = Readonly<{ title: string; rooms: readonly QuestRoom[] }>;
export type QuestStep = Readonly<{ mekan: string; hedef: string; ipucu: string; karakter: string | null }>;
type QuestRouteContent = Readonly<{ ad: string; adimlar: readonly QuestStep[] }>;
export type QuestRoute = QuestRouteContent & (Readonly<{ surum: 1 }> | Readonly<{ surum: 2; oyuncu: string }>);

export type QuestPlayer = QuestActor & Readonly<{ homeId: string; homeName: string }>;
export type QuestReceipt = Readonly<{ bytes: Uint8Array<ArrayBuffer>; routeHash: string; storyHash: string }>;
export type QuestPreview = Readonly<{ index: number; phase: "off" | "inspect" | "clue" | "done" }>;

function record(value: unknown, fields: readonly string[], label: string): Item {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).length !== fields.length || !fields.every(k => Object.hasOwn(value, k))) {
    throw Error(`${label}: tanınmayan veya eksik alan var.`);
  }
  return value as Item;
}
function text(value: unknown, max: number, label: string) {
  if (typeof value !== "string" || !value.trim() || Array.from(value.trim()).length > max || BAD_TEXT.test(value)) {
    throw Error(`${label}: 1–${max} arası görünür karakter yaz.`);
  }
  return value.trim();
}

export function readQuestStory(bytes: ArrayBuffer): QuestStory {
  const story = readStagingStory(bytes);
  return {
    title: story.title,
    rooms: story.rooms.map(room => ({
      id: room.id, name: room.label,
      actors: story.cast.filter(actor => actor.location === room.id)
        .map(actor => ({ id: actor.id, name: actor.name })),
    })),
  };
}

export function inspectQuestRoute(value: unknown, source: QuestStory): QuestRoute {
  const version = value && typeof value === "object" && Object.hasOwn(value, "surum")
    ? (value as Item).surum : undefined;
  if (version !== 1 && version !== 2) throw Error("Görev rotası sürümü 1 veya 2 olmalı.");
  const route = record(value, version === 1 ? ["surum", "ad", "adimlar"] : ["surum", "ad", "oyuncu", "adimlar"], "Görev rotası");
  const ad = text(route.ad, QUEST_TEXT.ad, "Rota adı");
  if (!Array.isArray(route.adimlar) || route.adimlar.length < 2 || route.adimlar.length > 3) {
    throw Error("Rotaya iki veya üç mekân ekle.");
  }
  const touched = new Set<string>();
  const adimlar = Array.from(route.adimlar).map((value, i): QuestStep => {
    const label = `${i + 1}. durak`;
    const step = record(value, ["mekan", "hedef", "ipucu", "karakter"], label);
    const room = source.rooms.find(row => row.id === step.mekan);
    if (!room) throw Error(`${label}: seçilen öyküde bu mekân yok.`);
    if (touched.has(room.id)) throw Error("Her mekân rotada yalnızca bir kez yer alabilir.");
    touched.add(room.id);
    const actor = room.actors.find(row => row.id === step.karakter);
    if (step.karakter !== null && !actor) throw Error(`${label}: karakter bu mekâna bağlı olmalı.`);
    return {
      mekan: room.id,
      hedef: text(step.hedef, QUEST_TEXT.hedef, `${label} hedefi`),
      ipucu: text(step.ipucu, QUEST_TEXT.ipucu, `${label} ipucu`),
      karakter: actor?.id ?? null,
    };
  });
  if (version === 1) return { surum: 1, ad, adimlar };
  const playable = findQuestPlayer(source.rooms, route.oyuncu);
  if (!playable) throw Error("Oyuncu, bu öyküde var olan bir karakter olmalı.");
  if (adimlar.some(step => step.karakter === playable.id)) throw Error("Oyuncu aynı rotada rehber olamaz.");
  return { surum: 2, ad, oyuncu: playable.id, adimlar };
}

export function readQuestRoute(bytes: ArrayBuffer, source: QuestStory) {
  return inspectQuestRoute(decodeBoundedLocalStoryObject(bytes, QUEST_LIMIT), source);
}

export const emptyQuestStep = (room: string): QuestStep => ({ mekan: room, hedef: "", ipucu: "", karakter: null });

export function seedQuest(source: QuestStory): QuestRoute {
  return { surum: 1, ad: "", adimlar: source.rooms.slice(0, 2).map(room => emptyQuestStep(room.id)) };
}

export function eligibleQuestRooms(route: QuestRoute, source: QuestStory, slot?: number) {
  return source.rooms.filter(room => !route.adimlar.some((step, index) => index !== slot && step.mekan === room.id));
}

export function findQuestPlayer(rooms: readonly QuestRoom[], id: unknown): QuestPlayer | null {
  if (typeof id !== "string" || !id) return null;
  for (const room of rooms) {
    const actor = room.actors.find(person => person.id === id);
    if (actor) return { ...actor, homeId: room.id, homeName: room.name };
  }
  return null;
}

export function questPlayerChoices(route: QuestRoute, source: QuestStory): readonly (QuestPlayer & { guide: boolean })[] {
  const guides = new Set(route.adimlar.map(step => step.karakter));
  return source.rooms.flatMap(room => room.actors.map(actor => ({
    ...actor, homeId: room.id, homeName: room.name, guide: guides.has(actor.id),
  })));
}

export function chooseQuestPlayer(route: QuestRoute, source: QuestStory, id: string | null): QuestRoute {
  if (id === null) return route.surum === 1 ? route : { surum: 1, ad: route.ad, adimlar: route.adimlar };
  if (route.surum === 2 && route.oyuncu === id) return route;
  if (!findQuestPlayer(source.rooms, id)) throw Error("Oyuncu, bu öyküde var olan bir karakter olmalı.");
  if (route.adimlar.some(step => step.karakter === id)) throw Error("Oyuncu aynı rotada rehber olamaz.");
  return { surum: 2, ad: route.ad, oyuncu: id, adimlar: route.adimlar };
}

export function questGuideChoices(route: QuestRoute, room: QuestRoom): readonly QuestActor[] {
  return route.surum === 2 ? room.actors.filter(actor => actor.id !== route.oyuncu) : room.actors;
}

export function changeQuestRoom(step: QuestStep, room: QuestRoom): QuestStep {
  return { ...step, mekan: room.id, karakter: room.actors.some(actor => actor.id === step.karakter) ? step.karakter : null };
}

export function moveQuestStep(route: QuestRoute, slot: number, direction: -1 | 1): QuestRoute {
  const target = slot + direction;
  if (!Number.isInteger(slot) || slot < 0 || slot >= route.adimlar.length || target < 0 || target >= route.adimlar.length) return route;
  const adimlar = [...route.adimlar];
  [adimlar[slot], adimlar[target]] = [adimlar[target], adimlar[slot]];
  return { ...route, adimlar };
}

export const CLOSED_QUEST_PREVIEW: QuestPreview = Object.freeze({ index: 0, phase: "off" });
export function questPreviewTurn(current: QuestPreview, event: "open" | "clue" | "next" | "close", count: number): QuestPreview {
  if (event === "close" || count < 2 || count > 3 || !Number.isInteger(count)) return CLOSED_QUEST_PREVIEW;
  if (event === "open") return { index: 0, phase: "inspect" };
  if (current.index < 0 || current.index >= count || !Number.isInteger(current.index)) return CLOSED_QUEST_PREVIEW;
  if (event === "clue" && current.phase === "inspect") return { index: current.index, phase: "clue" };
  if (event === "next" && current.phase === "clue") {
    return current.index + 1 < count ? { index: current.index + 1, phase: "inspect" }
      : { index: current.index, phase: "done" };
  }
  return current;
}

export async function makeQuestReceipt(route: QuestRoute, original: ArrayBuffer): Promise<QuestReceipt> {
  const bytes = new TextEncoder().encode(JSON.stringify(inspectQuestRoute(route, readQuestStory(original)), null, 2) + "\n");
  if (!globalThis.crypto?.subtle || bytes.length > QUEST_LIMIT) throw Error("Dosya izini güvenli bir AURA oturumunda hesapla.");
  const hash = async (value: BufferSource) => Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", value)),
    part => part.toString(16).padStart(2, "0"),
  ).join("");
  const [routeHash, storyHash] = await Promise.all([hash(bytes), hash(original)]);
  return { bytes, routeHash, storyHash };
}
