import { boundedDesignScale, DESIGN_COLORS, isDesignColor, moveRevision, normalizeDesignBrief, recordRevision,
  startDesign, type DesignColor, type DesignHistory } from "./designRevision.ts";

type ToyRobot = { color: DesignColor; scale: number };
type RobotCommand = { kind: "new" | "color"; color: DesignColor } | { kind: "scale"; delta: number } | { kind: "undo" | "redo" };
export type ToyRobotHistory = DesignHistory<ToyRobot>;

export function parseToyRobotDesign(raw: string): RobotCommand | null {
  if (raw.length > 120 || /[\r\n]/.test(raw)) return null;
  const text = normalizeDesignBrief(raw);
  const design = /^(?:bir )?(?:(mavi|kırmızı|yeşil|sarı|beyaz) )?oyuncak robot (?:tasarla|oluştur)$/.exec(text);
  if (design) return { kind: "new", color: design[1] && isDesignColor(design[1]) ? design[1] : "sarı" };
  const color = /^(?:(?:modelin |robotun )?rengini )?(mavi|kırmızı|yeşil|sarı|beyaz) yap$/.exec(text);
  if (color && isDesignColor(color[1])) return { kind: "color", color: color[1] };
  const scale = /^(?:modeli |robotu )?(?:yüzde |%\s*)(\d{1,2}) (büyüt|küçült)$/.exec(text);
  if (scale) return { kind: "scale", delta: Number(scale[1]) * (scale[2] === "büyüt" ? 1 : -1) };
  if (/^(?:son değişikliği )?geri al$/.test(text)) return { kind: "undo" };
  if (/^(?:son değişikliği )?yinele$/.test(text)) return { kind: "redo" };
  return null;
}

export function changeToyRobot(history: ToyRobotHistory | null, command: RobotCommand): ToyRobotHistory | null {
  if (command.kind === "new") return startDesign({ color: command.color, scale: 100 });
  if (!history) return null;
  if (command.kind === "undo" || command.kind === "redo") return moveRevision(history, command.kind);
  const { current } = history;
  if (command.kind === "color") return command.color === current.color ? history : recordRevision(history, { ...current, color: command.color });
  if (command.kind !== "scale") return history;
  const scale = boundedDesignScale(current.scale, command.delta);
  return scale === null || scale === current.scale ? history : recordRevision(history, { ...current, scale });
}

export const toyRobotTitle = ({ color, scale }: ToyRobot) => `Oyuncak robot · ${color} · ölçek %${scale}`;

export function toyRobotRenderStyle(target: string) {
  const match = /^Oyuncak robot · (mavi|kırmızı|yeşil|sarı|beyaz) · ölçek %(\d{2,3})$/.exec(target);
  const scale = Number(match?.[2]);
  return match && isDesignColor(match[1]) && scale >= 50 && scale <= 200
    ? { color: DESIGN_COLORS[match[1]], scale: scale / 100 }
    : { color: DESIGN_COLORS.sarı, scale: 1 };
}
