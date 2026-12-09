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

const NATIVE_MANIFEST_BYTES = 64_000;
const GLB_BYTES = 16_000_000;
export type CheckedProjectManifest = Readonly<{
  batch: number;
  manifestSha: string;
  sourceSha: string;
  actors: number;
  rooms: number;
  assetBytes: number;
}>;

function manifestObject(value: unknown): RecordValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw Error("Üretim bildirimi beklenen yerel biçimde değil.");
  }
  return value as RecordValue;
}

export async function inspectProjectManifest(
  file: ProjectReviewFile, expected: CheckedProjectBatch,
): Promise<CheckedProjectManifest> {
  const snapshot = await bytes(file, NATIVE_MANIFEST_BYTES);
  const manifest = decodeBoundedLocalStoryObject(snapshot, NATIVE_MANIFEST_BYTES);
  if (manifest.mode !== "parametric-game-blockout" || manifest.external_upload !== false
    || manifest.brief_sha256 !== expected.sha || manifest.title !== expected.story.title
    || manifest.premise !== expected.story.premise) {
    throw Error("Bu üretim bildirimi seçilen onaylı paketten gelmiyor.");
  }
  if (Object.hasOwn(manifest, "local_quest_route") || Object.hasOwn(manifest, "local_staging_montage")) {
    throw Error("Özel rota veya kurgu içeren paket kendi Godot projesinde açılmalı.");
  }
  const people = list(manifest.characters, "Üretilen karakterler");
  const rooms = list(manifest.locations, "Üretilen mekânlar");
  if (people.length !== expected.story.characters.length || rooms.length !== expected.story.locations.length) {
    throw Error("Üretim, incelenen tam karakter veya mekân sayısıyla eşleşmiyor.");
  }
  let assetBytes = 0;
  function geometry(value: unknown, leaf: string) {
    const files = manifestObject(value);
    const glb = row(files.glb, ["file", "bytes", "sha256"], "GLB bildirimi");
    if (glb.file !== leaf || typeof glb.bytes !== "number" || !Number.isSafeInteger(glb.bytes)
      || glb.bytes < 1 || glb.bytes > GLB_BYTES) throw Error("Bildirilen GLB adı veya boyutu eşleşmiyor.");
    hash(glb.sha256);
    assetBytes += glb.bytes;
  }
  for (const [i, source] of expected.story.characters.entries()) {
    const actual = manifestObject(people[i]);
    if (actorFields.some(key => actual[key] !== source[key as keyof typeof source])) {
      throw Error("Üretilen karakterin sırası, rolü veya malzeme seçimi paketten farklı.");
    }
    geometry(actual.files,`karakter-${source.id}.glb`);
  }
  for (const [i, source] of expected.story.locations.entries()) {
    const actual = manifestObject(rooms[i]);
    if (roomFields.some(key => actual[key] !== source[key as keyof typeof source])
      || !ordered(actual.cast_ids, expected.story.characters.filter(actor => actor.location === source.id).map(actor => actor.id))) {
      throw Error("Üretilen mekân veya içindeki oyuncular onaylı paketten farklı.");
    }
    geometry(actual.files,`mekan-${source.id}.glb`);
  }
  return { batch: expected.number, manifestSha: await digest(snapshot), sourceSha: expected.sha,
    actors: people.length, rooms: rooms.length, assetBytes };
}

export function projectExportSelection(
  project: CheckedStoryProject, selections: ReadonlyMap<number, CheckedProjectManifest>,
) {
  const all = project.batches.map(batch => selections.get(batch.number));
  if (all.some((item, i) => !item || item.batch !== project.batches[i].number
      || item.sourceSha !== project.batches[i].sha || !SHA.test(item.manifestSha))) return null;
  const ready = all as CheckedProjectManifest[];
  if (new Set(ready.map(item => item.manifestSha)).size !== ready.length) {
    throw Error("Aynı üretim bildirimi iki farklı pakette kullanılamaz.");
  }
  const size = ready.reduce((total, item) => total + item.assetBytes, 0);
  if (size > 192_000_000) throw Error("Birleşik yerel Godot inceleme boyutu sınırı aşıldı. Hiçbir varlık kırpılmadı.");
  return ready.map(item => `${item.batch}:${item.manifestSha}`);
}

const GODOT_RECEIPT_BYTES = 600_000;
const GODOT_EXTRA_TOOLS = [
  ["quest_passages.gd"],
  ["quest_passages.gd","portrait_light_study.gd","portrait_studio_controls.gd"],
] as const;
const GODOT_FILES = [
  "project.godot", "review.tscn", "review.gd", "portrait_review.gd",
  "staging.gd", "practical_lights.gd", "workbench.gd", "wall_rack.gd",
  "quest_route.gd", "quest_route_review.gd", "quest_actor.gd", "aura-story.json",
  "godot-aktarim.json", "aura-proje-aktarim-kaynagi.json",
] as const;

