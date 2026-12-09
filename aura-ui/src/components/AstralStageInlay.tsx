import type { CrestShape } from "./astralCrestDesign";
import type { AstralSignalMode } from "./astralSignals";
import "./astral-stage-inlay.css";

type Stage = "receive" | "decode" | "prepare" | "speak";

const stageFor = {
  listening: "receive", recognizing: "decode", processing: "prepare", responding: "prepare", speaking: "speak",
} as const satisfies Partial<Record<AstralSignalMode, Stage>>;

/*
 * Four different machining patterns in the emblem's negative space.
 * Inward chevrons receive; squared combs read; diagonals prepare;
 * opposed straight cuts project. The shapes do not encode level, time,
 * intent, or progress. Armor cuts are inside the casting. Horizon marks
 * follow its distinct open silhouette without touching the actual letter.
 */
const cuts = {
  armor: {
    receive: "M32 68l7 6-7 6m5-12 7 6-7 6m91-12-7 6 7 6m-5-12-7 6 7 6",
    decode: "M40 65h-8v22h8m-8-16h5m-5 5h8m-8 5h5m83-16h8v22h-8m8-16h-5m5 5h-8m8 5h-5",
    prepare: "M47 48l6-11h14m-18 17 6-11h8m32-6h14l6 11m-16-5h8l6 11",
    speak: "M68 29v-7m8 9V20m8 11V20m8 9v-7m-24 96v-7m8 8v-9m8 9v-9m8 8v-7",
  },
  horizon: {
    receive: "M26 64l8 6-8 6m6-12 8 6-8 6m102-12-8 6 8 6m-6-12-8 6 8 6",
    decode: "M35 61h-9v23h9m-9-17h5m-5 5h9m-9 5h5m94-16h9v23h-9m9-17h-5m5 5h-9m9 5h-5",
    prepare: "M44 56l10-17h12m-18 19 9-14h7m30-5h12l10 17m-20-12h7l9 14",
    speak: "M68 28v-6m8 7v-9m8 9v-9m8 8v-6m-24 96v-7m8 8v-9m8 9v-9m8 8v-7",
  },
} as const satisfies Record<CrestShape, Record<Stage, string>>;

export default function AstralStageInlay({ shape, sample }: { shape: CrestShape; sample?: AstralSignalMode }) {
  const phase = sample && stageFor[sample as keyof typeof stageFor];
  return <g className="crest-stage-inlay" data-stage-sample={phase} fill="none" strokeLinecap="round" strokeLinejoin="round">
    {Object.entries(cuts[shape]).map(([stage, d]) => <g key={stage} className="crest-stage-cut" data-stage-cut={stage}>
      <path className="crest-stage-seat" d={d} />
      <path className="crest-stage-ink" d={d} />
    </g>)}
  </g>;
}
