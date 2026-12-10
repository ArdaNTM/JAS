type DisclosureGeometry = {
  containerTop: number;
  aboveAnchor: number;
  belowAnchor: number;
  viewportTop: number;
  viewportHeight: number;
  naturalHeight: number;
  maxHeight: number;
};

export function positionAstralDisclosure(geometry: DisclosureGeometry) {
  const edge = 8, gap = 10;
  const top = geometry.viewportTop + edge;
  const bottom = geometry.viewportTop + Math.max(geometry.viewportHeight - edge, edge + 1);
  const ceiling = Math.min(geometry.maxHeight, bottom - top);
  const height = Math.min(geometry.naturalHeight, ceiling);
  const below = geometry.belowAnchor + gap;
  const above = geometry.aboveAnchor - gap - height;
  const preferred = below + height <= bottom ? below : above >= top ? above : below;
  const clampedTop = Math.max(top, Math.min(preferred, bottom - height));
  return { top: clampedTop - geometry.containerTop, maxHeight: ceiling };
}

type ViewportRect = { top: number; bottom: number; left: number; right: number };

/** A top-docked control only shortens this disclosure's viewport if it crosses its width. */
export function reserveAstralPrivacyClearance(
  panel: Pick<ViewportRect, "left" | "right">,
  viewportTop: number,
  viewportHeight: number,
  privacy?: ViewportRect,
) {
  const end = viewportTop + viewportHeight;
  const overlaps = privacy && privacy.right > panel.left && privacy.left < panel.right
    && privacy.bottom > viewportTop && privacy.top < end;
  const nextTop = overlaps ? Math.min(privacy.bottom, end - 1) : viewportTop;
  return { top: nextTop, height: end - nextTop };
}

export function positionAstralInline(anchor: number, panelWidth: number, viewportLeft: number, viewportWidth: number) {
  const edge = 8;
  const left = viewportLeft + edge;
  const right = viewportLeft + viewportWidth - edge;
  return Math.max(left, Math.min(anchor - panelWidth / 2, right - panelWidth));
}

/** Find a full action row beside a pinned Stop when the normal lane is too short. */
export function positionAstralPrivacySideLane(
  anchor: number,
  width: number,
  viewport: ViewportRect,
  privacy: ViewportRect,
) {
  const edge = 8, separation = 6, minimumWidth = 150, minimumHeight = 54;
  const top = viewport.top + edge, height = viewport.bottom - top - edge;
  if (height < minimumHeight) return null;
  const left = viewport.left + edge, right = viewport.right - edge;
  const positions = [
    { start: left, end: Math.min(right, privacy.left - separation) },
    { start: Math.max(left, privacy.right + separation), end: right },
  ].flatMap(({ start, end }) => {
    const fit = Math.min(width, end - start);
    if (fit < minimumWidth) return [];
    const panelLeft = Math.min(Math.max(anchor - fit / 2, start), end - fit);
    return [{ left: panelLeft, top, width: fit, height, distance: Math.abs(panelLeft + fit / 2 - anchor) }];
  });
  return positions.sort((a, b) => b.width - a.width || a.distance - b.distance)[0] ?? null;
}

/** Reserve the visible writing control, not the whole composer. */
export function reserveAstralWritingLatch(
  span: Pick<ViewportRect,"left"|"right">,
  available: {top:number;height:number},
  latch?: ViewportRect,
) {
  if (!latch || latch.right <= span.left || latch.left >= span.right) return available;
  const bottom = available.top + available.height;
  if (latch.bottom <= available.top || latch.top >= bottom || latch.bottom <= latch.top) return available;
  const before = Math.max(0,latch.top - available.top);
  const after = Math.max(0,bottom - latch.bottom);
  return before >= after ? {top:available.top,height:before} : {top:latch.bottom,height:after};
}
