import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { readStagingStory } from "./storyStagingDraft";

export const QUEST_LIMIT = 8192;
export const QUEST_TEXT = { ad: 64, hedef: 140, ipucu: 200 } as const;
const BAD_TEXT = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
type Item = Record<string, unknown>;
export type QuestActor = Readonly<{ id: string; name: string }>;
export type QuestRoom = Readonly<{ id: string; name: string; actors: readonly QuestActor[] }>;
export type QuestStory = Readonly<{ title: string; rooms: readonly QuestRoom[] }>;
export const QUEST_DIALOGUE_TEXT = { soru: 140, secenek: 100, yanit: 200 } as const;
export type QuestDialogue = Readonly<{
  soru: string; secenekler: readonly [string, string]; dogru: 0 | 1; yanit: string;
}>;
export type QuestStep = Readonly<{
  mekan: string; hedef: string; ipucu: string; karakter: string | null; sohbet?: QuestDialogue | null;
}>;
type QuestRouteContent = Readonly<{ ad: string; adimlar: readonly QuestStep[] }>;
export const QUEST_GATE_BOUNDS = { width: 198, minDepth: 110, maxDepth: 210, label: 64 } as const;
export type QuestGateEndpoint = Readonly<{ mekan: string; ad: string; x_cm: number; derinlik_cm: number }>;
export type QuestGate = Readonly<{ kimlik: string; cikis: QuestGateEndpoint; varis: QuestGateEndpoint }>;
export type QuestRoute = QuestRouteContent & (
  Readonly<{ surum: 1 }> | Readonly<{ surum: 2 | 3; oyuncu: string }>
  | Readonly<{ surum: 4; oyuncu: string; gecitler: readonly QuestGate[] }>
);

export type QuestPlayer = QuestActor & Readonly<{ homeId: string; homeName: string }>;
export type QuestReceipt = Readonly<{ bytes: Uint8Array<ArrayBuffer>; routeHash: string; storyHash: string }>;
export type QuestPreview = Readonly<{ index: number; phase: "off" | "inspect" | "retry" | "clue" | "gate" | "done" }>;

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
  if (version !== 1 && version !== 2 && version !== 3 && version !== 4) throw Error("Görev rotası sürümü 1, 2, 3 veya 4 olmalı.");
  const shape = version === 1 ? ["surum", "ad", "adimlar"] : ["surum", "ad", "oyuncu", "adimlar"];
  if (version === 4) shape.push("gecitler");
  const route = record(value, shape, "Görev rotası");
  const ad = text(route.ad, QUEST_TEXT.ad, "Rota adı");
  if (!Array.isArray(route.adimlar) || route.adimlar.length < 2 || route.adimlar.length > 3) {
    throw Error("Rotaya iki veya üç mekân ekle.");
  }
  const touched = new Set<string>();
  const adimlar = Array.from(route.adimlar).map((value, i): QuestStep => {
    const label = `${i + 1}. durak`;
    const fields = ["mekan", "hedef", "ipucu", "karakter"];
    if (version >= 3) fields.push("sohbet");
    const step = record(value, fields, label);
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
      ...(version >= 3 ? { sohbet: inspectQuestDialogue(step.sohbet, Boolean(actor), label) } : {}),
    };
  });
  if (version === 1) return { surum: 1, ad, adimlar };
  const playable = findQuestPlayer(source.rooms, route.oyuncu);
  if (!playable) throw Error("Oyuncu, bu öyküde var olan bir karakter olmalı.");
  if (adimlar.some(step => step.karakter === playable.id)) throw Error("Oyuncu aynı rotada rehber olamaz.");
  if (version === 3 && !adimlar.some(step => step.sohbet)) throw Error("Sürüm 3 rotasına en az bir rehber konuşması ekle.");
  if (version === 4) return { surum: 4, ad, oyuncu: playable.id, adimlar, gecitler: inspectQuestGates(route.gecitler, adimlar) };
  return { surum: version, ad, oyuncu: playable.id, adimlar };
}

const GATE_ID = /^[a-z][a-z0-9-]{0,23}(?![\s\S])/u;

