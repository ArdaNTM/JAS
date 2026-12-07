import { boundedDesignScale, DESIGN_COLORS as colors, isDesignColor as colorName, moveRevision, normalizeDesignBrief as normalize, recordRevision, startDesign, type DesignColor as Color, type DesignHistory } from "./designRevision.ts";
// Integral hundredths keep decimal Turkish requests exact in history.
export const LAMP_BODY_LENGTH = { min: 120, standard: 124, max: 140 } as const;
export const SHADE_WIDTH = { min: 80, standard: 116, max: 180 } as const;
// Exact authored local offsets, not temporary viewport animation positions.
export const LAMP_PARTS = [
  { id: "lamba-abajur", label: "Abajur", separated: [0, .54, 0] },
  { id: "lamba-govde", label: "Gövde", separated: [.72, 0, 0] },
  { id: "lamba-taban", label: "Taban", separated: [0, -.32, 0] },
] as const;
export const LAMP_BODY_SHAFT = { id: "lamba-govde-cubuk", label: "Gövde çubuğu", parent: LAMP_PARTS[1] } as const;
export type LampPartId = typeof LAMP_PARTS[number]["id"];
export type LampFinish = "matte" | "metal";
export const isLampFinish = (finish: unknown): finish is LampFinish => finish === "matte" || finish === "metal";
export const lampFinishLabel = (finish: LampFinish) => finish === "matte" ? "Mat yüzey" : "Metalik yüzey";
export type LampArrangement = "assembled" | "separated";
export type LampDesign = Readonly<{ color: Color; scale: number; shadeWidth: number; bodyLength?: number; arrangement?: LampArrangement; finish?: LampFinish }>;
export type LampSceneState = Readonly<{ modelId: "lamp-v1"; design: LampDesign }>;
type Command = { kind: "new"; color: Color } | { kind: "color"; color: Color }
  | { kind: "body-length"; length: number; expected?: number }
  | { kind: "select-part"; partId: LampPartId }
  | { kind: "scale"; delta: number } | { kind: "shade"; width: number } | { kind: "arrangement"; value: LampArrangement } | { kind: "undo" | "redo" };
export type LampHistory = DesignHistory<LampDesign>;

const modelHundredths = (whole: string, fraction?: string) =>
  Number(whole) * 100 + Number((fraction ?? "").padEnd(2, "0"));

export function lampPartLabel(id: LampPartId) {
  return LAMP_PARTS.find(part => part.id === id)?.label;
}

export function resolveLampPartSelection(
  active: boolean, modelId: string, target: string, partId: LampPartId, expectedTarget: string,
) {
  return active && modelId === "lamp-v1" && target === expectedTarget ? lampPartLabel(partId) : undefined;
}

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
  const bodyLength = /^(?:gövde çubuğunun uzunluğunu|gövde uzunluğunu) (?:([0-9])(?:[.,]([0-9]{1,2}))? yerine )?([0-9])(?:[.,]([0-9]{1,2}))? model birimi yap$/.exec(text);
  if (bodyLength) return {
    kind: "body-length", length: modelHundredths(bodyLength[3], bodyLength[4]),
    ...(bodyLength[1] === undefined ? {} : { expected: modelHundredths(bodyLength[1], bodyLength[2]) }),
  };
  const selection = /^(?:lambanın )?(abajuru|gövdeyi|tabanı) seç$/.exec(text);
  if (selection) return {
    kind: "select-part",
    partId: selection[1] === "abajuru" ? "lamba-abajur" : selection[1] === "gövdeyi" ? "lamba-govde" : "lamba-taban",
  };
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
  let next: LampDesign;
  if (command.kind === "color") next = { ...current, color: command.color };
  else if (command.kind === "scale") {
    const scale = boundedDesignScale(current.scale, command.delta);
    if (scale === null) return history;
    next = { ...current, scale };
  } else if (command.kind === "shade" && validShadeWidth(command.width)) {
    next = { ...current, shadeWidth: command.width };
  } else if (command.kind === "body-length") {
    const length = lampBodyLength(current);
    if (!validBodyLength(command.length) || command.length === length
      || (command.expected !== undefined && command.expected !== length)) return history;
    const { bodyLength: _previous, ...rest } = current;
    next = command.length === LAMP_BODY_LENGTH.standard ? rest : { ...rest, bodyLength: command.length };
  } else if (command.kind === "arrangement" && (command.value === "separated" || command.value === "assembled")) {
    if ((current.arrangement ?? "assembled") === command.value) return history;
    const { arrangement: _previous, ...rest } = current;
    next = command.value === "separated" ? { ...rest, arrangement: "separated" } : rest;
  } else return history;
  if (next.arrangement === current.arrangement && next.color === current.color && next.scale === current.scale && next.shadeWidth === current.shadeWidth
      && lampBodyLength(next) === lampBodyLength(current)) return history;
  return recordRevision(history, next);
}

