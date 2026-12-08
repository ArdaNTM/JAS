import { decodeBoundedLocalStoryObject, readCostumeStory, STORY_LIMIT } from "./storyCostumeDraft";

export const STAGING_LIMIT = 8192;
export const ACTOR_FIELDS = { x_cm: [-210, 210], y_cm: [-210, -105], yon: [-180, 180] } as const;
export const CAMERA_FIELDS = {
  x_cm: [-250, 250], y_cm: [-850, -355], z_cm: [125, 375],
  hedef_x_cm: [-180, 180], hedef_y_cm: [-210, -105], hedef_z_cm: [80, 145], aci: [34, 58],
} as const;
type Axis = keyof typeof ACTOR_FIELDS;
type CameraField = keyof typeof CAMERA_FIELDS;
export type Camera = Readonly<Record<CameraField, number>>;
export type ActorMark = Readonly<Record<Axis, number> & { karakter: string }>;
export type StageDraft = Readonly<{ surum: 1; mekan: string; oyuncular: readonly ActorMark[]; kamera: Camera }>;
type Vec = readonly [number, number, number];
type Point = Readonly<{ x: number; y: number; depth: number }>;
type StageActor = Readonly<{ id: string; name: string; location: string; height: number; shoulders: number }>;
export type StagingStory = Readonly<{
  title: string; rooms: readonly { id: string; label: string }[]; cast: readonly StageActor[];
}>;
export type FramedActor = Readonly<{ actor: StageActor; mark: ActorMark; box: readonly [number, number, number, number]; inFrame: boolean }>;
export type StageReport = Readonly<{ frames: readonly FramedActor[]; errors: readonly string[] }>;
export type StageReceipt = Readonly<{ bytes: Uint8Array<ArrayBuffer>; storyHash: string; planHash: string }>;

function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw Error("Mizansen alanı nesne olmalı.");
  return v as Record<string, unknown>;
}
function matchFields(row: Record<string, unknown>, fields: readonly string[], label: string) {
  if (Object.keys(row).length !== fields.length || fields.some(key => !Object.hasOwn(row, key))) {
    throw Error(label + " alanları eksik veya fazladan alan var.");
  }
}
function numberIn<const Name extends string>(row: Record<string, unknown>, key: Name,
  ranges: Readonly<Record<Name, readonly [number, number]>>,
) {
  const value = row[key];
  const [low, high] = ranges[key];
  if (typeof value !== "number" || !Number.isInteger(value) || value < low || value > high) {
    throw Error(key + " için " + low + " ile " + high + " arasında bir tam sayı gir.");
  }
  return value;
}
export function readStagingStory(bytes: ArrayBuffer): StagingStory {
  const base = readCostumeStory(bytes); // strict text, IDs, count and location membership
  const source = decodeBoundedLocalStoryObject(bytes, STORY_LIMIT);
  const rooms = (source.locations as unknown[]).map(value => {
    const row = object(value);
    return { id: row.id as string, label: row.label as string };
  });
  const dimensions = (source.characters as unknown[]).map(object);
  const cast = base.cast.map((actor, index) => {
    const record = dimensions[index];
    const { height, shoulders, location } = record;
    if (location === null || typeof location !== "string" ||
        typeof height !== "number" || !Number.isFinite(height) || height < .8 || height > 2.4 ||
        typeof shoulders !== "number" || !Number.isFinite(shoulders) || shoulders < .18 || shoulders > .33) {
      throw Error("Öyküde geçerli boy ve omuz ölçüsü gerekli.");
    }
    return { id: actor.id, name: actor.name, height, shoulders, location };
  });
  return { title: base.title, rooms: rooms.filter(room => cast.some(actor => actor.location === room.id)), cast };
}

const difference = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function unit(v: Vec): Vec {
  const size = Math.hypot(...v);
  return [v[0] / size, v[1] / size, v[2] / size];
}
function lens(camera: Camera): (point: Vec) => Point {
  const eye: Vec = [camera.x_cm / 100, camera.y_cm / 100, camera.z_cm / 100];
  const forward = unit(difference([camera.hedef_x_cm / 100, camera.hedef_y_cm / 100, camera.hedef_z_cm / 100], eye));
  const right = unit(cross(forward, [0, 0, 1]));
  const up = cross(right, forward);
  const tangent = Math.tan(camera.aci * Math.PI / 360);
  return point => {
    const ray = difference(point, eye);
    const depth = dot(ray, forward);
    return { x: dot(ray, right) / (depth * tangent * 4 / 3), y: dot(ray, up) / (depth * tangent), depth };
  };
}

