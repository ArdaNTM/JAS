type CrestHintGeometry = {
  aboveAnchor: number;
  belowAnchor: number;
  height: number;
  viewportTop: number;
  viewportHeight: number;
};

/** Prefer leaving the focused crest and its status completely unobscured. */
export function positionAstralCrestHint(bounds: CrestHintGeometry, compact: boolean): number | null {
  const edge = 8, gap = 10;
  const top = bounds.viewportTop + edge;
  const bottom = bounds.viewportTop + bounds.viewportHeight - edge;
  if (bounds.height > bottom - top) return null;
  const above = bounds.aboveAnchor - gap - bounds.height;
  if (above >= top && above + bounds.height <= bottom) return above;
  const below = bounds.belowAnchor + gap;
  if (below >= top && below + bounds.height <= bottom) return below;
  // At high zoom a whole button can fill the visual viewport. The compact
  // hint remains visible without panning and never accepts pointer events.
  return compact ? top : null;
}