function point(value: unknown, lo: number, hi: number, label: string) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < lo || value > hi) {
    throw Error(`${label}: ${lo} ile ${hi} arası tam santimetre yaz.`);
  }
  return value;
}

function readEndpoint(value: unknown, room: string, label: string): QuestGateEndpoint {
  const end = record(value, ["mekan", "ad", "x_cm", "derinlik_cm"], label);
  if (end.mekan !== room) throw Error(`${label}: bu uç onaylı durak sırasındaki doğru mekâna bağlı olmalı.`);
  const { width, minDepth, maxDepth } = QUEST_GATE_BOUNDS;
  return { mekan: room, ad: text(end.ad, QUEST_GATE_BOUNDS.label, label),
    x_cm: point(end.x_cm, -width, width, `${label} yatay konumu`),
    derinlik_cm: point(end.derinlik_cm, minDepth, maxDepth, `${label} derinliği`) };
}

export function inspectQuestGates(value: unknown, steps: readonly QuestStep[]): readonly QuestGate[] {
  if (!Array.isArray(value) || value.length !== steps.length - 1) {
    throw Error("Ardışık her durak çifti için ayrı bir geçit tanımla.");
  }
  const seen = new Set<string>();
  const gates = value.map((entry, index) => {
    const label = `${index+1}. geçit`;
    const item = record(entry, ["kimlik", "cikis", "varis"], label);
    if (typeof item.kimlik !== "string" || !GATE_ID.test(item.kimlik) || seen.has(item.kimlik)) {
      throw Error(`${label}: farklı ve geçerli bir geçit kimliği gerekli.`);
    }
    const gate: QuestGate = { kimlik: item.kimlik,
      cikis: readEndpoint(item.cikis, steps[index].mekan, `${label} çıkış işareti`),
      varis: readEndpoint(item.varis, steps[index+1].mekan, `${label} varış işareti`) };
    const readable = (name:string)=>name.normalize("NFC").toLocaleLowerCase("tr-TR");
    if (readable(gate.cikis.ad) === readable(gate.varis.ad)) {
      throw Error(`${label}: çıkış ve varış işaretine farklı ad ver.`);
    }
    seen.add(gate.kimlik);
    return gate;
  });
  for (const [i, gate] of gates.entries()) {
    const next = gates[i+1];
    if (next && questGateDistance(gate.varis, next.cikis) < 85) {
      throw Error(`${i+2}. durakta varış ile yeni çıkış arasında en az 85 cm bırak.`);
    }
  }
  return gates;
}

export function questGateDistance(left: QuestGateEndpoint, right: QuestGateEndpoint): number {
  return Math.hypot(left.x_cm-right.x_cm,left.derinlik_cm-right.derinlik_cm);
}

export function previewStockClue(story: QuestStory, step: QuestStep): Pick<QuestGateEndpoint,"x_cm"|"derinlik_cm"> | null {
  if (!step.karakter) return { x_cm:36, derinlik_cm:162 };
  const room = story.rooms.find(x=>x.id===step.mekan);
  if (!room) return null;
  const index = room.actors.findIndex(actor=>actor.id===step.karakter);
  if (index < 0) return null;
  const expanded = story.rooms.reduce((size,x)=>size+x.actors.length,0)>10 && room.actors.length>4;
  const x = expanded ? (index%5-2)*90 : index*90-135;
  const depth = expanded ? [125,208,42,-41,-124][Math.floor(index/5)] : 130;
  if (depth === undefined) return null;
  // Same default placement as the native stock scene, not an authored
  // mise-en-scène. Native production remains authoritative.
  return {x_cm:Math.max(-209,Math.min(209,x)),derinlik_cm:Math.min(216,Math.max(134,depth+34))};
}

const newEnd = (room: string): QuestGateEndpoint => ({ mekan: room, ad: "", x_cm: NaN, derinlik_cm: NaN });

