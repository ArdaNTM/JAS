import { decodeBoundedLocalStoryObject, STORY_CAST_BATCH, STORY_LIMIT } from "./storyCostumeDraft.ts";

export const LARGE_STORY_PROFILE = "roster-25-v1";
export const STORY_MANIFEST_LIMIT = 64_000;
export const STORY_ASSET_LIMIT = 24 * 1024 * 1024;
export const STORY_BATCH_LIMIT = 128 * 1024 * 1024;
const MAX_CHARACTERS = STORY_CAST_BATCH;
const MAX_LOCATIONS = 3;
export const STORY_PICK_LIMIT = (MAX_CHARACTERS + MAX_LOCATIONS) * 2;
const ID = /^[a-z][a-z0-9-]{0,35}$/;
const SHA = /^[a-f0-9]{64}$/;
const FILE_KEYS = ["blend", "glb"] as const;
type FileKind = typeof FILE_KEYS[number];
type Row = Record<string, unknown>;
export type StoryBinding = Readonly<
  { type: "character"; id: string; location: string } |
  { type: "location"; id: string; cast: readonly string[] }
>;
export type StoryAsset = Readonly<{ kind: FileKind; name: string; bytes: number; sha256: string; binding: StoryBinding }>;
export type StoryCharacter = Readonly<{ id: string; name: string; role: string; location: string; goal: string; files: readonly StoryAsset[] }>;
export type StoryLocation = Readonly<{ id: string; label: string; description: string; cast: readonly string[]; files: readonly StoryAsset[] }>;
export type StoryPackage = Readonly<{
  title: string; premise: string; briefHash: string; profile: typeof LARGE_STORY_PROFILE | null;
  characters: readonly StoryCharacter[]; locations: readonly StoryLocation[]; assets: readonly StoryAsset[];
}>;
export type StoryAssetState =
  | { kind: "verified" }
  | { kind: "missing" | "ambiguous" | "size" | "format" | "digest" | "binding" | "unreadable" };
export type StoryAssetReview = { asset: StoryAsset; state: StoryAssetState };

function fail(): never { throw new Error("Öykü paketi bildirimi geçersiz veya desteklenen sınırların dışında."); }
function row(v: unknown): Row {
  if (v === null || typeof v !== "object" || Array.isArray(v)) fail();
  return v as Row;
}
function list(v: unknown, min: number, max: number): unknown[] {
  if (!Array.isArray(v) || v.length < min || v.length > max) fail();
  return v;
}
function text(v: unknown, limit: number): string {
  if (typeof v !== "string" || !v.trim() || v.length > limit || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(v)) fail();
  return v.trim();
}
function token(v: unknown, test: RegExp): string {
  if (typeof v !== "string" || !test.test(v)) fail();
  return v;
}
function keys(r: Row, allowed: readonly string[]) {
  if (Object.keys(r).some(key => !allowed.includes(key))) fail();
}
function getFiles(input: unknown, stem: string, binding: StoryBinding): StoryAsset[] {
  const values = row(input);
  keys(values, FILE_KEYS);
  return FILE_KEYS.map(kind => {
    const file = row(values[kind]);
    keys(file, ["file", "bytes", "sha256"]);
    const name = `${stem}.${kind}`;
    if (file.file !== name || typeof file.bytes !== "number" || !Number.isSafeInteger(file.bytes) ||
        file.bytes < 12 || file.bytes > STORY_ASSET_LIMIT) fail();
    return { kind, name, bytes: file.bytes, sha256: token(file.sha256, SHA), binding };
  });
}
function distinct(values: readonly string[]) {
  if (new Set(values).size !== values.length) fail();
}

