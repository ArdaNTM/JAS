const READING_GAP = 6;
const MIN_READ_LANE = 64;

export function astralGuideLineHeight(value: number) {
  return Number.isFinite(value) && value > 0 ? value : 18;
}

/** Do not pin a heading if it would cover the available reading area. */
export function astralGuideReadingInsets(panelHeight: number, headerHeight: number, textLineHeight: number) {
  const readingMinimum = Math.max(MIN_READ_LANE, panelHeight * .6,
    Math.ceil(astralGuideLineHeight(textLineHeight) * 2 + READING_GAP * 2));
  if (!Number.isFinite(panelHeight) || !Number.isFinite(headerHeight) || headerHeight < 0
    || panelHeight - headerHeight - READING_GAP < readingMinimum) {
    return { sticky: false, inset: 0 };
  }
  return { sticky: true, inset: Math.ceil(headerHeight) + READING_GAP };
}

type GuideScrollGeometry = Readonly<{
  scrollTop: number;
  contentHeight: number;
  viewportHeight: number;
  inset: number;
  lineHeight: number;
}>;

function clampScroll(next: number, pane: GuideScrollGeometry) {
  return Math.max(0, Math.min(next, Math.max(0, pane.contentHeight - pane.viewportHeight)));
}

/** Own these native reading keys only while the descriptive region has focus. */
export function astralGuideScrollForKey(key: string, pane: GuideScrollGeometry): number | null {
  const line = astralGuideLineHeight(pane.lineHeight);
  const page = Math.max(line, pane.viewportHeight - pane.inset - line - READING_GAP);
  switch (key) {
    case "ArrowUp": return clampScroll(pane.scrollTop - line, pane);
    case "ArrowDown": return clampScroll(pane.scrollTop + line, pane);
    case "PageUp": return clampScroll(pane.scrollTop - page, pane);
    case "PageDown": return clampScroll(pane.scrollTop + page, pane);
    case "Home": return 0;
    case "End": return clampScroll(pane.contentHeight, pane);
    default: return null;
  }
}

/** Reveal the first line when a long explanation cannot fit all at once. */
export function astralGuideRevealEntry(
  pane: GuideScrollGeometry, panelTop: number, entryTop: number, entryBottom: number,
) {
  const start = panelTop + pane.inset + READING_GAP;
  const end = panelTop + pane.viewportHeight - READING_GAP;
  if (entryTop >= start && entryBottom <= end) return pane.scrollTop;
  return clampScroll(pane.scrollTop + entryTop - start, pane);
}
