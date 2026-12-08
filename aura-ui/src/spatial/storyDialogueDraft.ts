import { decodeBoundedLocalStoryObject, type CostumeStory } from "./storyCostumeDraft";

export const DIALOGUE_MAX_BYTES = 8192;
export const DIALOGUE_MAX_FRAMES = 241;
export const DIALOGUE_MAX_KEYS = 48;
export const DIALOGUE_FPS = 24;
export const MOUTH_POSES = {
  dinlen: "Dinlenme", a: "A · Açık", e: "E · Geniş", i: "İ · Dar",
  o: "O · Yuvarlak", u: "U · Büzük", m: "M · Dudak kapanışı",
} as const;
export type MouthPose = keyof typeof MOUTH_POSES;
export type DialogueKey = Readonly<{ kare: number; agiz: MouthPose }>;
export type DialoguePlan = Readonly<{ surum: 1; karakter: string; kareler: readonly DialogueKey[] }>;
export type DialogueReceipt = { storyHash: string; planHash: string; bytes: Uint8Array<ArrayBuffer> };

const invalid = (message: string): never => { throw new Error(message); };
const object = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return invalid("Diyalog planı yerel JSON biçimine uymuyor.");
  }
  return value as Record<string, unknown>;
};
const exact = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
export function isMouthPose(value: unknown): value is MouthPose {
  return typeof value === "string" && Object.hasOwn(MOUTH_POSES, value);
}

export function validateDialogue(value: unknown, story: CostumeStory): DialoguePlan {
  const doc = object(value);
  if (!exact(doc, ["surum", "karakter", "kareler"]) || doc.surum !== 1) {
    return invalid("Diyalog planı yalnız sürüm, karakter ve kareleri içerir.");
  }
  const actor = doc.karakter;
  if (typeof actor !== "string" || !story.cast.some(row => row.id === actor)) {
    return invalid("Diyalog için seçilen öyküdeki bir karakteri kullan.");
  }
  const rows = doc.kareler;
  if (!Array.isArray(rows) || rows.length < 4 || rows.length > DIALOGUE_MAX_KEYS) {
    return invalid("Diyalog için 4–48 ağız anahtarı tanımla.");
  }
  let previous = 0;
  const keys = rows.map((value: unknown): DialogueKey => {
    const row = object(value);
    if (!exact(row, ["kare", "agiz"])) return invalid("Ağız anahtarı yalnız kare ve biçim alır.");
    const frame = row.kare, pose = row.agiz;
    if (typeof frame !== "number" || !Number.isInteger(frame) || frame <= previous || frame > DIALOGUE_MAX_FRAMES) {
      return invalid("Kareler 1–241 arasında artan tam sayılar olmalı.");
    }
    if (!isMouthPose(pose)) return invalid("Tanımlı yedi ağız biçiminden birini seç.");
    previous = frame;
    return { kare: frame, agiz: pose };
  });
  const first = keys[0], last = keys.at(-1)!;
  if (first.kare !== 1 || first.agiz !== "dinlen" || last.kare < 13 || last.agiz !== "dinlen"
      || new Set(keys.map(key => key.agiz)).size < 3) {
    return invalid("İlk ve son anahtar dinlenme olmalı; en az iki farklı konuşma biçimi ve 13 kare gerekli.");
  }
  return { surum: 1, karakter: actor, kareler: keys };
}

export function readDialogueDraft(bytes: ArrayBuffer, story: CostumeStory): DialoguePlan {
  return validateDialogue(decodeBoundedLocalStoryObject(bytes, DIALOGUE_MAX_BYTES), story);
}

export function newDialogueKeys(): readonly DialogueKey[] {
  return [{ kare: 1, agiz: "dinlen" }, { kare: 5, agiz: "a" }, { kare: 9, agiz: "m" }, { kare: 13, agiz: "dinlen" }];
}
export function insertDialogueKey(keys: readonly DialogueKey[], frame: number, pose: MouthPose) {
  if (!Number.isInteger(frame) || frame < 2 || frame >= (keys.at(-1)?.kare ?? 0)
      || keys.length >= DIALOGUE_MAX_KEYS || keys.some(key => key.kare === frame)) return null;
  return [...keys, { kare: frame, agiz: pose }].sort((a, b) => a.kare - b.kare);
}
export function nextFreeDialogueFrame(keys: readonly DialogueKey[], frame: number) {
  const last = keys.at(-1)?.kare ?? 0;
  const taken = new Set(keys.map(key => key.kare));
  if (frame > 1 && frame < last && !taken.has(frame)) return frame;
  for (let candidate = 2; candidate < last; candidate++) if (!taken.has(candidate)) return candidate;
  return null;
}

type MouthShape = Readonly<{ width: number; height: number; spread: number }>;
const shapes: Record<MouthPose, MouthShape> = {
  dinlen: { width: 43, height: 6, spread: 3 },
  a: { width: 45, height: 26, spread: 7 },
  e: { width: 55, height: 14, spread: 4 },
  i: { width: 48, height: 9, spread: 3 },
  o: { width: 34, height: 23, spread: 4 },
  u: { width: 25, height: 13, spread: 2 },
  m: { width: 42, height: 1, spread: 2 },
};
/** Illustrative timeline only: no recorded voice, physical mesh or topology inference. */
export function dialoguePreview(keys: readonly DialogueKey[], frame: number): MouthShape {
  const safe = Number.isFinite(frame) ? frame : 1;
  let previous = keys[0] ?? { kare: 1, agiz: "dinlen" } as const;
  for (let index = 1; index < keys.length; index++) {
    const next = keys[index];
    if (safe <= next.kare) {
      const t = Math.max(0, Math.min(1, (safe - previous.kare) / (next.kare - previous.kare)));
      const from = shapes[previous.agiz], to = shapes[next.agiz];
      return {
        width: from.width + (to.width - from.width) * t,
        height: from.height + (to.height - from.height) * t,
        spread: from.spread + (to.spread - from.spread) * t,
      };
    }
    previous = next;
  }
  return shapes[previous.agiz];
}

const hash = async (data: BufferSource) => Array.from(
  new Uint8Array(await crypto.subtle.digest("SHA-256", data)), byte => byte.toString(16).padStart(2, "0"),
).join("");

export async function makeDialogueReceipt(value: DialoguePlan, story: CostumeStory, storyBytes: ArrayBuffer): Promise<DialogueReceipt> {
  const checked = validateDialogue(value, story);
  const bytes = new TextEncoder().encode(JSON.stringify(checked, null, 2) + "\n");
  if (bytes.length > DIALOGUE_MAX_BYTES) return invalid("Diyalog planı 8 KiB sınırını aşıyor.");
  const [storyHash, planHash] = await Promise.all([hash(storyBytes), hash(bytes)]);
  return { bytes, storyHash, planHash };
}
