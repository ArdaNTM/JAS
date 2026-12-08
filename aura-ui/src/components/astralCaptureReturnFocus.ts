type VisualBounds = { left: number; top: number; width: number; height: number };

/** A privacy action must not open another surface or send focus outside the visible context. */
export function canRestoreCaptureFocus(element: HTMLElement | null, viewport: VisualBounds, host: Element | null = null) {
  if (!element?.isConnected || element.matches("body, html, :disabled, [aria-disabled='true']")
    || element.closest("[hidden], [inert], [aria-hidden='true']")
    || element.closest("dialog") !== host
    || !element.getClientRects().length) return false;
  const rect = element.getBoundingClientRect();
  const x = (rect.left + rect.right) / 2;
  const y = (rect.top + rect.bottom) / 2;
  return rect.width > 0 && rect.height > 0
    && x >= viewport.left && x < viewport.left + viewport.width
    && y >= viewport.top && y < viewport.top + viewport.height;
}
