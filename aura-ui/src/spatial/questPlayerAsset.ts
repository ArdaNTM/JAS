import { decodeBoundedLocalStoryObject, STORY_CAST_BATCH } from "./storyCostumeDraft";
import { LARGE_STORY_PROFILE, matchesGlbStoryBinding, STORY_ASSET_LIMIT, STORY_MANIFEST_LIMIT, type StoryAsset } from "./localStoryPackage";
import { findQuestPlayer, inspectQuestRoute, readQuestRoute, readQuestStory, type QuestReceipt } from "./storyQuestRoute";

export const QUEST_PLAYER_MODEL_LIMIT = STORY_ASSET_LIMIT;
export const QUEST_PLAYER_MANIFEST_LIMIT = STORY_MANIFEST_LIMIT;
const SHA = /^[a-f0-9]{64}(?![\s\S])/;
const CLIPS = ["Adım", "Bekleme"] as const;
type Row = Record<string, unknown>;
export type QuestPlayerProof = Readonly<{
  sourceHash: string;
  actor: string;
  home: string;
  asset: StoryAsset;
  matchedRoute?: string;
}>;
export type QuestPlayerInspection = Readonly<{
  name: string;
  modelHash: string;
  joints: number;
  skinnedNodes: number;
  clips: readonly { label: typeof CLIPS[number]; channels: number }[];
}>;

function row(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Oyuncu dosyasının yapısı incelenemedi.");
  return value as Row;
}
function list(value: unknown, limit: number): unknown[] {
  return Array.isArray(value) && value.length > 0 && value.length <= limit ? value : [];
}
function index(value: unknown, limit: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < limit;
}
async function sha256(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) throw Error("Dosya izini güvenli bir AURA oturumunda hesapla.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    part => part.toString(16).padStart(2, "0")).join("");
}

/** Link just the approved player's asset, without opening other package files. */
export async function readQuestPlayerProof(
  manifest: ArrayBuffer, source: ArrayBuffer, actorId: string, signal: AbortSignal, receipt?: QuestReceipt,
): Promise<QuestPlayerProof> {
  const story = readQuestStory(source);
  const actor = findQuestPlayer(story.rooms, actorId);
  if (!actor) throw Error("Oyuncu seçilen öyküde bulunamadı.");
  const root = decodeBoundedLocalStoryObject(manifest, QUEST_PLAYER_MANIFEST_LIMIT);
  if (root.mode !== "parametric-game-blockout" || root.organic_generation !== false || root.external_upload !== false) {
    throw Error("Yerel öykü üreticisinin paket bildirimini seç.");
  }
  signal.throwIfAborted();
  const sourceHash = await sha256(source);
  signal.throwIfAborted();
  if (root.brief_sha256 !== sourceHash) throw Error("Paket bildirimi seçilen öykü dosyasının iziyle eşleşmiyor.");
  if (receipt) {
    const route = root.local_quest_route;
    const rejected = () => Error("Paket bildirimi incelenen rehber konuşması ve rota iziyle eşleşmiyor.");
    if (!route || typeof route !== "object" || Array.isArray(route)) throw rejected();
    const meta = route as Row;
    if (Object.keys(meta).length !== 2 || !Object.hasOwn(meta, "plan") || meta.sha256 !== receipt.routeHash
      || receipt.storyHash !== sourceHash || !SHA.test(receipt.routeHash)) throw rejected();
    // A package can copy a SHA into the manifest without carrying that
    // dialogue or gate coordinates. Compare its validated, normalized plan as well.
    try {
      const expected = readQuestRoute(receipt.bytes.buffer, story);
      const packed = inspectQuestRoute(meta.plan, story);
      if ((expected.surum !== 3 && expected.surum !== 4)
        || expected.oyuncu !== actor.id || JSON.stringify(packed) !== JSON.stringify(expected)) throw rejected();
    } catch { throw rejected(); }
  }
  const actors = list(root.characters, STORY_CAST_BATCH).map(row);
  if (actors.length > 10 ? root.local_cast_profile !== LARGE_STORY_PROFILE : Object.hasOwn(root, "local_cast_profile")) {
    throw Error("Geniş kadro için doğrulanabilir yerel paket biçimi gerekli.");
  }
  const hits = actors.filter(item => item.id === actor.id);
  if (hits.length !== 1 || hits[0].location !== actor.homeId) {
    throw Error("Paket bildiriminde bu oyuncunun tek bir bağlı kaydı bulunmalı.");
  }
  const record = row(row(hits[0].files).glb);
  const expected = `karakter-${actor.id}.glb`;
  if (record.file !== expected || !index(record.bytes, QUEST_PLAYER_MODEL_LIMIT + 1) || record.bytes < 32
    || typeof record.sha256 !== "string" || !SHA.test(record.sha256)) {
    throw Error("Paket bildirimindeki oyuncu GLB kaydı geçersiz.");
  }
  return {
    sourceHash, actor: actor.id, home: actor.homeId, ...(receipt ? { matchedRoute: receipt.routeHash } : {}),
    asset: { name: expected, kind: "glb", bytes: record.bytes, sha256: record.sha256,
      binding: { type: "character", id: actor.id, location: actor.homeId } },
  };
}

