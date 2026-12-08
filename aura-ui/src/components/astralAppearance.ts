import { crestShapes, DEFAULT_CREST_SHAPE, type CrestShape } from "./astralCrestDesign.ts";
import { astralMotionOptions, DEFAULT_ASTRAL_MOTION, type AstralMotionId } from "./astralMotion.ts";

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
  let motion: AstralMotionId = DEFAULT_ASTRAL_MOTION;
  let shape: CrestShape = DEFAULT_CREST_SHAPE;
  const subscribers = new Set<() => void>();
  const applyPreferences = (appearance: AstralAppearanceId, movement: AstralMotionId, silhouette = shape) => {
    if ((appearance === selected && movement === motion && silhouette === shape) || !astralAppearances.some(item => item.id === appearance)
      || !astralMotionOptions.some(item => item.id === movement) || !crestShapes.some(item => item.id === silhouette)) return false;
    selected = appearance;
    motion = movement;
    shape = silhouette;
    for (const listener of subscribers) listener();
    return true;
  };
  return {
    snapshot: () => selected,
    motionSnapshot: () => motion,
    shapeSnapshot: () => shape,
    subscribe(listener: () => void) {
      subscribers.add(listener);
      return () => { subscribers.delete(listener); };
    },
    apply(appearance: AstralAppearanceId) { return applyPreferences(appearance, motion); },
    applyPreferences,
  };
}

// A view preference, scoped to this document. It never writes to the Core or to browser storage.
export const astralAppearanceSession = createAstralAppearanceSession();
