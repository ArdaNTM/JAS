export type CalmOptIn = "system" | "enabled" | "paused" | "always";
export type CalmAction = "enable" | "pause" | "reset" | "always";

export function createAstralCalmSession() {
  let setting: CalmOptIn = "system";
  const listeners = new Set<() => void>();
  return {
    snapshot: () => setting,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update(action: CalmAction) {
      const next = action === "always" ? "always" : action === "enable" ? "enabled"
        : action === "pause" && setting === "enabled" ? "paused"
        : action === "reset" ? "system" : setting;
      if (next === setting) return;
      setting = next;
      for (const listener of listeners) listener();
    },
  };
}

export function wantsStaticAstralCore(setting: CalmOptIn, osPrefersReducedMotion: boolean): boolean {
  return setting === "always" || (setting === "enabled" && osPrefersReducedMotion);
}

// Module lifetime is the current browser document; no storage or network.
export const astralCalmSession = createAstralCalmSession();