export function readStoryPackage(bytes: ArrayBuffer): StoryPackage {
  if (!bytes.byteLength || bytes.byteLength > STORY_MANIFEST_LIMIT) fail();
  let decoded: unknown;
  try { decoded = decodeBoundedLocalStoryObject(bytes, STORY_MANIFEST_LIMIT); } catch { fail(); }
  const doc = row(decoded);
  keys(doc, ["title", "premise", "brief_sha256", "mode", "organic_generation", "external_upload", "characters", "locations", "articulated_hands", "local_quest_route", "local_staging_montage", "local_cast_profile"]);
  if (doc.mode !== "parametric-game-blockout" || doc.organic_generation !== false || doc.external_upload !== false) fail();
  const roster = list(doc.characters, 1, MAX_CHARACTERS);
  if (roster.length > 10 ? doc.local_cast_profile !== LARGE_STORY_PROFILE : Object.hasOwn(doc, "local_cast_profile")) fail();
  const characters = roster.map(input => {
    const value = row(input);
    keys(value, ["id", "name", "role", "location", "prop", "height", "shoulders", "arms", "palette", "goal", "files", "wardrobe", "footwear",
      "local_motion_plan", "local_costume_plan", "local_portrait_plan", "local_dialogue_plan", "local_iris_detail",
      "local_eye_gaze", "local_brow_expression", "local_lid_expression"]);
    const id = token(value.id, ID);
    const location = token(value.location, ID);
    return {
      id, name: text(value.name, 90), role: text(value.role, 180), location,
      goal: text(value.goal, 400), files: getFiles(value.files, `karakter-${id}`, { type: "character", id, location }),
    };
  });
  const locations = list(doc.locations, 1, MAX_LOCATIONS).map(input => {
    const value = row(input);
    keys(value, ["id", "label", "kind", "hook", "cast_ids", "files", "local_wall_rack_plan", "local_bench_plan",
      "local_practical_light_plan", "local_staging_plan", "local_garden_plan", "local_scene_review"]);
    const id = token(value.id, ID);
    const cast = list(value.cast_ids, 1, MAX_CHARACTERS).map(v => token(v, ID));
    distinct(cast);
    return { id, label: text(value.label, 150), description: text(value.hook, 400), cast, files: getFiles(value.files, `mekan-${id}`, { type: "location", id, cast }) };
  });
  distinct(characters.map(c => c.id));
  distinct(locations.map(l => l.id));
  for (const person of characters) {
    if (!locations.some(l => l.id === person.location)) fail();
  }
  for (const location of locations) {
    const expected = new Set(characters.filter(c => c.location === location.id).map(c => c.id));
    if (location.cast.length !== expected.size || location.cast.some(id => !expected.has(id))) fail();
  }
  const assets = [...characters, ...locations].flatMap(a => a.files);
  distinct(assets.map(a => a.name));
  if (assets.reduce((sum, a) => sum + a.bytes, 0) > STORY_BATCH_LIMIT) fail();
  return { title: text(doc.title, 150), premise: text(doc.premise, 1000),
    briefHash: token(doc.brief_sha256, SHA), profile: roster.length > 10 ? LARGE_STORY_PROFILE : null,
    characters, locations, assets };
}

export const LARGE_STORY_SOURCE = "oyku-kaynagi-onayli.json";

/** Match the selected sidecar to the declared story and its production order. */
export async function inspectLargeStorySource(
  manifest: StoryPackage, file: Pick<File, "name" | "size" | "arrayBuffer">, signal: AbortSignal,
) {
  if (manifest.profile !== LARGE_STORY_PROFILE || file.name !== LARGE_STORY_SOURCE || file.size < 1 || file.size > STORY_LIMIT) {
    throw Error(`Paketteki en fazla 32 KiB boyutlu ${LARGE_STORY_SOURCE} dosyasını seç.`);
  }
  signal.throwIfAborted();
  const raw = await file.arrayBuffer();
  signal.throwIfAborted();
  if (raw.byteLength !== file.size || await digest(raw) !== manifest.briefHash) {
    throw Error("Öykü kaynağının dosya izi paket bildirimiyle eşleşmiyor.");
  }
  signal.throwIfAborted();
  const source = decodeBoundedLocalStoryObject(raw, STORY_LIMIT);
  const sameText = (a: unknown, b: string) => typeof a === "string" && a.trim() === b;
  const agrees = sameText(source.title, manifest.title) && sameText(source.premise, manifest.premise)
    && Array.isArray(source.characters) && source.characters.length === manifest.characters.length
    && source.characters.every((value, i) => {
      const expected = manifest.characters[i], actual = row(value);
      return actual.id === expected.id && sameText(actual.name, expected.name) && sameText(actual.role, expected.role)
        && actual.location === expected.location && sameText(actual.goal, expected.goal);
    })
    && Array.isArray(source.locations) && source.locations.length === manifest.locations.length
    && source.locations.every((value, i) => {
      const actual = row(value), expected = manifest.locations[i];
      return actual.id === expected.id && sameText(actual.label, expected.label) && sameText(actual.hook, expected.description);
    });
  if (!agrees) throw Error("Kaynağın kadro sırası, karakterleri veya mekânları bildirimle eşleşmiyor.");
  return manifest.briefHash;
}

