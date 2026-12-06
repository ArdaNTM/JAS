import { DEFAULT_SOFT_LIGHT, PHOTO_CHANNELS, photoChannelOffset, type PhotoAdjustments } from "./offlinePhoto.ts";

export type PhotoReferenceScope = "color" | "light" | "all";
type Values = PhotoAdjustments & { softLight: typeof DEFAULT_SOFT_LIGHT };
type History = Readonly<{
  current: Values; past: readonly Values[]; future: readonly Values[]; group: string | null;
}>;
const HISTORY_LIMIT = 16;
export const DEFAULT_PHOTO_ADJUSTMENTS: Values = {
  mode: "original", brightness: 0, contrast: 0, softLight: DEFAULT_SOFT_LIGHT,
};

export function beginPhotoHistory(): History {
  return { current: DEFAULT_PHOTO_ADJUSTMENTS, past: [], future: [], group: null };
}
export function photoReferenceChanges(current: Values, reference: Values) {
  const color = current.mode !== reference.mode || current.brightness !== reference.brightness
    || current.contrast !== reference.contrast
    || PHOTO_CHANNELS.some(channel => photoChannelOffset(current.channels?.[channel]) !== photoChannelOffset(reference.channels?.[channel]));
  const light = current.softLight.strength !== reference.softLight.strength
    || current.softLight.horizontal !== reference.softLight.horizontal
    || current.softLight.vertical !== reference.softLight.vertical || current.softLight.spread !== reference.softLight.spread;
  return { color, light, all: color || light };
}

/** Copy one explicitly selected adjustment group without replacing source/history. */
export function applyPhotoReference(state: History, reference: Values, scope: PhotoReferenceScope): History {
  const overlay = scope === "color" ? { mode: reference.mode, brightness: reference.brightness, contrast: reference.contrast, channels: reference.channels }
    : scope === "light" ? { softLight: reference.softLight }
    : scope === "all" ? reference : null;
  if (!overlay) return state;
  const next = { ...state.current, ...overlay };
  if (scope !== "light" && reference.channels === undefined) delete next.channels;
  return addPhotoAdjustment(state, next);
}
export function addPhotoAdjustment(current: History, next: Values, group: string | null = null): History {
  const previous = current.current;
  if (!photoReferenceChanges(previous, next).all) return current;
  return { current: next, group, future: [], past: group !== null && group === current.group
    ? current.past : [...current.past, previous].slice(-HISTORY_LIMIT) };
}
export function closePhotoAdjustmentGroup(state: History): History {
  return state.group === null ? state : { ...state, group: null };
}
export function stepPhotoAdjustment(state: History, direction: "undo" | "redo"): History {
  const { current, past, future } = state;
  if (direction === "undo" && past.length) return {
    current: past[past.length - 1], past: past.slice(0, -1), future: [current, ...future], group: null,
  };
  if (direction === "redo" && future.length) return {
    current: future[0], past: [...past, current].slice(-HISTORY_LIMIT), future: future.slice(1), group: null,
  };
  return closePhotoAdjustmentGroup(state);
}