function retainedGates(old: readonly QuestGate[], steps: readonly QuestStep[]): readonly QuestGate[] {
  // Keep exactly the authored ordered room pair. Reordering never guesses
  // a reversed connection or copies coordinates into another room.
  const used = new Set(old.map(x => x.kimlik));
  return steps.slice(0, -1).map((from, i) => {
    const next = steps[i+1];
    const found = old.find(x => x.cikis.mekan === from.mekan && x.varis.mekan === next.mekan);
    if (found) return found;
    let id = i+1;
    while (used.has(`gecit-${id}`)) id++;
    used.add(`gecit-${id}`);
    return { kimlik: `gecit-${id}`, cikis: newEnd(from.mekan), varis: newEnd(next.mekan) };
  });
}

export function chooseQuestGateMode(route: QuestRoute, enabled: boolean): QuestRoute {
  if (enabled) {
    if (route.surum === 4) return route;
    if (route.surum === 1) throw Error("Yürünebilir geçitleri düzenlemeden önce oyuncuyu seç.");
    return { ...route, surum: 4, adimlar: route.adimlar.map(step=>({...step,sohbet:step.sohbet ?? null})),
      gecitler: retainedGates([],route.adimlar) };
  }
  if (route.surum !== 4) return route;
  return amendQuestSteps({ surum: 2, oyuncu: route.oyuncu, ad: route.ad, adimlar: route.adimlar }, route.adimlar);
}

export function updateQuestGate(route: QuestRoute, index: number, side: "cikis" | "varis",
    patch: Partial<Pick<QuestGateEndpoint,"ad"|"x_cm"|"derinlik_cm">>): QuestRoute {
  if (route.surum !== 4 || !Number.isSafeInteger(index) || !route.gecitler[index]) return route;
  const old = route.gecitler[index];
  // Room and edge identifiers are governed by the adjacent route steps.
  const start = old[side];
  const change = { mekan:start.mekan, ad:patch.ad ?? start.ad, x_cm:patch.x_cm ?? start.x_cm,
    derinlik_cm:patch.derinlik_cm ?? start.derinlik_cm };
  return { ...route, gecitler:route.gecitler.map((item, i)=>i===index ? {...old,[side]:change} : item) };
}

function inspectQuestDialogue(value: unknown, hasGuide: boolean, label: string): QuestDialogue | null {
  if (value === null) return null;
  if (!hasGuide) throw Error(`${label}: konuşma için bu mekândan bir rehber seç.`);
  const dialogue = record(value, ["soru", "secenekler", "dogru", "yanit"], `${label} konuşması`);
  if (!Array.isArray(dialogue.secenekler) || dialogue.secenekler.length !== 2) {
    throw Error(`${label}: konuşmaya iki cevap seçeneği ekle.`);
  }
  const soru = text(dialogue.soru, QUEST_DIALOGUE_TEXT.soru, `${label} sorusu`);
  const first = text(dialogue.secenekler[0], QUEST_DIALOGUE_TEXT.secenek, `${label} birinci cevap`);
  const second = text(dialogue.secenekler[1], QUEST_DIALOGUE_TEXT.secenek, `${label} ikinci cevap`);
  const folded = (option: string) => option.normalize("NFC").replaceAll("İ", "i").replaceAll("I", "ı").toLowerCase();
  if (folded(first) === folded(second)) throw Error(`${label}: iki cevap seçeneği farklı olmalı.`);
  if (dialogue.dogru !== 0 && dialogue.dogru !== 1) throw Error(`${label}: doğru cevabı seç.`);
  const yanit = text(dialogue.yanit, QUEST_DIALOGUE_TEXT.yanit, `${label} rehber yanıtı`);
  return { soru, secenekler: [first, second], dogru: dialogue.dogru, yanit };
}

export const blankQuestDialogue = (): QuestDialogue => ({ soru: "", secenekler: ["", ""], dogru: 0, yanit: "" });

function stripQuestDialogue(step: QuestStep): QuestStep {
  const { mekan, hedef, ipucu, karakter } = step;
  return { mekan, hedef, ipucu, karakter };
}

