/** A steady editable scene needs no continuous draw just because its panel is open. */
export function hologramIsStill(
  model: "editable" | "motor" | "ambient", transitioning: boolean,
  motorPlaying: boolean, dragging: boolean, reduced: boolean,
): boolean {
  if (transitioning) return false;
  if (model === "motor") return !motorPlaying;
  return model === "editable" || dragging || reduced;
}
