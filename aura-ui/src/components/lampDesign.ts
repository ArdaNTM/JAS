const colors = { mavi: 0x327cc3, kırmızı: 0xab454d, yeşil: 0x43866b, sarı: 0xe9ae37, beyaz: 0xe5e8e9 } as const;
type Color = keyof typeof colors;
// Integral hundredths keep decimal Turkish requests exact in history.
export const SHADE_WIDTH = { min: 80, standard: 116, max: 180 } as const;
type Lamp = { color: Color; scale: number; shadeWidth: number };
type Command = { kind: "new"; color: Color } | { kind: "color"; color: Color }
  | { kind: "scale"; delta: number } | { kind: "shade"; width: number } | { kind: "undo" | "redo" };
export type LampHistory = { current: Lamp; past: Lamp[]; future: Lamp[] };

const normalize = (raw: string) => raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
  .replace(/[.!?]+$/, "").replace(/\s+/g, " ").replace(/^(?:hey )?aura[ ,]+/, "");
const colorName = (value: string): value is Color => Object.hasOwn(colors, value);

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
  if (/^(?:son değişikliği )?geri al$/.test(text)) return { kind: "undo" };
  if (/^(?:son değişikliği )?yinele$/.test(text)) return { kind: "redo" };
  return null;
}

export function changeLamp(history: LampHistory | null, command: Command): LampHistory | null {
  if (command.kind === "new") return { current: { color: command.color, scale: 100, shadeWidth: SHADE_WIDTH.standard }, past: [], future: [] };
  if (!history) return null;
  const { current, past, future } = history;
  if (command.kind === "undo") return past.length
    ? { current: past[past.length - 1], past: past.slice(0, -1), future: [current, ...future] } : history;
  if (command.kind === "redo") return future.length
    ? { current: future[0], past: [...past, current], future: future.slice(1) } : history;
  let next: Lamp;
  if (command.kind === "color") next = { ...current, color: command.color };
  else if (command.kind === "scale" && Number.isInteger(command.delta) && Math.abs(command.delta) <= 50) {
    const scale = Math.round(current.scale * (100 + command.delta) / 100);
    if (scale < 50 || scale > 200) return history;
    next = { ...current, scale };
  } else if (command.kind === "shade" && validShadeWidth(command.width)) {
    next = { ...current, shadeWidth: command.width };
  } else return history;
  if (next.color === current.color && next.scale === current.scale && next.shadeWidth === current.shadeWidth) return history;
  return { current: next, past: [...past.slice(-11), current], future: [] };
}

const validShadeWidth = (width: number) => Number.isInteger(width) && width >= SHADE_WIDTH.min && width <= SHADE_WIDTH.max;
export const formatShadeWidth = (width: number) => (width / 100).toFixed(2).replace(".", ",");

export const lampDesignTitle = ({ color, scale, shadeWidth }: Lamp) =>
  `Masa lambası · ${color} · ölçek %${scale}` + (shadeWidth === SHADE_WIDTH.standard ? "" : ` · abajur ${formatShadeWidth(shadeWidth)} model birimi`);

export function lampRenderStyle(target: string) {
  const match = /^Masa lambası · (mavi|kırmızı|yeşil|sarı|beyaz) · ölçek %(\d{2,3})(?: · abajur ([0-9]),([0-9]{2}) model birimi)?$/.exec(target);
  const scale = Number(match?.[2]);
  const shadeWidth = match?.[3] === undefined ? SHADE_WIDTH.standard : Number(match[3]) * 100 + Number(match[4]);
  return match && colorName(match[1]) && scale >= 50 && scale <= 200 && validShadeWidth(shadeWidth)
    ? { color: colors[match[1]], scale: scale / 100, shadeWidth: shadeWidth / 100 }
    : { color: colors.beyaz, scale: 1, shadeWidth: SHADE_WIDTH.standard / 100 };
}
