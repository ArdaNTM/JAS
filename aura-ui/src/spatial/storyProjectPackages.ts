import { inspectStoryCast, type StoryCast } from "./storyCastDraft";
import { decodeBoundedLocalStoryObject, STORY_LIMIT } from "./storyCostumeDraft";

export const PROJECT_SOURCE_BYTES = 1_048_576;
export const PROJECT_INDEX_BYTES = PROJECT_SOURCE_BYTES * 4;
const MAX_TOTAL_PACKAGE_BYTES = PROJECT_INDEX_BYTES;
const ID = /^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const SHA = /^[a-f0-9]{64}(?![\s\S])/u;
const encoder = new TextEncoder();
const utf8 = new TextDecoder("utf-8", { fatal: true });

type RecordValue = Record<string, unknown>;
export type ProjectReviewFile = Pick<File, "name" | "size" | "arrayBuffer">;
export type CheckedProjectBatch = Readonly<{
  number: number; name: string; sha: string; story: StoryCast; file: ProjectReviewFile;
}>;
export type CheckedStoryProject = Readonly<{
  sourceSha: string; indexSha: string; people: number; rooms: number; repeats: number;
  batches: readonly CheckedProjectBatch[];
}>;

function row(value: unknown, fields: readonly string[], label: string): RecordValue {
  if (typeof value !== "object" || value === null || Array.isArray(value)
    || Object.keys(value).length !== fields.length || !fields.every(key => Object.hasOwn(value, key))) {
    throw Error(`${label}: beklenmeyen veya eksik alan var.`);
  }
  return value as RecordValue;
}
function list(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || !value.length) throw Error(`${label}: liste boş veya geçersiz.`);
  return value;
}
function id(value: unknown): string {
  if (typeof value !== "string" || !ID.test(value)) throw Error("Proje kadrosunda geçersiz bir kimlik var.");
  return value;
}
function hash(value: unknown): string {
  if (typeof value !== "string" || !SHA.test(value)) throw Error("Proje kadrosunda geçersiz bir dosya izi var.");
  return value;
}
async function digest(input: BufferSource): Promise<string> {
  if (!globalThis.crypto?.subtle) throw Error("Kadro dosyasını güvenli bir AURA oturumunda incele.");
  const output = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  return Array.from(output, byte => byte.toString(16).padStart(2, "0")).join("");
}
async function bytes(file: ProjectReviewFile, max: number): Promise<ArrayBuffer> {
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > max) {
    throw Error("Seçilen dosya boş veya inceleme boyutu sınırı dışında.");
  }
  const input = await file.arrayBuffer();
  if (input.byteLength !== file.size) throw Error("Seçilen dosya okunurken değişti.");
  return input;
}
function ordered(actual: unknown, expected: readonly unknown[]): boolean {
  return Array.isArray(actual) && actual.length === expected.length
    && expected.every((value, i) => value === actual[i]);
}
const equalFields = (left: RecordValue, right: RecordValue) =>
  Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => left[key] === right[key]);
const actorFields = ["id", "name", "role", "location", "goal", "height", "shoulders", "arms", "palette", "prop"];
const roomFields = ["id", "label", "kind", "hook"];

/**
 * Extract literal rows of the stock native file without reserializing numbers
 * (Python 1.0 and JavaScript 1 hash differently). The entire file is first
 * parsed/validated and checked against its content digest; spans are used only
 * for independently checking the supplied row anchors. No evaluation.
 */
function nativeRowSpans(input: ArrayBuffer) {
  const payload = utf8.decode(input);
  const tokens = payload.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/gu);
  let depth = 0, field = "", active = false;
  let start = -1;
  const result: Record<"characters" | "locations", string[]> = { characters: [], locations: [] };
  for (const match of tokens) {
    const [token] = match;
    if (depth === 1 && token.startsWith('"')) field = JSON.parse(token);
    else if (depth === 1 && token === "[") active = field === "locations" || field === "characters";
    else if (depth === 2 && token === "{" && active) start = match.index;
    else if (depth === 3 && token === "}" && active && start >= 0) {
      result[field as keyof typeof result].push(payload.slice(start, match.index + 1));
      start = -1;
    } else if (depth === 2 && token === "]" && active) active = false;
    if (token === "{" || token === "[") depth++;
    else if (token === "}" || token === "]") depth--;
  }
  return result;
}

