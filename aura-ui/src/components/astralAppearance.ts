export type AstralAppearanceId = "astral" | "oled" | "clear";
export const DEFAULT_ASTRAL_APPEARANCE: AstralAppearanceId = "astral";

export const astralAppearances = [
  { id: "astral", label: "Astral", description: "Soğuk metal, turkuaz işaretler ve belirgin bir çerçeve." },
  { id: "oled", label: "Gece", description: "Siyaha yakın zemin, mat koyu çerçeve ve sıcak metal." },
  { id: "clear", label: "Net", description: "Düz yüzey, güçlü kenar çizgisi ve daha kolay ayırt edilen işaretler." },
] as const satisfies readonly { id: AstralAppearanceId; label: string; description: string }[];

export function astralAppearanceName(id: AstralAppearanceId) {
  return astralAppearances.find(item => item.id === id)?.label ?? astralAppearances[0].label;
}

export function createAstralAppearanceSession() {
  let selected: AstralAppearanceId = DEFAULT_ASTRAL_APPEARANCE;
  const subscribers = new Set<() => void>();
  return {
    snapshot: () => selected,
    subscribe(listener: () => void) {
      subscribers.add(listener);
      return () => { subscribers.delete(listener); };
    },
    apply(appearance: AstralAppearanceId) {
      if (appearance === selected || !astralAppearances.some(item => item.id === appearance)) return false;
      selected = appearance;
      for (const listener of subscribers) listener();
      return true;
    },
  };
}

// A view preference, scoped to this document. It never writes to the Core or to browser storage.
export const astralAppearanceSession = createAstralAppearanceSession();
