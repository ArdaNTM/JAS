import { boundedDesignScale, DESIGN_COLORS as colors, isDesignColor as colorName, moveRevision, normalizeDesignBrief as normalize, recordRevision, startDesign, type DesignColor as Color, type DesignHistory } from "./designRevision.ts";
// Integral hundredths keep decimal Turkish requests exact in history.
export const SHADE_WIDTH = { min: 80, standard: 116, max: 180 } as const;
// Exact authored local offsets, not temporary viewport animation positions.
export const LAMP_PARTS = [
  { id: "lamba-abajur", label: "Abajur", separated: [0, .54, 0] },
  { id: "lamba-govde", label: "Gövde", separated: [.72, 0, 0] },
  { id: "lamba-taban", label: "Taban", separated: [0, -.32, 0] },
] as const;
export type LampArrangement = "assembled" | "separated";
type Lamp = { color: Color; scale: number; shadeWidth: number; arrangement?: LampArrangement };
type Command = { kind: "new"; color: Color } | { kind: "color"; color: Color }
  | { kind: "scale"; delta: number } | { kind: "shade"; width: number } | { kind: "arrangement"; value: LampArrangement } | { kind: "undo" | "redo" };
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
  if (/^lambanın parçalarını ayır$/.test(text)) return { kind: "arrangement", value: "separated" };
  if (/^lambanın parçalarını birleştir$/.test(text)) return { kind: "arrangement", value: "assembled" };
  if (/^(?:son değişikliği )?geri al$/.test(text)) return { kind: "undo" };
  if (/^(?:son değişikliği )?yinele$/.test(text)) return { kind: "redo" };
  return null;
}

export function changeLamp(history: LampHistory | null, command: Command): LampHistory | null {
  if (command.kind === "new") return startDesign({ color: command.color, scale: 100, shadeWidth: SHADE_WIDTH.standard });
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
  } else if (command.kind === "arrangement" && (command.value === "separated" || command.value === "assembled")) {
    if ((current.arrangement ?? "assembled") === command.value) return history;
    const { arrangement: _previous, ...rest } = current;
    next = command.value === "separated" ? { ...rest, arrangement: "separated" } : rest;
  } else return history;
  if (next.arrangement === current.arrangement && next.color === current.color && next.scale === current.scale && next.shadeWidth === current.shadeWidth) return history;
  return recordRevision(history, next);
}

const validShadeWidth = (width: number) => Number.isInteger(width) && width >= SHADE_WIDTH.min && width <= SHADE_WIDTH.max;
export const formatShadeWidth = (width: number) => (width / 100).toFixed(2).replace(".", ",");

export const lampDesignTitle = ({ color, scale, shadeWidth, arrangement }: Lamp) =>
  `Masa lambası · ${color} · ölçek %${scale}` + (shadeWidth === SHADE_WIDTH.standard ? "" : ` · abajur ${formatShadeWidth(shadeWidth)} model birimi`)
    + (arrangement === "separated" ? " · parçalar ayrı" : "");

export function lampRenderStyle(target: string) {
  const match = /^Masa lambası · (mavi|kırmızı|yeşil|sarı|beyaz) · ölçek %(\d{2,3})(?: · abajur ([0-9]),([0-9]{2}) model birimi)?( · parçalar ayrı)?$/.exec(target);
  const scale = Number(match?.[2]);
  const shadeWidth = match?.[3] === undefined ? SHADE_WIDTH.standard : Number(match[3]) * 100 + Number(match[4]);
  return match && colorName(match[1]) && scale >= 50 && scale <= 200 && validShadeWidth(shadeWidth)
    ? { color: colors[match[1]], scale: scale / 100, shadeWidth: shadeWidth / 100, separated: Boolean(match[5]) }
    : { color: colors.beyaz, scale: 1, shadeWidth: SHADE_WIDTH.standard / 100, separated: false };
}
