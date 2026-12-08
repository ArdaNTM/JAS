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
