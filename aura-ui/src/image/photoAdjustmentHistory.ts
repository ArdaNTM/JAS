import { DEFAULT_SOFT_LIGHT, type PhotoAdjustments } from "./offlinePhoto.ts";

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
export function addPhotoAdjustment(current: History, next: Values, group: string | null = null): History {
  const previous = current.current;
  if (next.mode === previous.mode && next.brightness === previous.brightness && next.contrast === previous.contrast
      && next.softLight.strength === previous.softLight.strength && next.softLight.horizontal === previous.softLight.horizontal
      && next.softLight.vertical === previous.softLight.vertical && next.softLight.spread === previous.softLight.spread) return current;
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