export function inspectStage(story: StagingStory, stage: StageDraft): StageReport {
  const actors = new Map(story.cast.map(actor => [actor.id, actor] as const));
  const project = lens(stage.kamera);
  const errors: string[] = [];
  const frames: FramedActor[] = [];
  for (const [index, mark] of stage.oyuncular.entries()) {
    const actor = actors.get(mark.karakter);
    if (!actor) continue; // structurally validated imports cannot reach this
    const radius = Math.max(.32, actor.shoulders + .09);
    const corners: Point[] = [];
    for (const dx of [-radius, radius]) for (const dy of [-radius, radius]) for (const z of [.10, .10 + actor.height]) {
      corners.push(project([mark.x_cm / 100 + dx, mark.y_cm / 100 + dy, z]));
    }
    const inFrame = corners.every(point => point.depth > .35 && Math.abs(point.x) <= .84 && Math.abs(point.y) <= .80);
    if (!inFrame) errors.push(actor.name + " kadraja sığmıyor. Kamerayı geri al veya açıyı büyüt.");
    for (const other of stage.oyuncular.slice(0, index)) {
      if ((mark.x_cm - other.x_cm) ** 2 + (mark.y_cm - other.y_cm) ** 2 < 75 ** 2) {
        errors.push(actor.name + " ile " + (actors.get(other.karakter)?.name ?? "diğer oyuncu") + " arasında en az 75 cm bırak.");
      }
    }
    const xs = corners.map(point => point.x), ys = corners.map(point => point.y);
    frames.push({ actor, mark, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], inFrame });
  }
  return { frames, errors };
}

export function validateStageShape(value: unknown, story: StagingStory): StageDraft {
  const row = object(value);
  matchFields(row, ["surum", "mekan", "oyuncular", "kamera"], "Mizansen");
  const { mekan } = row;
  if (row.surum !== 1 || typeof mekan !== "string" || !story.rooms.some(room => room.id === mekan)) {
    throw Error("Öyküde yer alan bir mekân ve sürüm 1 gerekli.");
  }
  const expected = new Set(story.cast.filter(actor => actor.location === mekan).map(actor => actor.id));
  if (!Array.isArray(row.oyuncular) || row.oyuncular.length !== expected.size || !expected.size) {
    throw Error("Bu mekândaki tüm oyuncuları birer kez yerleştir.");
  }
  const cast = row.oyuncular.map((value: unknown) => {
    const at = object(value);
    matchFields(at, ["karakter", ...Object.keys(ACTOR_FIELDS)], "Oyuncu");
    if (typeof at.karakter !== "string" || !expected.delete(at.karakter)) {
      throw Error("Bu mekâna ait her oyuncu yalnızca bir kez yer alabilir.");
    }
    const { karakter } = at;
    return { karakter, x_cm: numberIn(at, "x_cm", ACTOR_FIELDS), y_cm: numberIn(at, "y_cm", ACTOR_FIELDS),
      yon: numberIn(at, "yon", ACTOR_FIELDS) };
  });
  const cam = object(row.kamera);
  matchFields(cam, Object.keys(CAMERA_FIELDS), "Kamera");
  const settings = Object.fromEntries((Object.keys(CAMERA_FIELDS) as CameraField[])
    .map(key => [key, numberIn(cam, key, CAMERA_FIELDS)])) as Camera;
  return { surum: 1, mekan, oyuncular: cast, kamera: settings };
}

export function seedStage(story: StagingStory, room: string): StageDraft {
  const cast = story.cast.filter(actor => actor.location === room);
  const columns = Math.min(5, cast.length);
  return {
    surum: 1, mekan: room,
    oyuncular: cast.map((actor, i) => ({
      karakter: actor.id, x_cm: Math.round(((i % columns) - (columns - 1) / 2) * 90),
      y_cm: i < columns ? -120 : -205, yon: 0,
    })),
    kamera: { x_cm: 0, y_cm: -700, z_cm: 215, hedef_x_cm: 0, hedef_y_cm: -160, hedef_z_cm: 100, aci: 52 },
  };
}

export function readStageDraft(bytes: ArrayBuffer, story: StagingStory): StageDraft {
  return validateStageShape(decodeBoundedLocalStoryObject(bytes, STAGING_LIMIT), story);
}

export async function makeStageReceipt(plan: StageDraft, source: ArrayBuffer): Promise<StageReceipt> {
  const story = readStagingStory(source);
  const stage = validateStageShape(plan, story);
  const report = inspectStage(story, stage);
  if (report.errors.length) throw Error(report.errors[0]);
  const bytes = new TextEncoder().encode(JSON.stringify(stage, null, 2) + "\n");
  if (bytes.length > STAGING_LIMIT || !globalThis.crypto?.subtle) {
    throw Error("Mizansen izini güvenli bir AURA oturumunda hesapla.");
  }
  const sha = async (value: BufferSource) => Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", value)),
    part => part.toString(16).padStart(2, "0"),
  ).join("");
  const [storyHash, planHash] = await Promise.all([sha(source), sha(bytes)]);
  return { bytes, storyHash, planHash };
}
