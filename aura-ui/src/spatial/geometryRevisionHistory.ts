export type GeometryRevisionHistory<Revision> = Readonly<{
  past: readonly Revision[];
  current: Revision | null;
  future: readonly Revision[];
}>;

function snapshot<Revision>(past: Revision[], current: Revision | null, future: Revision[]): GeometryRevisionHistory<Revision> {
  return Object.freeze({ past: Object.freeze(past), current, future: Object.freeze(future) });
}

export function startGeometryHistory<Revision>(): GeometryRevisionHistory<Revision> {
  return snapshot([], null, []);
}

// The validated revision comes from the specific geometry compiler, not raw form fields.
export function recordGeometryRevision<Revision>(
  history: GeometryRevisionHistory<Revision>, revision: Revision, same: (a: Revision, b: Revision) => boolean,
): GeometryRevisionHistory<Revision> {
  if (history.current !== null && same(history.current, revision)) return history;
  const past = history.current === null ? [] : [...history.past, history.current].slice(-12);
  return snapshot(past, revision, []);
}

export function stepGeometryRevision<Revision>(
  history: GeometryRevisionHistory<Revision>, direction: "undo" | "redo",
): GeometryRevisionHistory<Revision> {
  if (history.current === null) return history;
  if (direction === "undo" && history.past.length) {
    return snapshot(history.past.slice(0, -1), history.past[history.past.length - 1], [history.current, ...history.future]);
  }
  if (direction === "redo" && history.future.length) {
    return snapshot([...history.past, history.current], history.future[0], history.future.slice(1));
  }
  return history;
}
