import { astralFocusScrollOffset } from "./astralWorkspaceVisibility";

function previewLane(stage: HTMLElement) {
  const panel = stage.closest<HTMLDivElement>(".crest-links");
  const window = stage.ownerDocument.defaultView;
  if (!panel || !window) return null;
  const viewport = window.visualViewport;
  const visualTop = viewport?.offsetTop ?? 0;
  const visualBottom = visualTop + (viewport?.height ?? window.innerHeight);
  const clip = panel.getBoundingClientRect();
  const css = window.getComputedStyle(panel);
  const start = Number.parseFloat(css.scrollPaddingBlockStart) || 0;
  const end = Number.parseFloat(css.scrollPaddingBlockEnd) || 0;
  return { panel, top:Math.max(visualTop,clip.top + start) + 2, bottom:Math.min(visualBottom,clip.bottom - end) - 2 };
}

export function isAstralDemoVisible(stage: HTMLElement) {
  const lane = previewLane(stage);
  if (!lane) return false;
  const rect = stage.getBoundingClientRect();
  const visible = Math.min(lane.bottom,rect.bottom) - Math.max(lane.top,rect.top);
  return rect.height > 0 && visible >= rect.height * .5;
}

/** Reveal only the nearby sample and its one action in the open disclosure. */
export function revealAstralDemo(stage: HTMLElement, controls: HTMLElement) {
  const lane = previewLane(stage);
  if (!lane) return false;
  const rect = controls.getBoundingClientRect();
  lane.panel.scrollTop += astralFocusScrollOffset(rect.top,rect.bottom,lane.top,lane.bottom);
  return isAstralDemoVisible(stage);
}