/** Confirm only against the exact design instance shown in the preview. */
export function applyLampFinish(history: LampHistory | null, expected: LampDesign, finish: LampFinish) {
  if (!history || history.current !== expected || !isLampFinish(finish) || history.current.finish === finish) return history;
  return recordRevision(history, { ...history.current, finish });
}

const validBodyLength = (length: number) => Number.isInteger(length) && length >= LAMP_BODY_LENGTH.min && length <= LAMP_BODY_LENGTH.max;
export const lampBodyLength = (lamp: LampDesign) => lamp.bodyLength ?? LAMP_BODY_LENGTH.standard;
const validShadeWidth = (width: number) => Number.isInteger(width) && width >= SHADE_WIDTH.min && width <= SHADE_WIDTH.max;
export const formatShadeWidth = (width: number) => (width / 100).toFixed(2).replace(".", ",");

export const lampDesignTitle = ({ color, scale, shadeWidth, arrangement, bodyLength, finish }: LampDesign) =>
  `Masa lambası · ${color} · ölçek %${scale}` + (shadeWidth === SHADE_WIDTH.standard ? "" : ` · abajur ${formatShadeWidth(shadeWidth)} model birimi`)
    + (bodyLength === undefined || bodyLength === LAMP_BODY_LENGTH.standard ? "" : ` · gövde çubuğu ${formatShadeWidth(bodyLength)} model birimi`)
    + (arrangement === "separated" ? " · parçalar ayrı" : "")
    + (finish ? ` · ${lampFinishLabel(finish)}` : "");

const defaultLampStyle = () => ({
  color: colors.beyaz, scale: 1, shadeWidth: SHADE_WIDTH.standard / 100,
  bodyLength: LAMP_BODY_LENGTH.standard / 100, separated: false,
});

/** A typed design wins over presentation text; title parsing is legacy only. */
export function lampRenderStyle(target: string, sceneState?: LampSceneState) {
  if (sceneState) {
    const design = sceneState.design;
    if (sceneState.modelId !== "lamp-v1" || !design || !colorName(design.color)
      || !Number.isInteger(design.scale) || design.scale < 50 || design.scale > 200
      || !validShadeWidth(design.shadeWidth) || !validBodyLength(lampBodyLength(design))
      || (design.finish !== undefined && !isLampFinish(design.finish))
      || (design.arrangement !== undefined && design.arrangement !== "assembled" && design.arrangement !== "separated")) {
      return defaultLampStyle();
    }
    return { color: colors[design.color], scale: design.scale / 100, shadeWidth: design.shadeWidth / 100,
      bodyLength: lampBodyLength(design) / 100, separated: design.arrangement === "separated",
      ...(design.finish ? { finish: design.finish } : {}) };
  }
  const match = /^Masa lambası · (mavi|kırmızı|yeşil|sarı|beyaz) · ölçek %(\d{2,3})(?: · abajur ([0-9]),([0-9]{2}) model birimi)?(?: · gövde çubuğu ([0-9]),([0-9]{2}) model birimi)?( · parçalar ayrı)?$/.exec(target);
  const scale = Number(match?.[2]);
  const shadeWidth = match?.[3] === undefined ? SHADE_WIDTH.standard : Number(match[3]) * 100 + Number(match[4]);
  const bodyLength = match?.[5] === undefined ? LAMP_BODY_LENGTH.standard : modelHundredths(match[5], match[6]);
  return match && colorName(match[1]) && scale >= 50 && scale <= 200 && validShadeWidth(shadeWidth) && validBodyLength(bodyLength)
    ? { color: colors[match[1]], scale: scale / 100, shadeWidth: shadeWidth / 100, bodyLength: bodyLength / 100, separated: Boolean(match[7]) }
    : defaultLampStyle();
}

/** Identity is effective geometry and appearance, not localized labels or object identity. */
export function lampSceneKey(sceneState: LampSceneState) {
  const style = lampRenderStyle("", sceneState);
  const { color, scale, shadeWidth, bodyLength, separated } = style;
  return [color, scale, shadeWidth, bodyLength, separated, "finish" in style ? style.finish : ""].join(":");
}