/** Metadata and SHA only: no renderer, executable, URI, image decode or network load. */
export async function inspectQuestPlayerModel(
  proof: QuestPlayerProof, file: Pick<File, "name" | "size" | "arrayBuffer">, signal: AbortSignal,
): Promise<QuestPlayerInspection> {
  if (file.name !== proof.asset.name) throw Error(`Oyuncu için ${proof.asset.name} dosyasını seç.`);
  if (file.size !== proof.asset.bytes || file.size > QUEST_PLAYER_MODEL_LIMIT) throw Error("Oyuncu dosyasının boyutu bildirimle eşleşmiyor.");
  signal.throwIfAborted();
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  if (bytes.byteLength !== file.size || !matchesGlbStoryBinding(proof.asset, bytes)) {
    throw Error("GLB içindeki iskeletli oyuncu ve öykü bağlantısı eşleşmiyor.");
  }
  const modelHash = await sha256(bytes);
  signal.throwIfAborted();
  if (modelHash !== proof.asset.sha256) throw Error("Oyuncu dosyasının izi bildirimle eşleşmiyor.");
  // Header, chunk size, bounded metadata and embedded buffer already passed
  // the existing story-binding parser; repeat only the known metadata slice.
  const length = new DataView(bytes).getUint32(12, true);
  const gltf = row(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes, 20, length))));
  const nodes = list(gltf.nodes, 2048).map(row);
  const skins = list(gltf.skins, 16).map(row);
  const clips = list(gltf.animations, 32).map(row);
  const accessors = list(gltf.accessors, 4096).map(row);
  const meshes = list(gltf.meshes, 2048).map(row);
  const skinnedMeshes = meshes.map(mesh => list(mesh.primitives, 64).some(candidate => {
    const attrs = row(row(candidate).attributes);
    return ["POSITION", "JOINTS_0", "WEIGHTS_0"].every(key => index(attrs[key], accessors.length));
  }));
  const skinnedNodes = nodes.filter(node => index(node.skin, skins.length)
    && index(node.mesh, skinnedMeshes.length) && skinnedMeshes[node.mesh]);
  const usedSkinIds = new Set(skinnedNodes.map(node => node.skin as number));
  const joints = new Set(skins.flatMap((skin, i) => usedSkinIds.has(i) ? list(skin.joints, 128)
    .filter(joint => index(joint, nodes.length)) : []));
  if (!joints.size) throw Error("Oyuncu dosyasında bir ağa bağlı iskelet bulunamadı.");
  const actions = CLIPS.map(label => {
    const matches = clips.filter(clip => clip.name === label);
    if (matches.length !== 1) throw Error(`Oyuncunun tek bir “${label}” animasyonu olmalı.`);
    const clip = matches[0];
    const samplers = list(clip.samplers, 4096).map(row);
    const channels = list(clip.channels, 4096).map(row).filter(channel => {
      if (!channel.target) return false;
      const target = row(channel.target);
      const sampler = index(channel.sampler, samplers.length) ? samplers[channel.sampler] : null;
      if (!sampler || typeof target.node !== "number" || !joints.has(target.node) || !index(sampler.input, accessors.length)
        || !index(sampler.output, accessors.length)) return false;
      const before = accessors[sampler.input], after = accessors[sampler.output];
      const width = target.path === "rotation" ? "VEC4"
        : target.path === "translation" || target.path === "scale" ? "VEC3" : null;
      return width !== null && before.type === "SCALAR" && after.type === width
        && typeof before.count === "number" && Number.isSafeInteger(before.count) && before.count > 0
        && after.count === before.count * (sampler.interpolation === "CUBICSPLINE" ? 3 : 1);
    });
    if (!channels.length) throw Error(`“${label}” animasyonu oyuncunun bağlı iskeletini sürmüyor.`);
    return { label, channels: channels.length };
  });
  return { name: file.name, modelHash, joints: joints.size, skinnedNodes: skinnedNodes.length, clips: actions };
}
