import type { EnvelopeMockup } from "./envelopeMockup.ts";
import { inspectEnvelopePedestal, type PedestalReport, type Placement } from "./envelopePedestal.ts";

type Revision = Readonly<{ placement: Placement; report: PedestalReport }>;
type History = Readonly<{ past: readonly Revision[]; current: Revision | null; future: readonly Revision[] }>;
const limit = 12;
const axes = ["width", "depth", "x", "z", "lift"] as const;

export function newPedestalHistory(): History {
  return { past: [], current: null, future: [] };
}

export function reviewPedestalPlacement(draft: EnvelopeMockup, history: History, input: Placement): History | null {
  if (!axes.every(axis => Math.round(input[axis] * 1000) / 1000 === input[axis])) return null;
  const report = inspectEnvelopePedestal(draft, input);
  if (!report) return null;
  if (history.current && axes.every(axis => history.current?.placement[axis] === input[axis])) return history;
  return { past: history.current ? [...history.past, history.current].slice(-limit) : [],
    current: { placement: Object.freeze({ ...input }), report }, future: [] };
}

export function stepPedestalHistory(history: History, direction: "undo" | "redo"): History {
  if (!history.current) return history;
  if (direction === "undo" && history.past.length) {
    return { past: history.past.slice(0, -1), current: history.past.at(-1)!,
      future: [history.current, ...history.future] };
  }
  if (direction === "redo" && history.future.length) {
    return { past: [...history.past, history.current].slice(-limit), current: history.future[0],
      future: history.future.slice(1) };
  }
  return history;
}

export type PedestalHistory = History;
