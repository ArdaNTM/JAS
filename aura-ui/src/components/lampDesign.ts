import { boundedDesignScale, DESIGN_COLORS as colors, isDesignColor as colorName, moveRevision, normalizeDesignBrief as normalize, recordRevision, startDesign, type DesignColor as Color, type DesignHistory } from "./designRevision.ts";
// Integral hundredths keep decimal Turkish requests exact in history.
export const SHADE_WIDTH = { min: 80, standard: 116, max: 180 } as const;
export const STEM_HEIGHT = { min: 90, standard: 124, max: 160 } as const;
type Lamp = { color: Color; scale: number; shadeWidth: number; stemHeight: number };
type Command = { kind: "new"; color: Color } | { kind: "color"; color: Color }
  | { kind: "scale"; delta: number } | { kind: "shade"; width: number } | { kind: "stem"; height: number } | { kind: "undo" | "redo" };
export type LampHistory = DesignHistory<Lamp>;

export function parseLampDesign(raw: string): Command | null {
  if (raw.length > 120 || /[\r\n]/.test(raw)) return null;
  const text = normalize(raw);
  const design = /^(?:bir )?(?:(mavi|kırmızı|yeşil|sarı|beyaz) )?masa lambası (?:tasarla|oluştur)$/.exec(text);
  if (design) return { kind: "new", color: (design[1] as Color) || "beyaz" };
  const color = /^(?:(?:modelin )?rengini )?(mavi|kırmızı|yeşil|sarı|beyaz) yap$/.exec(text);
  if (color && colorName(color[1])) return { kind: "color", color: color[1] };
  const scale = /^(?:modeli |lambayı )?(?:yüzde |%\s*)(\d{1,2}) (büyüt|küçült)$/.exec(text);
  if (scale) return { kind: "scale", delta: Number(scale[1]) * (scale[2] === "büyüt" ? 1 : -1) };
  const shade = /^(?:abajur|başlık) genişliğini ([0-9])(?:[.,]([0-9]{1,2}))? model birimi yap$/.exec(text);
  if (shade) return { kind: "shade", width: Number(shade[1]) * 100 + Number((shade[2] ?? "").padEnd(2, "0")) };
  const stem = /^(?:lambanın )?gövde yüksekliğini ([0-9])(?:[.,]([0-9]{1,2}))? model birimi yap$/.exec(text);
  if (stem) return { kind: "stem", height: Number(stem[1]) * 100 + Number((stem[2] ?? "").padEnd(2, "0")) };
  if (/^(?:son değişikliği )?geri al$/.test(text)) return { kind: "undo" };
  if (/^(?:son değişikliği )?yinele$/.test(text)) return { kind: "redo" };
  return null;
}

export function changeLamp(history: LampHistory | null, command: Command): LampHistory | null {
  if (command.kind === "new") return startDesign({ color: command.color, scale: 100, shadeWidth: SHADE_WIDTH.standard, stemHeight: STEM_HEIGHT.standard });
  if (!history) return null;
  if (command.kind === "undo" || command.kind === "redo") return moveRevision(history, command.kind);
  const { current } = history;
  let next: Lamp;
  if (command.kind === "color") next = { ...current, color: command.color };
  else if (command.kind === "scale") {
    const scale = boundedDesignScale(current.scale, command.delta);
    if (scale === null) return history;
    next = { ...current, scale };
  } else if (command.kind === "shade" && validShadeWidth(command.width)) {
    next = { ...current, shadeWidth: command.width };
  } else if (command.kind === "stem" && validStemHeight(command.height)) {
    next = { ...current, stemHeight: command.height };
  } else return history;
  if (next.color === current.color && next.scale === current.scale && next.shadeWidth === current.shadeWidth && next.stemHeight === current.stemHeight) return history;
  return recordRevision(history, next);
}

const validShadeWidth = (width: number) => Number.isInteger(width) && width >= SHADE_WIDTH.min && width <= SHADE_WIDTH.max;
const validStemHeight = (height: number) => Number.isInteger(height) && height >= STEM_HEIGHT.min && height <= STEM_HEIGHT.max;
export const formatShadeWidth = (width: number) => (width / 100).toFixed(2).replace(".", ",");

export const lampDesignTitle = ({ color, scale, shadeWidth, stemHeight }: Lamp) =>
  `Masa lambası · ${color} · ölçek %${scale}` + (shadeWidth === SHADE_WIDTH.standard ? "" : ` · abajur ${formatShadeWidth(shadeWidth)} model birimi`)
  + (stemHeight === STEM_HEIGHT.standard ? "" : ` · gövde ${formatShadeWidth(stemHeight)} model birimi`);

export function lampRenderStyle(target: string) {
  const match = /^Masa lambası · (mavi|kırmızı|yeşil|sarı|beyaz) · ölçek %(\d{2,3})(?: · abajur ([0-9]),([0-9]{2}) model birimi)?(?: · gövde ([0-9]),([0-9]{2}) model birimi)?$/.exec(target);
  const scale = Number(match?.[2]);
  const shadeWidth = match?.[3] === undefined ? SHADE_WIDTH.standard : Number(match[3]) * 100 + Number(match[4]);
  const stemHeight = match?.[5] === undefined ? STEM_HEIGHT.standard : Number(match[5]) * 100 + Number(match[6]);
  return match && colorName(match[1]) && scale >= 50 && scale <= 200 && validShadeWidth(shadeWidth) && validStemHeight(stemHeight)
    ? { color: colors[match[1]], scale: scale / 100, shadeWidth: shadeWidth / 100, stemHeight: stemHeight / 100 }
    : { color: colors.beyaz, scale: 1, shadeWidth: SHADE_WIDTH.standard / 100, stemHeight: STEM_HEIGHT.standard / 100 };
}
