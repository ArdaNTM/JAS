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
export type StageShot = Readonly<{ kare: number; kamera: Camera }>;
type StageLayout = Readonly<{ mekan: string; oyuncular: readonly ActorMark[]; kamera: Camera }>;
export type StageDraft = StageLayout & (Readonly<{ surum: 1 }> | Readonly<{ surum: 2; kesmeler: readonly StageShot[] }>);
export const STAGE_FPS = 24;
export const STAGE_LAST_CUT = 241;
export const STAGE_MIN_GAP = 24;
export const STAGE_MAX_SHOTS = 4;
export const STAGE_FINAL_SHOT_FRAMES = 48;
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

export function inspectStage(story: StagingStory, stage: StageLayout): StageReport {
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
  const { mekan, surum } = row;
  matchFields(row, ["surum", "mekan", "oyuncular", "kamera", ...(surum === 2 ? ["kesmeler"] : [])], "Mizansen");
  if ((surum !== 1 && surum !== 2) || typeof mekan !== "string" || !story.rooms.some(room => room.id === mekan)) {
    throw Error("Öyküde yer alan bir mekân ve desteklenen mizansen sürümü gerekli.");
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
  const settings = validateCamera(row.kamera);
  const base = { mekan, oyuncular: cast, kamera: settings };
  if (surum === 1) return { surum, ...base };
  if (!Array.isArray(row.kesmeler) || row.kesmeler.length < 2 || row.kesmeler.length > STAGE_MAX_SHOTS) {
    throw Error("Kamera kurgusu iki ile dört çekim içermeli.");
  }
  let previous = 1 - STAGE_MIN_GAP;
  const kesmeler = (row.kesmeler as unknown[]).map((value, index): StageShot => {
    const cut = object(value);
    matchFields(cut, ["kare", "kamera"], "Kamera kesmesi");
    const { kare } = cut;
    if (typeof kare !== "number" || !Number.isInteger(kare) || kare > STAGE_LAST_CUT ||
        (index === 0 ? kare !== 1 : kare - previous < STAGE_MIN_GAP)) {
      throw Error("İlk çekim kare 1’de başlar; kesmeler en az bir saniye arayla ve en geç kare 241’de olmalı.");
    }
    const kamera = validateCamera(cut.kamera);
    if (index === 0 && !sameCamera(settings, kamera)) {
      throw Error("İlk çekimin kamerası açılış kamerasıyla aynı olmalı.");
    }
    previous = kare;
    return { kare, kamera };
  });
  return { surum, ...base, kesmeler };
}

function validateCamera(value: unknown): Camera {
  const cam = object(value);
  matchFields(cam, Object.keys(CAMERA_FIELDS), "Kamera");
  return Object.fromEntries((Object.keys(CAMERA_FIELDS) as CameraField[])
    .map(key => [key, numberIn(cam, key, CAMERA_FIELDS)])) as Camera;
}

function sameCamera(a: Camera, b: Camera) {
  return (Object.keys(CAMERA_FIELDS) as CameraField[]).every(key => a[key] === b[key]);
}

export function stageShots(stage: StageDraft): readonly StageShot[] {
  return stage.surum === 2 ? stage.kesmeler : [{ kare: 1, kamera: stage.kamera }];
}

export function stageLastFrame(shots: readonly StageShot[]) {
  return (shots.at(-1)?.kare ?? 1) + STAGE_FINAL_SHOT_FRAMES - 1;
}

export function shotAtFrame(shots: readonly StageShot[], frame: number): number {
  const cut = Math.max(1, Math.min(stageLastFrame(shots), Number.isFinite(frame) ? Math.floor(frame) : 1));
  for (let index = shots.length - 1; index > 0; index--) {
    if (shots[index].kare <= cut) return index;
  }
  return 0;
}

export function editShot(stage: StageDraft, index: number, patch: Partial<Camera>): StageDraft {
  const shot = stageShots(stage)[index];
  if (!shot) return stage;
  const kamera = { ...shot.kamera, ...patch };
  if (sameCamera(shot.kamera, kamera)) return stage;
  if (stage.surum === 1) return { ...stage, kamera };
  return { ...stage, kamera: index === 0 ? kamera : stage.kamera,
    kesmeler: stage.kesmeler.map((cut, i) => i === index ? { ...cut, kamera } : cut) };
}

export function cutBounds(shots: readonly StageShot[], index: number): readonly [number, number] {
  if (index === 0) return [1, 1];
  return [shots[index - 1].kare + STAGE_MIN_GAP,
    shots[index + 1] ? shots[index + 1].kare - STAGE_MIN_GAP : STAGE_LAST_CUT];
}

export function retimeStageShot(stage: StageDraft, index: number, frame: number): StageDraft {
  if (stage.surum !== 2 || index < 1 || !stage.kesmeler[index] || !Number.isInteger(frame)) return stage;
  const [low, high] = cutBounds(stage.kesmeler, index);
  if (frame < low || frame > high || stage.kesmeler[index].kare === frame) return stage;
  return { ...stage, kesmeler: stage.kesmeler.map((cut, i) => i === index ? { ...cut, kare: frame } : cut) };
}

export function appendStageShot(stage: StageDraft, camera: Camera): StageDraft {
  const shots = stageShots(stage);
  const low = shots[shots.length - 1].kare + STAGE_MIN_GAP;
  if (shots.length >= STAGE_MAX_SHOTS || low > STAGE_LAST_CUT) return stage;
  const kare = Math.min(STAGE_LAST_CUT, Math.max(low, shots[shots.length - 1].kare + 48));
  return { ...stage, surum: 2, kesmeler: [...shots, { kare, kamera: camera }] };
}

export function insertStageShot(stage: StageDraft, frame: number, camera: Camera): StageDraft {
  if (stage.surum !== 2 || !Number.isInteger(frame) || frame > STAGE_LAST_CUT || frame < 1 ||
      stage.kesmeler.length >= STAGE_MAX_SHOTS) return stage;
  const before = shotAtFrame(stage.kesmeler, frame);
  const next = stage.kesmeler[before + 1];
  if (frame - stage.kesmeler[before].kare < STAGE_MIN_GAP ||
      (next && next.kare - frame < STAGE_MIN_GAP)) return stage;
  return { ...stage, kesmeler: [
    ...stage.kesmeler.slice(0, before + 1), { kare: frame, kamera: camera }, ...stage.kesmeler.slice(before + 1),
  ] };
}

export function swapStageShotCameras(stage: StageDraft, first: number, second: number): StageDraft {
  if (stage.surum !== 2 || first === second) return stage;
  const a = stage.kesmeler[first];
  const b = stage.kesmeler[second];
  if (!a || !b || sameCamera(a.kamera, b.kamera)) return stage;
  const kesmeler = stage.kesmeler.map((cut, index) => {
    const kamera = index === first ? b.kamera : index === second ? a.kamera : cut.kamera;
    return kamera === cut.kamera ? cut : { ...cut, kamera };
  });
  return { ...stage, kamera: kesmeler[0].kamera, kesmeler };
}

export function removeStageShot(stage: StageDraft, index: number): StageDraft {
  if (stage.surum !== 2 || index < 1 || !stage.kesmeler[index]) return stage;
  if (stage.kesmeler.length > 2) return { ...stage, kesmeler: stage.kesmeler.filter((_, i) => i !== index) };
  return { surum: 1, mekan: stage.mekan, oyuncular: stage.oyuncular, kamera: stage.kamera };
}

export function inspectStageSequence(story: StagingStory, stage: StageDraft): readonly StageReport[] {
  return stageShots(stage).map(shot => inspectStage(story, { ...stage, kamera: shot.kamera }));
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
  for (const [index, report] of inspectStageSequence(story, stage).entries()) {
    if (report.errors.length) throw Error(stage.surum === 2 ? (index + 1) + ". çekim: " + report.errors[0] : report.errors[0]);
  }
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
