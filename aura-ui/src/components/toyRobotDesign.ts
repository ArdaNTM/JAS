import { DEFAULT_SHOULDER_WIDTH } from "./toyShoulderAssembly.ts";
import { changeToyArmPitch, changeToyArmPose, changeToyArmLength, DEFAULT_TOY_ARM_LENGTH, DEFAULT_TOY_ARM_POSE, MAX_TOY_ARM_ANGLE, type ToyArmLengthOperation, type ToyArmOperation, type ToyArmPitchOperation, type ToyArmPose } from "./toyArmOperation.ts";
import { boundedDesignScale, DESIGN_COLORS, isDesignColor, moveRevision, normalizeDesignBrief, recordRevision,
  startDesign, type DesignColor, type DesignHistory } from "./designRevision.ts";

export type ToyRobot = Readonly<{ color: DesignColor; scale: number; arms: ToyArmPose; armPitch?: ToyArmPose; armLength?: ToyArmPose; shoulderWidth?: number }>;
export type ToyRobotSceneState = Readonly<{ modelId: "toy-robot-v1"; design: ToyRobot }>;

type RobotCommand = ToyArmOperation | ToyArmLengthOperation | ToyArmPitchOperation | { kind: "new" | "color"; color: DesignColor } | { kind: "scale"; delta: number } | { kind: "undo" | "redo" };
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
  if (command.kind === "new") return startDesign({ color: command.color, scale: 100, arms: DEFAULT_TOY_ARM_POSE });
  if (!history) return null;
  if (command.kind === "undo" || command.kind === "redo") return moveRevision(history, command.kind);
  const { current } = history;
  if (command.kind === "color") return command.color === current.color ? history : recordRevision(history, { ...current, color: command.color });
  if (command.kind === "set-shoulder-angle") {
    const arms = changeToyArmPose(current.arms, command);
    return arms === current.arms ? history : recordRevision(history, { ...current, arms });
  }
  if (command.kind === "set-shoulder-pitch") {
    const pitch = current.armPitch ?? DEFAULT_TOY_ARM_POSE;
    const updated = changeToyArmPitch(pitch, command);
    if (updated === pitch) return history;
    const { armPitch: _previous, ...rest } = current;
    return recordRevision(history, Object.values(updated).some(Boolean) ? { ...rest, armPitch: updated } : rest);
  }
  if (command.kind === "set-arm-length") {
    const length = current.armLength ?? DEFAULT_TOY_ARM_LENGTH;
    const updated = changeToyArmLength(length, command);
    if (!updated) return null;
    if (updated === length) return history;
    const { armLength: _previous, ...rest } = current;
    return recordRevision(history, Object.values(updated).some(percent => percent !== 100) ? { ...rest, armLength: updated } : rest);
  }
  if (command.kind !== "scale") return history;
  const scale = boundedDesignScale(current.scale, command.delta);
  return scale === null || scale === current.scale ? history : recordRevision(history, { ...current, scale });
}

export const toyRobotTitle = ({ color, scale, arms, armPitch, armLength }: ToyRobot) => {
  const left = arms["toy.arm.left"], right = arms["toy.arm.right"];
  return `Oyuncak robot · ${color} · ölçek %${scale}` + (left || right ? ` · sol kol ${left}° · sağ kol ${right}°` : "")
    + (armPitch ? ` · X ekseni: sol ${armPitch["toy.arm.left"]}° · sağ ${armPitch["toy.arm.right"]}°` : "")
    + (armLength ? ` · kol uzunluğu: sol %${armLength["toy.arm.left"]} · sağ %${armLength["toy.arm.right"]}` : "");
};

// Renderer input for new edits comes from the same immutable revision as the
// heading, but does not parse the heading. The key invalidates stale scene UI.
export function toyRobotSceneKey({ design: { color, scale, arms, armPitch, armLength, shoulderWidth = DEFAULT_SHOULDER_WIDTH } }: ToyRobotSceneState) {
  return `${color}:${scale}:${arms["toy.arm.left"]}:${arms["toy.arm.right"]}:${shoulderWidth}:${armPitch?.["toy.arm.left"] ?? 0}:${armPitch?.["toy.arm.right"] ?? 0}` + (armLength ? `:${armLength["toy.arm.left"]}:${armLength["toy.arm.right"]}` : "");
}

export function toyRobotRenderStyle(target: string, sceneState?: ToyRobotSceneState) {
  if (sceneState) {
    const { color, scale, arms, armPitch, armLength, shoulderWidth = DEFAULT_SHOULDER_WIDTH } = sceneState.design;
    return { color: DESIGN_COLORS[color], scale: scale / 100, arms, shoulderWidth, ...(armPitch ? { armPitch } : {}), ...(armLength ? { armLength } : {}) };
  }
  // Existing projections and older preview targets may only carry a label.
  const match = /^Oyuncak robot · (mavi|kırmızı|yeşil|sarı|beyaz) · ölçek %(\d{2,3})(?: · sol kol (\d{1,2})° · sağ kol (\d{1,2})°)?$/.exec(target);
  const scale = Number(match?.[2]);
  const left = Number(match?.[3] ?? 0), right = Number(match?.[4] ?? 0);
  const arms: ToyArmPose = left <= MAX_TOY_ARM_ANGLE && right <= MAX_TOY_ARM_ANGLE
    ? { "toy.arm.left": left, "toy.arm.right": right } : DEFAULT_TOY_ARM_POSE;
  return match && isDesignColor(match[1]) && scale >= 50 && scale <= 200
    ? { color: DESIGN_COLORS[match[1]], scale: scale / 100, arms, shoulderWidth: DEFAULT_SHOULDER_WIDTH }
    : { color: DESIGN_COLORS.sarı, scale: 1, arms: DEFAULT_TOY_ARM_POSE, shoulderWidth: DEFAULT_SHOULDER_WIDTH };
}
