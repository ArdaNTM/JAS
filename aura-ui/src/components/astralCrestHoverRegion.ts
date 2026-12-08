export type CrestPointerPoint = Readonly<{ x: number; y: number }>;
export type CrestPointerRect = Readonly<{ left: number; right: number; top: number; bottom: number }>;
export type CrestHoverRegion = Readonly<{ trigger: CrestPointerRect; hint: CrestPointerRect | null }>;

function inside(point: CrestPointerPoint, box: CrestPointerRect) {
  return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
}

/** A compact prompt overlapping the crest is keyboard-readable but never steals its hit area. */
export function astralCanHoverHint(trigger: CrestPointerRect, hint: CrestPointerRect) {
  return hint.bottom <= trigger.top || hint.top >= trigger.bottom;
}

/**
 * Let a mouse/pen reader cross the gap at their own speed. The trapezoid
 * joins only the facing edges, not the broad bounding rectangle, and is
 * geometry only: it never adds an overlay or consumes pointer input.
 */
export function astralHoverRegionContains(point: CrestPointerPoint, region: CrestHoverRegion) {
  const { trigger, hint } = region;
  if (inside(point, trigger)) return true;
  if (!hint || !astralCanHoverHint(trigger, hint)) return false;
  if (inside(point, hint)) return true;

  const above = hint.bottom <= trigger.top;
  const upper = above ? hint : trigger;
  const lower = above ? trigger : hint;
  const gap = lower.top - upper.bottom;
  if (gap <= 0 || point.y < upper.bottom || point.y > lower.top) return false;

  const progress = (point.y - upper.bottom) / gap;
  const left = upper.left + progress * (lower.left - upper.left);
  const right = upper.right + progress * (lower.right - upper.right);
  return point.x >= left && point.x <= right;
}