export async function inspectStudioDelivery(
  provenanceFile: ProjectReviewFile, receiptFile: ProjectReviewFile,
  proof: CheckedStoryProject, selections: ReadonlyMap<number, CheckedProjectManifest>,
) {
  const given = projectExportSelection(proof,selections);
  if (!given) throw Error("Teslimi incelemek için önce tüm üretim izlerini seç.");
  const [basisRaw, receiptRaw] = await Promise.all([
    bytes(provenanceFile,GODOT_RECEIPT_BYTES), bytes(receiptFile,GODOT_RECEIPT_BYTES),
  ]);
  const basis = row(decodeBoundedLocalStoryObject(basisRaw,GODOT_RECEIPT_BYTES),
    ["surum","profil","proje_sha256","dizin_sha256","paketler","mekan_dayanaklari","sahneler_ayri"],"Godot aktarım dayanağı");
  const rawReceipt=decodeBoundedLocalStoryObject(receiptRaw,GODOT_RECEIPT_BYTES);
  const extended=rawReceipt.surum===2;
  const receipt = row(rawReceipt,
    ["surum","profil","proje_sha256","dizin_sha256","kaynak_kaydi_sha256","karakter_sayisi","sahne_sayisi","dosyalar",...(extended?["ek_kaynaklar"]:[])],"Godot teslim makbuzu");
  const extraFiles=extended?GODOT_EXTRA_TOOLS.find(group=>ordered(receipt.ek_kaynaklar,[...group])):[];
  if (basis.surum !== 1 || basis.profil !== "yerel-kadro-birlesik-inceleme-1" || basis.sahneler_ayri !== true
    || (!extended && receipt.surum !== 1) || receipt.profil !== (extended?"yerel-godot-teslim-2":"yerel-godot-teslim-1")
    || !extraFiles
    || basis.proje_sha256 !== proof.sourceSha || basis.dizin_sha256 !== proof.indexSha
    || receipt.proje_sha256 !== proof.sourceSha || receipt.dizin_sha256 !== proof.indexSha) {
    throw Error("Teslim dosyaları seçili proje ve kadro diziniyle eşleşmiyor.");
  }
  const packages = list(basis.paketler,"Godot üretim kaynakları");
  if (packages.length !== given.length) throw Error("Godot tesliminde onaylı üretim paketlerinin tümü bulunmuyor.");
  // Provenance is a closed JSON graph of strings, booleans and integers only,
  // so compact UTF-8 JS encoding here matches the Python native writer.
  const sceneMap = new Map<string,{ actors: string[]; packages: number[] }>();
  const scenes: string[] = [];
  const actors: string[] = [];
  for (const [i, batch] of proof.batches.entries()) {
    const item = row(packages[i],["sira","plan_sha256","paket_sha256","karakterler","sahneler"],"Godot üretim kaynağı");
    const names = batch.story.characters.map(actor=>actor.id);
    const variants = batch.story.locations.map(room=>`p${String(batch.number).padStart(4,"0")}-${room.id}`);
    if (item.sira !== batch.number || item.plan_sha256 !== batch.sha
      || `${batch.number}:${item.paket_sha256}` !== given[i]
      || !ordered(item.karakterler,names) || !ordered(item.sahneler,variants)) {
      throw Error("Godot tesliminin üretim paketleri seçilen dosya izleriyle eşleşmiyor.");
    }
    actors.push(...names);
    scenes.push(...variants);
    for (const room of batch.story.locations) {
      const current = sceneMap.get(room.id) ?? { actors: [], packages: [] };
      current.packages.push(batch.number);
      current.actors.push(...batch.story.characters.filter(actor=>actor.location===room.id).map(actor=>actor.id));
      sceneMap.set(room.id,current);
    }
  }
  const anchors = list(basis.mekan_dayanaklari,"Ortak mekân dayanakları");
  if (anchors.length !== sceneMap.size) throw Error("Projedeki ortak mekân dayanakları eksik.");
  const seen = new Set<string>();
  for (const entry of anchors) {
    const anchor = row(entry,["kimlik","dayanak_sha256","karakterler","paketler"],"Ortak mekân dayanağı");
    const id = typeof anchor.kimlik === "string" ? anchor.kimlik : "";
    const expected = sceneMap.get(id);
    if (!expected || seen.has(id) || !ordered(anchor.karakterler,expected.actors)
      || !ordered(anchor.paketler,expected.packages)) throw Error("Ortak mekân dayanağındaki oyuncular veya paketler değişmiş.");
    hash(anchor.dayanak_sha256);
    seen.add(id);
  }
  const basisCanonical = encoder.encode(JSON.stringify(basis)+"\n");
  if (receipt.kaynak_kaydi_sha256 !== await digest(basisCanonical)) {
    throw Error("Teslim makbuzu aynı Godot aktarım dayanağına ait değil.");
  }
  const keys = [...GODOT_FILES,...extraFiles,...actors.map(name=>`karakterler/${name}.tscn`),...scenes.map(name=>`mekanlar/${name}.tscn`)];
  const files = row(receipt.dosyalar,keys,"Godot teslim dosyaları");
  if (receipt.karakter_sayisi !== actors.length || receipt.sahne_sayisi !== scenes.length) {
    throw Error("Teslim makbuzundaki karakter veya sahne sayısı farklı.");
  }
  for (const key of keys) {
    const delivered = row(files[key],["sha256","bayt"],"Teslim dosyası izi");
    hash(delivered.sha256);
    if (typeof delivered.bayt !== "number" || !Number.isSafeInteger(delivered.bayt)
      || delivered.bayt < 1 || delivered.bayt > 24_000_000) throw Error("Teslim dosya boyutu geçersiz.");
  }
  return { receiptSha: await digest(receiptRaw), actors: actors.length, scenes: scenes.length, files: keys.length };
}