export function amendQuestSteps(route: QuestRoute, steps: readonly QuestStep[]): QuestRoute {
  if (route.surum === 1) return { ...route, adimlar: steps.map(stripQuestDialogue) };
  if (route.surum === 4) return { ...route, adimlar: steps.map(step=>({...step,sohbet:step.karakter ? step.sohbet ?? null : null})),
    gecitler:retainedGates(route.gecitler,steps) };
  if (steps.some(step => step.karakter && step.sohbet)) {
    return { ...route, surum: 3, adimlar: steps.map(step => ({
      ...step, sohbet: step.karakter ? step.sohbet ?? null : null,
    })) };
  }
  return { ...route, surum: 2, adimlar: steps.map(stripQuestDialogue) };
}

export function updateQuestStep(route: QuestRoute, slot: number, patch: Partial<QuestStep>): QuestRoute {
  if (!route.adimlar[slot]) return route;
  return amendQuestSteps(route, route.adimlar.map((row, i) => {
    if (i !== slot) return row;
    const updated = { ...row, ...patch };
    // Handing a scripted question to another speaker must be an explicit edit.
    return updated.karakter !== row.karakter ? { ...updated, sohbet: null } : updated;
  }));
}

export type QuestPreviewEvent = "open" | "clue" | "next" | "close" | "answer-first" | "answer-second" | "gate";
export function questDialoguePreview(
  prior: QuestPreview, event: QuestPreviewEvent, route: QuestRoute,
): QuestPreview {
  const dialogue = route.adimlar[prior.index]?.sohbet;
  if (event === "answer-first" || event === "answer-second") {
    if (!dialogue || (prior.phase !== "inspect" && prior.phase !== "retry")) return prior;
    return { index: prior.index, phase: (event === "answer-first" ? 0 : 1) === dialogue.dogru ? "clue" : "retry" };
  }
  if (event === "clue" && dialogue) return prior;
  if (event === "gate") {
    return route.surum === 4 && prior.phase === "clue" && route.gecitler[prior.index]
      ? { index: prior.index, phase: "gate" } : prior;
  }
  if (route.surum === 4 && event === "next") {
    if (route.gecitler[prior.index]) return prior.phase === "gate" ? { index: prior.index+1, phase: "inspect" } : prior;
  }
  return questPreviewTurn(prior, event, route.adimlar.length);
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
  if (id === null) {
    if (route.surum === 4) throw Error("Işık işaretine dönmeden önce yürünebilir geçitleri kapat.");
    if (route.surum === 3) throw Error("Işık işaretine dönmeden önce rehber konuşmalarını kaldır.");
    return route.surum === 1 ? route : { surum: 1, ad: route.ad, adimlar: route.adimlar };
  }
  if (route.surum !== 1 && route.oyuncu === id) return route;
  if (!findQuestPlayer(source.rooms, id)) throw Error("Oyuncu, bu öyküde var olan bir karakter olmalı.");
  if (route.adimlar.some(step => step.karakter === id)) throw Error("Oyuncu aynı rotada rehber olamaz.");
  if (route.surum === 4) return { ...route, oyuncu: id };
  return { surum: route.surum === 3 ? 3 : 2, ad: route.ad, oyuncu: id, adimlar: route.adimlar };
}

export function questGuideChoices(route: QuestRoute, room: QuestRoom): readonly QuestActor[] {
  return route.surum !== 1 ? room.actors.filter(actor => actor.id !== route.oyuncu) : room.actors;
}

export function changeQuestRoom(step: QuestStep, room: QuestRoom): QuestStep {
  return { ...step, mekan: room.id, karakter: room.actors.some(actor => actor.id === step.karakter) ? step.karakter : null };
}

export function moveQuestStep(route: QuestRoute, slot: number, direction: -1 | 1): QuestRoute {
  const target = slot + direction;
  if (!Number.isInteger(slot) || slot < 0 || slot >= route.adimlar.length || target < 0 || target >= route.adimlar.length) return route;
  const adimlar = [...route.adimlar];
  [adimlar[slot], adimlar[target]] = [adimlar[target], adimlar[slot]];
  return route.surum === 4 ? amendQuestSteps(route, adimlar) : { ...route, adimlar };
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
