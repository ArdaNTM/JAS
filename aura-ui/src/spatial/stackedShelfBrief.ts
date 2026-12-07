import { parseTurkishMeasurement } from "./turkishMeasurement.ts";

export const STACKED_SHELF_LABEL = "Katlı duvar rafı taslağı";
export const STACKED_SHELF_SAMPLE = "Üç katlı duvar rafı oluştur; 30, 45 ve 60 cm genişlikleri ayrı adlandır.";
const counts = new Map([["iki", 2], ["üç", 3], ["dört", 4], ["beş", 5], ["2", 2], ["3", 3], ["4", 4], ["5", 5]]);
const DEPTH = 180, THICKNESS = 18, PITCH = 200;
type ShelfLevel = Readonly<{ id: string; label: string; width: number; height: number }>;
export type StackedShelf = Readonly<{ depth: number; thickness: number; pitch: number; levels: readonly ShelfLevel[] }>;
export type ShelfBrief = { kind: "ready"; draft: StackedShelf } | { kind: "syntax" | "count" | "bounds" };

export function parseStackedShelfBrief(input: string): ShelfBrief {
  if (input.length > 180 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(input)) return { kind: "syntax" };
  const clean = input.normalize("NFC").toLocaleLowerCase("tr-TR").trim().replace(/ +/gu, " ").replace(/[.!?…]+$/u, "");
  const found = /^(iki|üç|dört|beş|[2-5]) katlı duvar rafı oluştur\s*;\s*(.+?) (cm|santimetre|mm|milimetre) genişlikleri ayrı adlandır$/u.exec(clean);
  if (!found) return { kind: "syntax" };
  const last = found[2].split(" ve ");
  const tokens = [...last[0].split(/, +/u), ...(last.length === 2 ? [last[1]] : [])];
  if (last.length !== 2 || tokens.length !== counts.get(found[1])) return { kind: "count" };
  const cm = found[3] === "cm" || found[3] === "santimetre";
  const widths: number[] = [];
  for (const token of tokens) {
    if (!/^(?:[0-9]{1,4}(?:[,.][0-9]{1,2})?|[a-zçğıöşü ]+)$/u.test(token)) return { kind: "syntax" };
    const exact = parseTurkishMeasurement(token) * (cm ? 10 : 1);
    const millimetres = Math.round(exact);
    if (!Number.isFinite(exact) || Math.abs(exact - millimetres) > 1e-8 || millimetres < 100 || millimetres > 1500) return { kind: "bounds" };
    widths.push(millimetres);
  }
  const draft = compileStackedShelfWidths(widths);
  return draft ? { kind: "ready", draft } : { kind: "bounds" };
}

export function compileStackedShelfWidths(widths: readonly unknown[]): StackedShelf | null {
  if (widths.length < 2 || widths.length > 5) return null;
  const levels: ShelfLevel[] = [];
  for (const width of widths) {
    if (typeof width !== "number" || !Number.isSafeInteger(width) || width < 100 || width > 1500) return null;
    const index = levels.length;
    levels.push(Object.freeze({
      id: "raf-kat-" + (index + 1), label: "Kat " + (index + 1), width, height: index * PITCH + THICKNESS / 2,
    }));
  }
  return Object.freeze({ depth: DEPTH, thickness: THICKNESS, pitch: PITCH, levels: Object.freeze(levels) });
}

export function formatStackedShelfBrief(draft: StackedShelf): string {
  const widths = draft.levels.map(part => part.width);
  return `${widths.length} katlı duvar rafı oluştur; ${widths.slice(0, -1).join(", ")} ve ${widths.at(-1)} mm genişlikleri ayrı adlandır.`;
}
