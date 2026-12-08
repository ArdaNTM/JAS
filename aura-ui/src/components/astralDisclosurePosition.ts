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
