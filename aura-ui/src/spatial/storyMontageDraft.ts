import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import {
  inspectStage, inspectStageSequence, readStageDraft, readStagingStory,
  stageLastFrame, stageShots, shotAtFrame, validateStageShape,
  type StageDraft, type StageReceipt, type StageReport, type StagingStory,
} from "./storyStagingDraft";

export const MONTAGE_LIMIT = 8192;
export const MONTAGE_MAX_ROOMS = 3;
export const MONTAGE_MAX_SHOTS = 8;
export const MONTAGE_MAX_FRAMES = 720;
export type StoryMontage = Readonly<{ surum: 3; sahneler: readonly StageDraft[] }>;
export type MontageChapter = Readonly<{
  room: string; label: string; first: number; last: number; shotCount: number; problems: readonly string[];
}>;
export type MontagePreview = Readonly<{
  chapter: MontageChapter; shotIndex: number; localFrame: number; report: StageReport;
}>;

function row(value: unknown): Record<string, unknown> {
  if (!value || Array.isArray(value) || typeof value !== "object") throw Error("Öykü kurgusu bir JSON nesnesi olmalı.");
  return value as Record<string, unknown>;
}

function labelFor(story: StagingStory, id: string) {
  return story.rooms.find(part => part.id === id)?.label ?? id;
}

function checkOrder(story: StagingStory, rooms: readonly StageDraft[], minimum: number): void {
  if (rooms.length < minimum || rooms.length > MONTAGE_MAX_ROOMS) {
    throw Error("Öykü kurgusunda iki veya üç farklı mekân olmalı.");
  }
  const seen = new Set<string>();
  let clips = 0, frames = 0;
  for (const stage of rooms) {
    if (seen.has(stage.mekan)) throw Error("Bir mekân yalnızca bir kez kullanılabilir: " + labelFor(story, stage.mekan) + ".");
    seen.add(stage.mekan);
    const shots = stageShots(stage);
    clips += shots.length;
    frames += stageLastFrame(shots);
  }
  if (clips > MONTAGE_MAX_SHOTS) throw Error("Kurgu toplamda en çok sekiz çekim içerebilir.");
  if (frames > MONTAGE_MAX_FRAMES) throw Error("Kurgu toplamda 720 kareyi, yani 30 saniyeyi aşamaz.");
}

export function readMontageRoom(bytes: ArrayBuffer, story: StagingStory): StageDraft {
  // Structure and IDs are verified on import; the whole draft is checked
  // again before approval. An out-of-frame import can be removed or replaced.
  return readStageDraft(bytes, story);
}

export function appendMontageRooms(
  rooms: readonly StageDraft[], incoming: readonly StageDraft[], story: StagingStory,
): readonly StageDraft[] {
  if (!incoming.length) return rooms;
  const combined = [...rooms, ...incoming];
  checkOrder(story, combined, 1);
  return combined;
}

export function replaceMontageRoom(
  rooms: readonly StageDraft[], id: string, replacement: StageDraft, story: StagingStory,
): readonly StageDraft[] {
  const index = rooms.findIndex(stage => stage.mekan === id);
  if (index < 0 || replacement.mekan !== id) {
    throw Error("Yeni mizansen, değiştirdiğin mekâna ait olmalı.");
  }
  const combined = [...rooms];
  combined[index] = replacement;
  checkOrder(story, combined, 1);
  return combined;
}

export function moveMontageRoom(rooms: readonly StageDraft[], room: string, delta: -1 | 1): readonly StageDraft[] {
  const index = rooms.findIndex(item => item.mekan === room);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= rooms.length) return rooms;
  const next = [...rooms];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function montageChapters(story: StagingStory, rooms: readonly StageDraft[]): readonly MontageChapter[] {
  let first = 1;
  return rooms.map(stage => {
    const shots = stageShots(stage);
    const last = first + stageLastFrame(shots) - 1;
    const problems = inspectStageSequence(story, stage).flatMap((record, i) =>
      record.errors.map(message => (i + 1) + ". çekim: " + message));
    const chapter = { room: stage.mekan, label: labelFor(story, stage.mekan),
      first, last, shotCount: shots.length, problems };
    first = last + 1;
    return chapter;
  });
}

export function inspectMontageFrame(
  story: StagingStory, rooms: readonly StageDraft[], chapters: readonly MontageChapter[], globalFrame: number,
): MontagePreview | null {
  if (!rooms.length || rooms.length !== chapters.length) return null;
  const bound = chapters[chapters.length - 1].last;
  const frame = Math.max(1, Math.min(bound, Number.isFinite(globalFrame) ? Math.floor(globalFrame) : 1));
  const index = chapters.findIndex(chapter => frame <= chapter.last);
  const chapter = chapters[index];
  const localFrame = frame - chapter.first + 1;
  const stage = rooms[index];
  const shots = stageShots(stage);
  const shotIndex = shotAtFrame(shots, localFrame);
  return { chapter, shotIndex, localFrame, report: inspectStage(story, { ...stage, kamera: shots[shotIndex].kamera }) };
}

export function validateStoryMontage(value: unknown, story: StagingStory): StoryMontage {
  const document = row(value);
  if (Object.keys(document).length !== 2 || !Object.hasOwn(document, "surum") || !Object.hasOwn(document, "sahneler")
      || document.surum !== 3 || !Array.isArray(document.sahneler)
      || document.sahneler.length < 2 || document.sahneler.length > MONTAGE_MAX_ROOMS) {
    throw Error("Öykü kurgusu için sürüm 3 ve iki veya üç sahne gerekli.");
  }
  const sahneler = (document.sahneler as unknown[]).map(entry => validateStageShape(entry, story));
  checkOrder(story, sahneler, 2);
  return { surum: 3, sahneler };
}

export function readStoryMontage(bytes: ArrayBuffer, story: StagingStory): StoryMontage {
  return validateStoryMontage(decodeBoundedLocalStoryObject(bytes, MONTAGE_LIMIT), story);
}

export async function makeStoryMontageReceipt(rooms: readonly StageDraft[], source: ArrayBuffer): Promise<StageReceipt> {
  const story = readStagingStory(source);
  const montage = validateStoryMontage({ surum: 3, sahneler: rooms }, story);
  for (const chapter of montageChapters(story, montage.sahneler)) {
    if (chapter.problems.length) throw Error(chapter.label + ", " + chapter.problems[0]);
  }
  // Serialize only reviewed, canonical values. Input filenames, previews,
  // playback position, error text and browser state are never serialized.
  const bytes = new TextEncoder().encode(JSON.stringify(montage, null, 2) + "\n");
  if (bytes.length > MONTAGE_LIMIT || !globalThis.crypto?.subtle) {
    throw Error("Kurgu izini güvenli bir AURA oturumunda hesapla.");
  }
  const hash = async (data: BufferSource) => Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", data)), byte => byte.toString(16).padStart(2, "0"),
  ).join("");
  const [storyHash, planHash] = await Promise.all([hash(source), hash(bytes)]);
  return { bytes, storyHash, planHash };
}
