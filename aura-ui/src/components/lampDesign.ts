const colors = { mavi: 0x327cc3, kırmızı: 0xab454d, yeşil: 0x43866b, sarı: 0xe9ae37, beyaz: 0xe5e8e9 } as const;
type Color = keyof typeof colors;
type Lamp = { color: Color; scale: number };
type Command = { kind: "new"; color: Color } | { kind: "color"; color: Color }
  | { kind: "scale"; delta: number } | { kind: "undo" | "redo" };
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
  if (/^(?:son değişikliği )?geri al$/.test(text)) return { kind: "undo" };
  if (/^(?:son değişikliği )?yinele$/.test(text)) return { kind: "redo" };
  return null;
}

export function changeLamp(history: LampHistory | null, command: Command): LampHistory | null {
  if (command.kind === "new") return { current: { color: command.color, scale: 100 }, past: [], future: [] };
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
  } else return history;
  if (next.color === current.color && next.scale === current.scale) return history;
  return { current: next, past: [...past.slice(-11), current], future: [] };
}

export const lampDesignTitle = ({ color, scale }: Lamp) =>
  `Masa lambası · ${color} · ölçek %${scale}`;

export function lampRenderStyle(target: string) {
  const match = /^Masa lambası · (mavi|kırmızı|yeşil|sarı|beyaz) · ölçek %(\d{2,3})$/.exec(target);
  const scale = Number(match?.[2]);
  return match && colorName(match[1]) && scale >= 50 && scale <= 200
    ? { color: colors[match[1]], scale: scale / 100 }
    : { color: colors.beyaz, scale: 1 };
}
