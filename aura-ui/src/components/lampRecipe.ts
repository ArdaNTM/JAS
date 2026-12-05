import { isDesignColor, recordRevision, startDesign } from "./designRevision.ts";
import { BASE_WIDTH, SHADE_WIDTH, STEM_HEIGHT, lampDesignTitle, type Lamp, type LampHistory } from "./lampDesign.ts";

const FORMAT = "aura.decorative-lamp.v1";
export const MAX_LAMP_RECIPE_LENGTH = 1024;
const KEYS = ["format", "color", "scale", "shadeWidth", "stemHeight", "baseWidth"];

function integerWithin(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function parseLampRecipe(text: string): Lamp | null {
  if (!text || text.length > MAX_LAMP_RECIPE_LENGTH) return null;
  let input: unknown;
  try { input = JSON.parse(text); } catch { return null; }
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const fields = Object.keys(input);
  if (fields.length !== KEYS.length || !KEYS.every(k => Object.hasOwn(input, k))) return null;
  const {format, color, scale, shadeWidth, stemHeight, baseWidth} = input as Record<string, unknown>;
  if (format !== FORMAT || typeof color !== "string" || !isDesignColor(color)
      || !integerWithin(scale, 50, 200) || !integerWithin(shadeWidth, SHADE_WIDTH.min, SHADE_WIDTH.max)
      || !integerWithin(stemHeight, STEM_HEIGHT.min, STEM_HEIGHT.max) || !integerWithin(baseWidth, BASE_WIDTH.min, BASE_WIDTH.max)) return null;
  return { color, scale, shadeWidth, stemHeight, baseWidth };
}

export function lampRecipeText({ color, scale, shadeWidth, stemHeight, baseWidth }: Lamp) {
  return JSON.stringify({ format: FORMAT, color, scale, shadeWidth, stemHeight, baseWidth }, null, 2);
}

export function applyLampRecipe(history: LampHistory | null, lamp: Lamp): LampHistory {
  const snapshot = { ...lamp };
  if (!history) return startDesign(snapshot);
  return lampDesignTitle(history.current) === lampDesignTitle(snapshot) ? history : recordRevision(history, snapshot);
}
