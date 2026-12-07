/** Direct pointer deltas already accepted by the captured scene owner. */
export function applyCapturedSceneTurn(rotation: { x: number; y: number }, delta: { dx: number; dy: number }) {
  const x = rotation.x, y = rotation.y;
  rotation.y += delta.dx * 0.008;
  rotation.x = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, x + delta.dy * 0.008));
  return rotation.x !== x || rotation.y !== y;
}

type ScenePoint = { pointerId: number; clientX: number; clientY: number };
type SceneDown = ScenePoint & { isPrimary: boolean; button: number };

/** A single captured direct pointer temporarily owns this scene, not its camera. */
export function createSceneInputOwnership() {
  let drag: { id: number; x: number; y: number; distance: number } | null = null;
  let handEpoch = {};
  let handSuspended = false;
  let windowFocused = true;
  const acceptsHand = () => drag === null && !handSuspended && windowFocused;
  return {
    dragging: () => drag !== null,
    acceptsHand,
    handEpoch: () => acceptsHand() ? handEpoch : null,
    setWindowFocused(next: boolean): boolean {
      if (next === windowFocused) return false;
      windowFocused = next;
      handEpoch = {}; // Old camera results must not cross a complete blur/refocus cycle.
      return true;
    },
    setHandSuspended(next: boolean): boolean {
      if (next === handSuspended) return false;
      handSuspended = next;
      handEpoch = {}; // No frame from before the overlay may survive its close.
      return true;
    },
    begin(point: SceneDown, capture: (id: number) => void): boolean {
      if (drag || !point.isPrimary || point.button !== 0 ||
          !Number.isFinite(point.clientX) || !Number.isFinite(point.clientY)) return false;
      try { capture(point.pointerId); } catch { return false; }
      handEpoch = {}; // Results captured before direct input must not cross this boundary.
      drag = { id: point.pointerId, x: point.clientX, y: point.clientY, distance: 0 };
      return true;
    },
    move(point: ScenePoint): { dx: number; dy: number } | null {
      if (!drag || point.pointerId !== drag.id || !Number.isFinite(point.clientX) || !Number.isFinite(point.clientY)) return null;
      const dx = point.clientX - drag.x, dy = point.clientY - drag.y;
      drag.x = point.clientX;
      drag.y = point.clientY;
      drag.distance += Math.hypot(dx, dy);
      return { dx, dy };
    },
    end(point: ScenePoint, allowSelection: boolean): { pick: boolean } | null {
      if (!drag || point.pointerId !== drag.id) return null;
      const at = drag;
      drag = null;
      const remaining = Math.hypot(point.clientX - at.x, point.clientY - at.y);
      return { pick: allowSelection && at.distance + remaining < 5 };
    },
    cancel(): number | null {
      const id = drag?.id ?? null;
      drag = null;
      return id;
    },
  };
}

/** Inference can span a complete mouse drag; matching only "not dragging" is insufficient. */
export function createSceneHandInputFence(currentEpoch: () => object | null, reset: (previous: object | null, current: object | null) => void) {
  let previous: object | null = null;
  let sampled: object | null = null;
  const sync = () => {
    const current = currentEpoch();
    if (current !== previous) {
      const retired = previous;
      previous = current;
      reset(retired, current);
    }
    return current;
  };
  return {
    sync,
    recordCapture: (epoch: object) => { sampled = epoch; },
    mayDeliver: () => {
      const current = sync();
      return current !== null && current === sampled;
    },
  };
}
