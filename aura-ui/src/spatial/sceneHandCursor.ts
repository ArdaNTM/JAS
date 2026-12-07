import type { SceneHandCursor } from "./liveSceneHand";

type CursorNode = Pick<HTMLSpanElement, "style" | "dataset" | "hidden">;

export function paintSceneHandCursor(node: CursorNode | null, cursor: SceneHandCursor | null) {
  if (!node) return;
  if (!cursor || ![cursor.x, cursor.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
    if (!node.hidden) node.hidden = true;
    return;
  }

  // The host spans the viewport, so transform percentages use its current
  // width/height with no layout reads or work queued for the 3D renderer.
  const transform = `translate(${cursor.x * 100}%, ${cursor.y * 100}%)`;
  if (node.style.transform !== transform) node.style.transform = transform;
  const grabbed = String(cursor.grabbed);
  if (node.dataset.grabbed !== grabbed) node.dataset.grabbed = grabbed;
  if (node.hidden) node.hidden = false;
}