async function digest(bytes: ArrayBuffer): Promise<string> {
  const data = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(data), value => value.toString(16).padStart(2, "0")).join("");
}
function saneHeader(asset: StoryAsset, bytes: ArrayBuffer) {
  if (bytes.byteLength < 12) return false;
  const h = new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength));
  if (asset.kind === "blend") return [66,76,69,78,68,69,82].every((v, i) => h[i] === v);
  const buffer = new DataView(bytes);
  return buffer.getUint32(0, true) === 0x46546c67 && buffer.getUint32(4, true) === 2 &&
    buffer.getUint32(8, true) === bytes.byteLength;
}

/** Reads bounded GLB metadata only. It never follows URIs or runs a renderer. */
export function matchesGlbStoryBinding(asset: StoryAsset, bytes: ArrayBuffer): boolean {
  if (asset.kind !== "glb" || !saneHeader(asset, bytes) || bytes.byteLength < 32) return false;
  try {
    const data = new DataView(bytes);
    const length = data.getUint32(12, true);
    const binStart = 20 + length;
    if (!length || length > 500 * 1024 || length % 4 || data.getUint32(16, true) !== 0x4e4f534a ||
        binStart + 8 > bytes.byteLength || data.getUint32(binStart + 4, true) !== 0x004e4942 ||
        data.getUint32(binStart, true) + binStart + 8 !== bytes.byteLength) return false;
    const gltf = row(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes, 20, length))));
    if (row(gltf.asset).version !== "2.0") return false;
    const oneBuffer = row(list(gltf.buffers, 1, 1)[0]);
    if ("uri" in oneBuffer || "extensionsRequired" in gltf) return false;
    const nodes = list(gltf.nodes, 1, 2048).map(row);
    const extras = nodes.flatMap(node => node.extras ? [row(node.extras)] : []);
    const binding = asset.binding;
    if (binding.type === "character") {
      const identified = extras.filter(v => v.aura_role === "character-rig");
      if (identified.length !== 1 || identified[0].aura_story_id !== binding.id ||
          identified[0].aura_location_id !== binding.location) return false;
      const skins = list(gltf.skins, 1, 16).map(row);
      const animations = list(gltf.animations, 1, 32).map(row);
      return skins.every(skin => list(skin.joints, 1, 128).every(i =>
        typeof i === "number" && Number.isInteger(i) && i >= 0 && i < nodes.length)) &&
        animations.every(clip => Array.isArray(clip.channels) && clip.channels.length > 0);
    }
    const ids = extras.filter(v => "aura_location_id" in v);
    const spawned = extras.filter(v => "aura_character_id" in v).map(v => token(v.aura_character_id, ID));
    distinct(spawned);
    return ids.length === 1 && ids[0].aura_location_id === binding.id &&
      spawned.length === binding.cast.length && spawned.every(id => binding.cast.includes(id));
  } catch { return false; }
}

export async function inspectStoryAssets(
  manifest: StoryPackage,
  picked: readonly File[],
  signal: AbortSignal,
  onAsset?: (result: StoryAssetReview, finished: number) => void,
): Promise<StoryAssetReview[]> {
  if (picked.length > STORY_PICK_LIMIT) throw new Error(`Bir incelemede en fazla ${STORY_PICK_LIMIT} dosya seç.`);
  const byName = new Map<string, File[]>();
  const expected = new Set(manifest.assets.map(a => a.name));
  for (const file of picked) {
    if (expected.has(file.name)) byName.set(file.name, [...(byName.get(file.name) ?? []), file]);
  }
  const results: StoryAssetReview[] = [];
  for (const asset of manifest.assets) {
    signal.throwIfAborted();
    const files = byName.get(asset.name) ?? [];
    let state: StoryAssetState;
    if (files.length === 0) state = { kind: "missing" };
    else if (files.length !== 1) state = { kind: "ambiguous" };
    else if (files[0].size !== asset.bytes) state = { kind: "size" };
    else {
      try {
        const bytes = await files[0].arrayBuffer();
        signal.throwIfAborted();
        if (bytes.byteLength !== asset.bytes) state = { kind: "size" };
        else if (!saneHeader(asset, bytes)) state = { kind: "format" };
        else if (await digest(bytes) !== asset.sha256) state = { kind: "digest" };
        else if (asset.kind === "glb" && !matchesGlbStoryBinding(asset, bytes)) state = { kind: "binding" };
        else state = { kind: "verified" };
      } catch {
        signal.throwIfAborted();
        state = { kind: "unreadable" };
      }
    }
    signal.throwIfAborted();
    const result = { asset, state };
    results.push(result);
    onAsset?.(result, results.length);
  }
  return results;
}
