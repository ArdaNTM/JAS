type Box = { left: number; right: number; top: number; bottom: number };
type Band = Pick<Box, "top" | "bottom">;

const edge = 8, gap = 6, minimumAttached = 54, minimumOverlay = 48, preferred = 100, panelLimit = 270, minimumSide = 150;
const height = ({ top, bottom }: Band) => Math.max(0, bottom - top);
const overlapsWidth = (left: number, right: number, other: Box) => other.left < right && other.right > left;

function largest(bands: Band[]) {
  return bands.reduce<Band | null>((best, item) => {
    if (height(item) <= 0) return best;
    return best === null || height(item) > height(best) ? item : best;
  }, null);
}

/** Keep the menu in the visual viewport, not merely in its layout viewport.
 * The current privacy control is a hard exclusion; the decorative crest is
 * an avoid-if-possible area, so it cannot make settings unreachable.
 */
export function positionAstralUtility({ viewport, trigger, crest, privacy }: {
  viewport: Box; trigger: Box; crest?: Box; privacy?: Box;
}) {
  const frame = {
    left: viewport.left + edge, right: viewport.right - edge,
    top: viewport.top + edge, bottom: viewport.bottom - edge,
  };
  const top = trigger.bottom + gap;
  let width = Math.min(panelLimit, Math.max(1, frame.right - frame.left));
  let left = Math.max(frame.left, Math.min(trigger.right - width, frame.right - width));
  let crestLimit = frame.bottom;
  if (crest && crest.bottom > top && crest.top < frame.bottom && overlapsWidth(left, left + width, crest)) {
    const rightRoom = frame.right - crest.right - edge, leftRoom = crest.left - frame.left - edge;
    if (crest.top - top < preferred && Math.max(leftRoom, rightRoom) >= minimumSide) {
      const useRight = rightRoom >= minimumSide && (leftRoom < minimumSide || trigger.left >= crest.left);
      width = Math.min(panelLimit, useRight ? rightRoom : leftRoom);
      left = useRight ? frame.right - width : frame.left;
    } else if (crest.top - top >= minimumAttached) {
      crestLimit = Math.min(crestLimit, crest.top - 5);
    }
  }

  const outsidePrivacy = (x: number, span: number): Band[] => privacy && overlapsWidth(x, x + span, privacy)
    && privacy.bottom > frame.top && privacy.top < frame.bottom
    ? [{ top: frame.top, bottom: Math.min(frame.bottom, privacy.top - 3) },
       { top: Math.max(frame.top, privacy.bottom + 3), bottom: frame.bottom }]
    : [frame];
  const openBands = outsidePrivacy(left, width);
  const below = largest(openBands.map(band => ({ top: Math.max(band.top, top), bottom: Math.min(band.bottom, crestLimit) })));
  const above = largest(openBands.map(band => ({ top: band.top, bottom: Math.min(band.bottom, trigger.top - gap) })));
  const fit = (band: Band, placement: "below" | "above" | "overlay") => ({ left, width, top: band.top, height: height(band), placement });
  if (below && height(below) >= minimumAttached) return fit(below, "below");
  if (above && height(above) >= minimumAttached) return fit(above, "above");

  // If neither side has one reliably usable action row (as at high
  // magnification), use the available viewport and expose an explicit close.
  // Never lay the panel over an actual stop control even in this fallback.
  const overlay = largest(openBands);
  const collides = privacy && overlapsWidth(left, left + width, privacy)
    && privacy.bottom > frame.top && privacy.top < frame.bottom;
  if (collides && height(frame) >= minimumAttached && (!overlay || height(overlay) < minimumAttached)) {
    // At high magnification a wide viewport can become a very short visual
    // slot. The fixed stop may use nearly the full height of its column, while
    // a separate left/right column still fits an entire action. Preserve the
    // normal anchored placement unless it has no usable row.
    const realStop = privacy!;
    const sideBands = [
      { left: frame.left, right: Math.min(frame.right, realStop.left - gap) },
      { left: Math.max(frame.left, realStop.right + gap), right: frame.right },
    ];
    const sideOptions = sideBands.flatMap(band => {
      const room = band.right - band.left;
      if (room < minimumSide) return [];
      const width = Math.min(panelLimit, room);
      const left = Math.max(band.left, Math.min(trigger.right - width, band.right - width));
      const crestOverlap = crest && crest.bottom > frame.top && crest.top < frame.bottom
        ? Math.max(0, Math.min(crest.right, left + width) - Math.max(crest.left, left)) : 0;
      return [{ left, width, crestOverlap, distance: Math.abs(trigger.right - left - width) }];
    });
    sideOptions.sort((a, b) => a.crestOverlap - b.crestOverlap || b.width - a.width || a.distance - b.distance);
    const side = sideOptions[0];
    if (side) return { left: side.left, width: side.width, top: frame.top, height: height(frame), placement: "overlay" } as const;
  }
  if (overlay && height(overlay) >= minimumOverlay) return fit(overlay, "overlay");
  return { left, width, top: frame.top, height: 0, placement: "overlay" } as const;
}
