import { inspectStoryCast, type StoryCast } from "./storyCastDraft";
import { STORY_CAST_BATCH, STORY_LIMIT } from "./storyCostumeDraft";
import { decodeBoundedLocalStoryObject } from "../spatial/storyCostumeDraft";

export const PROPOSAL_BYTES = 96_000;
export const ROLE_REVIEW_LIMIT = 60;

export function requestedRoleCount(value: string) {
  const clean = value.trim();
  if (!/^[1-9][0-9]?(?![\s\S])/u.test(clean)) return null;
  const count = Number(clean);
  return count <= ROLE_REVIEW_LIMIT ? count : null;
}
const KEY = /^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const DENIED = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>{}`]|(?:^|\b)(?:https?:\/\/|res:\/\/|file:|data:|www\.|[a-z]:[\\/])|(?:^|[\s(])[\\/][\w.~/-]|\.\.[\\/]/iu;
export type Role = Record<"kimlik" | "rol" | "amac" | "gerekce", string>;

function validate(value: unknown, fields: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== fields.length
    || fields.some(key => !Object.hasOwn(value, key))) throw Error("Rol önerisinin alanları eksik veya beklenenden farklı.");
  return value as Record<string, unknown>;
}
function plain(value: unknown, max: number) {
  if (typeof value !== "string" || value !== value.trim() || Array.from(value).length > max || !value || DENIED.test(value)) {
    throw Error("Rol önerisi bağlantısız ve görünür Türkçe düz metin olmalı.");
  }
  return value;
}
const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase("tr-TR").replace(/\s+/gu, " ");
export function readLocalRoleProposal(buffer: ArrayBuffer, brief: string, requested?: number) {
  const idea = validate(decodeBoundedLocalStoryObject(buffer, PROPOSAL_BYTES),
    ["surum", "kaynak_sha256", "onerilen_sayi", "gerekce", "roller"]);
  if (idea.surum !== 1 || idea.kaynak_sha256 !== brief) {
    throw Error("Bu rol önerisi seçili öykü başlangıcına ait değil.");
  }
  if (!Array.isArray(idea.roller) || idea.roller.length < 1 || idea.roller.length > ROLE_REVIEW_LIMIT
    || idea.onerilen_sayi !== idea.roller.length) throw Error("Önerilen sayı tam rol listesiyle eşleşmiyor.");
  if (requested !== undefined && (!Number.isInteger(requested) || requested < 1
    || requested > ROLE_REVIEW_LIMIT || idea.roller.length !== requested)) {
    throw Error(`İstenen ${requested} rol ile dosyadaki ${idea.roller.length} rol eşleşmiyor. Roller seçilmedi.`);
  }
  const seen = new Map<string, Set<string>>(["kimlik", "rol", "amac", "gerekce"].map(key => [key, new Set<string>()]));
  const roles: Role[] = idea.roller.map(value => {
    const row = validate(value, ["kimlik", "rol", "amac", "gerekce"]);
    if (typeof row.kimlik !== "string" || !KEY.test(row.kimlik)) throw Error("Rol kimliği geçersiz.");
    const role = { kimlik: row.kimlik, rol: plain(row.rol, 80), amac: plain(row.amac, 160), gerekce: plain(row.gerekce, 200) };
    for (const [key, text] of Object.entries(role)) {
      const expected = normalize(text);
      const existing = seen.get(key)!;
      if (existing.has(expected)) throw Error("Yinelenen rol, amaç veya gerekçe var.");
      existing.add(expected);
    }
    return role;
  });
  return { rationale: plain(idea.gerekce, 480), roles };
}

export const ADOPTED_STORY_BYTES = 1_048_576;
const SHA = /^[a-f0-9]{64}(?![\s\S])/u;
const NORMAL_FIELDS = ["title", "premise", "characters", "locations"];
const MAX_STAGED_ROOMS = 12;
export type RoleSuggestion = ReturnType<typeof readLocalRoleProposal>;

export type ApprovedRoleReference = Readonly<{
  sourceSha: string;
  exactPremise: string;
  requested?: number;
  roleSha: string;
  proposal: RoleSuggestion;
  bytes: ArrayBuffer;
}>;

export type RoleStoryReceipt = Readonly<{
  sha: string;
  roleSha: string;
  kind: "paket" | "proje";
  title: string;
  premise: string;
  characters: StoryCast["characters"];
  locations: StoryCast["locations"];
  bytes: ArrayBuffer;
}>;

async function sha256(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) throw Error("İnceleme izini güvenli AURA oturumunda hesapla.");
  const output = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(output, byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function prepareRoleReference(input: ArrayBuffer, sourceSha: string, exactPremise: string, requested?: number): Promise<ApprovedRoleReference> {
  if (!SHA.test(sourceSha)) throw Error("Önce seçilen öykü başlangıcını incele.");
  // The byte copy, parsed representation and digest all refer to one snapshot.
  const bytes = input.slice(0);
  const proposal = readLocalRoleProposal(bytes, sourceSha, requested);
  for (const role of proposal.roles) {
    if (Array.from(role.rol).length > 74) {
      throw Error("Kadroya aktarmadan önce uzun rol adlarını 74 karaktere indirip yeniden incele.");
    }
  }
  return { sourceSha, exactPremise, requested, roleSha: await sha256(bytes), proposal, bytes };
}

function oneId(value: unknown): string {
  if (typeof value !== "string" || !KEY.test(value)) throw Error("Öyküde geçersiz bir karakter veya mekân kimliği var.");
  return value;
}

function sourceRows(value: unknown, maximum: number) {
  if (!Array.isArray(value) || !value.length || value.length > maximum) {
    throw Error("Taslakta boş ya da inceleme sınırı dışında bir liste var.");
  }
  return value as unknown[];
}

/**
 * Independently compare every editable actor to the role selection. A local
 * draft is not proof of provider identity or approval, so we never mint a
 * Blender approval here. The exact project/piece still goes through its
 * regular approved pipeline.
 */
export async function inspectRoleStory(buffer: ArrayBuffer, reference: ApprovedRoleReference): Promise<RoleStoryReceipt> {
  const snapshot = buffer.slice(0);
  const proposal = readLocalRoleProposal(reference.bytes, reference.sourceSha, reference.requested);
  if (await sha256(reference.bytes) !== reference.roleSha) throw Error("İncelenen rol dosyası değişti.");
  const decoded = decodeBoundedLocalStoryObject(snapshot, ADOPTED_STORY_BYTES);
  const project = Object.hasOwn(decoded, "surum");
  const source = validate(decoded, project ? ["surum", ...NORMAL_FIELDS] : NORMAL_FIELDS);
  if ((project && source.surum !== 1) || (!project && snapshot.byteLength > STORY_LIMIT)) {
    throw Error("Kadro taslağı desteklenen yerel biçimde değil.");
  }
  if (source.premise !== reference.exactPremise) throw Error("Kadro taslağı incelenen kısa öykü konusunu değiştirmiş.");
  const people = sourceRows(source.characters, project ? ROLE_REVIEW_LIMIT : STORY_CAST_BATCH);
  const sites = sourceRows(source.locations, Math.min(people.length, people.length > STORY_CAST_BATCH ? MAX_STAGED_ROOMS : 3));
  if (people.length !== proposal.roles.length) throw Error("Yerel taslaktaki karakter sayısı incelenen rollerle eşleşmiyor.");
  const headers = { title: source.title, premise: source.premise };
  const rooms = new Map<string, unknown>();
  const owned = new Map<string, unknown[]>();
  for (const raw of sites) {
    const site = validate(raw, ["id", "label", "kind", "hook"]);
    const id = oneId(site.id);
    if (rooms.has(id)) throw Error("Kadro taslağında yinelenen mekân var.");
    rooms.set(id, site);
    owned.set(id, []);
  }
  const ids = new Set<string>();
  for (const [i, raw] of people.entries()) {
    const actor = validate(raw, ["id", "name", "role", "location", "goal", "height", "shoulders", "arms", "palette", "prop"]);
    const approved = proposal.roles[i];
    const id = oneId(actor.id);
    const room = oneId(actor.location);
    if (ids.has(id) || id !== approved.kimlik || actor.role !== approved.rol || actor.goal !== approved.amac) {
      throw Error("Karakter sırası, rolü veya amacı incelenen dosyadan farklı.");
    }
    const group = owned.get(room);
    if (!group) throw Error("Karakter taslakta bulunmayan bir mekâna yerleştirildi.");
    group.push(actor);
    ids.add(id);
  }
  // Reuse the stock validator per bounded room slice, then independently
  // enforce global uniqueness and the exact cross-slice character ordering.
  const characters = new Map<string, StoryCast["characters"][number]>();
  const locations: StoryCast["locations"][number][] = [];
  const roomNames = new Set<string>();
  const actorNames = new Set<string>();
  for (const [id, location] of rooms) {
    const group = owned.get(id)!;
    if (!group.length) throw Error("Taslakta hiçbir karakterin bulunmadığı bir mekân var.");
    for (let offset = 0; offset < group.length; offset += STORY_CAST_BATCH) {
      const checked = inspectStoryCast({ ...headers, locations: [location], characters: group.slice(offset, offset + STORY_CAST_BATCH) });
      const room = checked.locations[0];
      if (!offset) {
        const name = normalize(room.label);
        if (roomNames.has(name)) throw Error("Taslakta yinelenen mekân adı var.");
        roomNames.add(name);
        locations.push(room);
      }
      for (const actor of checked.characters) {
        const name = normalize(actor.name);
        if (actorNames.has(name)) throw Error("Taslakta yinelenen karakter adı var.");
        actorNames.add(name);
        characters.set(actor.id, actor);
      }
    }
  }
  return {
    sha: await sha256(snapshot), roleSha: reference.roleSha, kind: project ? "proje" : "paket",
    title: source.title as string, premise: source.premise as string, locations,
    characters: proposal.roles.map(role => characters.get(role.kimlik)!),
    bytes: snapshot,
  };
}

export type RoleCastSceneDraft = Readonly<{
  actors: Readonly<Record<string, Readonly<Pick<StoryCast["characters"][number], "name" | "location">>>>;
  rooms: Readonly<Record<string, Readonly<Pick<StoryCast["locations"][number], "label" | "kind" | "hook">>>>;
}>;

export function beginRoleCastSceneEdit(receipt: RoleStoryReceipt): RoleCastSceneDraft {
  return {
    actors: Object.fromEntries(receipt.characters.map(({ id, name, location }) => [id, { name, location }])),
    rooms: Object.fromEntries(receipt.locations.map(({ id, label, kind, hook }) => [id, { label, kind, hook }])),
  };
}

function exactEditKeys(open: string[], baseline: readonly { id: string }[]) {
  return open.length === baseline.length && baseline.every(item => open.includes(item.id));
}

/** The editor can revise only display and staging fields. Order and stable role/scene
 * anchors come from the original exact bytes, never editable form state. */
export async function inspectRoleCastSceneEdit(original: RoleStoryReceipt, reference: ApprovedRoleReference,
  edit: RoleCastSceneDraft): Promise<RoleStoryReceipt> {
  const prior = await inspectRoleStory(original.bytes, reference);
  if (prior.sha !== original.sha || prior.roleSha !== original.roleSha) throw Error("Açılan kadro kaynağı değişti.");
  if (!exactEditKeys(Object.keys(edit.actors), prior.characters) || !exactEditKeys(Object.keys(edit.rooms), prior.locations)) {
    throw Error("Bu düzenlemede incelenen karakter veya mekân kimlikleri eklenemez ve çıkarılamaz.");
  }
  const locations = prior.locations.map(originalRoom => {
    const { label, kind, hook } = edit.rooms[originalRoom.id];
    return { ...originalRoom, label, kind, hook };
  });
  const characters = prior.characters.map(originalActor => {
    const { name, location } = edit.actors[originalActor.id];
    return { ...originalActor, name, location };
  });
  const encode = (story:StoryCast) =>
    new TextEncoder().encode(JSON.stringify(prior.kind === "proje" ? {surum:1,...story} : story) + "\n");
  const output=encode({title:prior.title,premise:prior.premise,locations,characters});
  // Reuse project-size, duplicate name, occupancy, shape, and exact role validation.
  const checked = await inspectRoleStory(output.buffer, reference);
  if (JSON.stringify(beginRoleCastSceneEdit(checked)) === JSON.stringify(beginRoleCastSceneEdit(prior))) {
    throw Error("Yeni kaynak hazırlamak için bir karakteri veya mekânı değiştir.");
  }
  // Draft controls may contain boundary spaces; native package sealing requires
  // the exact visible normalized fields. Hash the bytes that will actually open.
  const canonical=encode({title:checked.title,premise:checked.premise,locations:checked.locations,characters:checked.characters});
  if (new TextDecoder().decode(output) === new TextDecoder().decode(canonical))return checked;
  return inspectRoleStory(canonical.buffer,reference);
}
