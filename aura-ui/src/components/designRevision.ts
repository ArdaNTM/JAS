export type DesignHistory<T> = { current: T; past: T[]; future: T[] };
export const MAX_PAST_REVISIONS = 12;
export const DESIGN_COLORS = { mavi: 0x327cc3, kırmızı: 0xab454d, yeşil: 0x43866b, sarı: 0xe9ae37, beyaz: 0xe5e8e9 } as const;
export type DesignColor = keyof typeof DESIGN_COLORS;
export const isDesignColor = (value: string): value is DesignColor => Object.hasOwn(DESIGN_COLORS, value);

export function normalizeDesignBrief(raw: string) {
  return raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/[.!?]+$/, "").replace(/\s+/g, " ").replace(/^(?:hey )?aura[ ,]+/, "");
}

export function startDesign<T>(current: T): DesignHistory<T> {
  return { current, past: [], future: [] };
}

export function moveRevision<T>(history: DesignHistory<T>, direction: "undo" | "redo"): DesignHistory<T> {
  const { current, past, future } = history;
  if (direction === "undo") return past.length
    ? { current: past[past.length - 1], past: past.slice(0, -1), future: [current, ...future] } : history;
  return future.length ? { current: future[0], past: [...past, current], future: future.slice(1) } : history;
}

export function recordRevision<T>(history: DesignHistory<T>, next: T): DesignHistory<T> {
  return { current: next, past: [...history.past.slice(1 - MAX_PAST_REVISIONS), history.current], future: [] };
}

export function boundedDesignScale(current: number, delta: number): number | null {
  if (!Number.isInteger(delta) || Math.abs(delta) > 50) return null;
  const scale = Math.round(current * (100 + delta) / 100);
  return scale >= 50 && scale <= 200 ? scale : null;
}