export async function inspectStoryProjectFiles(
  source: ProjectReviewFile, index: ProjectReviewFile, supplied: readonly ProjectReviewFile[],
): Promise<CheckedStoryProject> {
  const [sourceBytes, indexBytes] = await Promise.all([bytes(source, PROJECT_SOURCE_BYTES), bytes(index, PROJECT_INDEX_BYTES)]);
  const [sourceSha, indexSha] = await Promise.all([digest(sourceBytes), digest(indexBytes)]);
  const raw = row(decodeBoundedLocalStoryObject(sourceBytes, PROJECT_SOURCE_BYTES),
    ["surum", "title", "premise", "characters", "locations"], "Proje kaynağı");
  const catalog = row(decodeBoundedLocalStoryObject(indexBytes, PROJECT_INDEX_BYTES),
    ["surum", "profil", "kaynak_sha256", "yapim", "karakter_sayisi", "mekan_sayisi", "paketler", "mekanlar", "karakterler"],
    "Kadro dizini");
  if (raw.surum !== 1 || catalog.surum !== 1 || catalog.profil !== "oyku-kadro-paketleri-1"
    || catalog.yapim !== "yalniz-ayri-yerel-inceleme" || hash(catalog.kaynak_sha256) !== sourceSha) {
    throw Error("Kadro dizini seçilen proje kaynağına ait değil.");
  }
  const people = list(raw.characters, "Karakterler").map(item => row(item, actorFields, "Karakter"));
  const rooms = list(raw.locations, "Mekânlar").map(item => row(item, roomFields, "Mekân"));
  const roster = list(catalog.karakterler, "Dizin kadrosu");
  const anchors = list(catalog.mekanlar, "Dizin mekânları");
  const batches = list(catalog.paketler, "Dizin paketleri");
  if (catalog.karakter_sayisi !== people.length || catalog.mekan_sayisi !== rooms.length ||
    roster.length !== people.length || anchors.length !== rooms.length || batches.length > people.length) {
    throw Error("Dizin kayıtları proje sayılarıyla eşleşmiyor.");
  }
  if (supplied.length !== batches.length) throw Error("Dizindeki paketlerin tamamını tek seçimde ekle.");
  const available = new Map<string, ProjectReviewFile>();
  let total = 0;
  for (const file of supplied) {
    // Exact names originate from the native planner, never from paths.
    if (!/^kadro-\d{4}\.json(?![\s\S])/u.test(file.name) || available.has(file.name)) {
      throw Error("Paket adları yerel dizindeki benzersiz dosyalar olmalı.");
    }
    total += file.size;
    if (total > MAX_TOTAL_PACKAGE_BYTES || file.size > STORY_LIMIT || file.size < 1) {
      throw Error("Toplam paket boyutu inceleme sınırını aşıyor.");
    }
    available.set(file.name, file);
  }
  const projectRooms = new Map(rooms.map(item => [id(item.id), item]));
  const projectPeople = new Map(people.map(item => [id(item.id), item]));
  if (projectRooms.size !== rooms.length || projectPeople.size !== people.length) {
    throw Error("Proje kaynağında yinelenen karakter veya mekân var.");
  }
  const roomPeople = new Map(rooms.map(item => [id(item.id), [] as string[]]));
  const spans = new Map(rooms.map(item => [id(item.id), [] as number[]]));
  const roomHashes = new Map<string, string>();
  const verified: CheckedProjectBatch[] = [];
  let cursor = 0;
  for (const [offset, candidate] of batches.entries()) {
    const number = offset + 1;
    const manifest = row(candidate, ["sira", "dosya", "sha256", "karakter_sayisi", "mekanlar"], "Dizin paketi");
    const name = `kadro-${String(number).padStart(4, "0")}.json`;
    const file = available.get(name);
    if (!file || manifest.sira !== number || manifest.dosya !== name) throw Error("Paket sırası veya adı değişmiş.");
    const input = await bytes(file, STORY_LIMIT);
    const sha = await digest(input);
    if (hash(manifest.sha256) !== sha) throw Error(`${name}: paket değişmiş; yeniden incele.`);
    const exact = decodeBoundedLocalStoryObject(input, STORY_LIMIT);
    const story = inspectStoryCast(exact);
    if (exact.title !== raw.title || exact.premise !== raw.premise || manifest.karakter_sayisi !== story.characters.length
      || !ordered(manifest.mekanlar, story.locations.map(site => site.id))) {
      throw Error(`${name}: konu, kadro ya da mekân sırası kaynakla eşleşmiyor.`);
    }
    const rawRows = nativeRowSpans(input);
    if (rawRows.characters.length !== story.characters.length || rawRows.locations.length !== story.locations.length) {
      throw Error("Yerel paket satırları izleriyle birlikte okunamadı.");
    }
    for (const [i, actor] of story.characters.entries()) {
      const expected = people[cursor];
      const native = row((exact.characters as unknown[])[i], actorFields, "Paket oyuncusu");
      const record = row(roster[cursor], ["kimlik", "mekan", "paket", "proje_sirasi", "varlik_sha256"], "Dizin oyuncusu");
      if (!expected || !equalFields(expected, native) || record.kimlik !== actor.id || record.mekan !== actor.location
        || record.paket !== number || record.proje_sirasi !== cursor + 1
        || hash(record.varlik_sha256) !== await digest(encoder.encode(rawRows.characters[i] + "\n"))) {
        throw Error("Proje kadrosunda kayıp, tekrar, farklı rol veya onaysız sıra var.");
      }
      roomPeople.get(actor.location)?.push(actor.id);
      cursor++;
    }
    for (const [i, room] of story.locations.entries()) {
      const original = projectRooms.get(room.id);
      const native = row((exact.locations as unknown[])[i], roomFields, "Paket mekânı");
      const anchor = await digest(encoder.encode(rawRows.locations[i] + "\n"));
      if (!original || !equalFields(original, native) || (roomHashes.has(room.id) && roomHashes.get(room.id) !== anchor)) {
        throw Error("Aynı mekânın paketler arası tanımı değişmiş.");
      }
      roomHashes.set(room.id, anchor);
      spans.get(room.id)?.push(number);
    }
    verified.push({ number, name, sha, story, file });
  }
  if (cursor !== people.length) throw Error("Projedeki kadronun tamamı paketlerde bulunmuyor.");
  let repeats = 0;
  for (const [i, room] of rooms.entries()) {
    const roomId = id(room.id);
    const expected = row(anchors[i], ["kimlik", "dayanak_sha256", "karakterler", "paketler"], "Mekân dayanağı");
    const locations = spans.get(roomId)!;
    if (!locations.length || roomId !== expected.kimlik || hash(expected.dayanak_sha256) !== roomHashes.get(roomId)
      || !ordered(expected.karakterler, roomPeople.get(roomId)!) || !ordered(expected.paketler, locations)) {
      throw Error("Mekân dayanağı veya paketler arası dağılım eşleşmiyor.");
    }
    if (locations.length > 1) repeats++;
  }
  return { sourceSha, indexSha, people: people.length, rooms: rooms.length, repeats, batches: verified };
}

export async function reopenVerifiedBatch(batch: CheckedProjectBatch): Promise<ArrayBuffer> {
  const input = await bytes(batch.file, STORY_LIMIT);
  if (await digest(input) !== batch.sha) throw Error("Paket artık incelenen dosyayla eşleşmiyor.");
  return input;
}
