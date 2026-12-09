/** A local authoring file is not a new story source or permission. */
import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { STORY_CAST_TEXT_LIMITS, STORY_LAYOUTS } from "./storyCastDraft";
import {
  beginRoleCastSceneEdit, type RoleCastSceneDraft, type RoleStoryReceipt,
} from "./storyRoleAdoption";

export const ROLE_SCENE_REVISION_FILE = "aura-kadro-duzenlemesi.json";
export const ROLE_SCENE_REVISION_BYTES = 48 * 1024;
type RoomEdit = RoleCastSceneDraft["rooms"][string];
type ActorEdit = RoleCastSceneDraft["actors"][string];
type ParsedObject = Record<string, unknown>;
type ActorPatch = Readonly<{ kimlik: string; ad: string; mekan: string }>;
type RoomPatch = Readonly<{ kimlik: string; ad: string; duzen: RoomEdit["kind"]; olay: string }>;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

function row(value: unknown, fields: readonly string[], label: string): ParsedObject {
  if (typeof value !== "object" || !value || Array.isArray(value) || Object.keys(value).length !== fields.length
    || !fields.every(key => Object.hasOwn(value, key))) throw Error(label + ": beklenmeyen veya eksik alan var.");
  return value as ParsedObject;
}

function list(value: unknown, cap: number, label: string) {
  if (!Array.isArray(value) || value.length > cap) throw Error(label + ": açık kadrodan daha fazla satır var.");
  return value as unknown[];
}

function readText(value: unknown, limit: number, label: string) {
  // Permit empty pending editor fields so work can be recovered, but not invisible
  // controls, oversized text, or non-strings. Final story validation is separate.
  if (typeof value !== "string" || Array.from(value).length > limit || HIDDEN.test(value)) {
    throw Error(label + ": metin sınırı aşıldı veya görünmeyen karakter var.");
  }
  return value;
}

function actorDiff(first: ActorEdit, next: ActorEdit) {
  return first.name !== next.name || first.location !== next.location;
}

function roomDiff(first: RoomEdit, next: RoomEdit) {
  return first.label !== next.label || first.kind !== next.kind || first.hook !== next.hook;
}

export function roleSceneChanges(original: RoleStoryReceipt, draft: RoleCastSceneDraft) {
  const actors: ActorPatch[] = [];
  const rooms: RoomPatch[] = [];
  for (const actor of original.characters) {
    const next = draft.actors[actor.id];
    if (actorDiff(actor, next)) actors.push({ kimlik: actor.id, ad: next.name, mekan: next.location });
  }
  for (const room of original.locations) {
    const next = draft.rooms[room.id];
    if (roomDiff(room, next)) rooms.push({ kimlik: room.id, ad: next.label, duzen: next.kind, olay: next.hook });
  }
  return { actors, rooms };
}

export function writeRoleSceneRevision(original: RoleStoryReceipt, draft: RoleCastSceneDraft) {
  const changes = roleSceneChanges(original, draft);
  if (!changes.actors.length && !changes.rooms.length) throw Error("Saklamak için karakterde veya mekânda bir değişiklik yap.");
  const output = new TextEncoder().encode(JSON.stringify({
    surum: 1, kaynak_kadro_sha256: original.sha, rol_sha256: original.roleSha,
    karakterler: changes.actors, mekanlar: changes.rooms,
  }) + "\n");
  // Use exactly the same strict bounded vocabulary for both sides.
  readRoleSceneRevision(output.buffer, original);
  return output.buffer;
}

export function readRoleSceneRevision(bytes: ArrayBuffer, original: RoleStoryReceipt): RoleCastSceneDraft {
  const file = row(decodeBoundedLocalStoryObject(bytes, ROLE_SCENE_REVISION_BYTES),
    ["surum", "kaynak_kadro_sha256", "rol_sha256", "karakterler", "mekanlar"], "Düzenleme dosyası");
  if (file.surum !== 1 || file.kaynak_kadro_sha256 !== original.sha || file.rol_sha256 !== original.roleSha) {
    throw Error("Düzenleme dosyası açık kadro ve incelenen rollerle eşleşmiyor.");
  }
  const empty = beginRoleCastSceneEdit(original);
  const actors = { ...empty.actors };
  const rooms = { ...empty.rooms };
  const seen = new Set<string>();
  for (const value of list(file.karakterler, original.characters.length, "Karakter değişiklikleri")) {
    const item = row(value, ["kimlik", "ad", "mekan"], "Karakter değişikliği");
    const id = item.kimlik, room = item.mekan;
    if (typeof id !== "string" || !Object.hasOwn(actors,id) || seen.has(id)
      || typeof room !== "string" || !Object.hasOwn(rooms,room)) {
      throw Error("Düzenlemede olmayan, yinelenen veya başka bir mekâna ait karakter kimliği var.");
    }
    const candidate = { name: readText(item.ad, STORY_CAST_TEXT_LIMITS.name * 2, "Karakter adı"), location: room };
    if (!actorDiff(actors[id], candidate)) throw Error("Karakter satırı açık kadrodan farklı değil.");
    actors[id] = candidate;
    seen.add(id);
  }
  seen.clear();
  for (const value of list(file.mekanlar, original.locations.length, "Mekân değişiklikleri")) {
    const item = row(value, ["kimlik", "ad", "duzen", "olay"], "Mekân değişikliği");
    const id = item.kimlik, kind = item.duzen;
    if (typeof id !== "string" || !Object.hasOwn(rooms,id) || seen.has(id)
      || typeof kind !== "string" || !Object.hasOwn(STORY_LAYOUTS,kind)) {
      throw Error("Düzenlemede olmayan, yinelenen veya geçersiz düzen kullanan mekân var.");
    }
    const candidate: RoomEdit = { label: readText(item.ad, STORY_CAST_TEXT_LIMITS.label * 2, "Mekân adı"),
      kind: kind as RoomEdit["kind"], hook: readText(item.olay, STORY_CAST_TEXT_LIMITS.hook * 2, "Mekân olayı") };
    if (!roomDiff(rooms[id], candidate)) throw Error("Mekân satırı açık kadrodan farklı değil.");
    rooms[id] = candidate;
    seen.add(id);
  }
  const draft = { actors, rooms };
  const changed = roleSceneChanges(original,draft);
  if (!changed.actors.length && !changed.rooms.length) throw Error("Düzenleme dosyasında değişiklik yok.");
  return draft;
}
