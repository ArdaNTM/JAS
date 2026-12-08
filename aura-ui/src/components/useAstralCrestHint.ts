import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { positionAstralCrestHint } from "./astralCrestHintPosition";
import {
  astralHoverRegionContains, astralCanHoverHint, type CrestHoverRegion, type CrestPointerPoint,
} from "./astralCrestHoverRegion";
import { positionAstralInline, reserveAstralPrivacyClearance } from "./astralDisclosurePosition";

const useClientLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;
const hoverPointer = (type: string) => type === "mouse" || type === "pen";

export function useAstralCrestHint(
  toggle: RefObject<HTMLButtonElement | null>,
  status: RefObject<HTMLDivElement | null>,
  enabled: boolean,
) {
  const ref = useRef<HTMLSpanElement>(null);
  const region = useRef<CrestHoverRegion | null>(null);
  const lastPointer = useRef<CrestPointerPoint | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = enabled && !dismissed && (hovered || focused);

  useClientLayoutEffect(() => {
    const trigger = toggle.current, element = ref.current;
    const container = element?.offsetParent;
    if (!trigger || !element || !container || !open) return;
    const viewport = window.visualViewport;
    const header = trigger.closest(".astral-dashboard")?.querySelector(".astral-top");
    let frame = 0;
    const conceal = () => {
      region.current = null;
      delete element.dataset.hintReady;
      delete element.dataset.hintInteractive;
    };
    const position = () => {
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const viewportHeight = viewport?.height ?? window.innerHeight;
      if (viewportWidth < 32 || viewportHeight < 28) {
        conceal();
        return;
      }
      const anchor = trigger.getBoundingClientRect();
      const containerBounds = container.getBoundingClientRect();
      if (anchor.right < viewportLeft || anchor.left > viewportLeft + viewportWidth
        || anchor.bottom < viewportTop || anchor.top > viewportTop + viewportHeight) {
        conceal();
        return;
      }
      const label = status.current?.getBoundingClientRect();
      const stacked = label && label.right > anchor.left && label.left < anchor.right;
      const below = stacked ? Math.max(anchor.bottom, label.bottom) : anchor.bottom;
      const privacy = header?.querySelector('.astral-capture-anchor[data-floating="true"] .astral-capture-stop')?.getBoundingClientRect();
      element.style.setProperty("--crest-hint-max-inline", viewportWidth - 16 + "px");

      for (const compact of [false, true]) {
        element.dataset.hintCompact = String(compact);
        const box = element.getBoundingClientRect();
        const left = positionAstralInline((anchor.left + anchor.right) / 2, box.width, viewportLeft, viewportWidth);
        const available = reserveAstralPrivacyClearance({ left, right: left + box.width }, viewportTop, viewportHeight, privacy);
        const top = positionAstralCrestHint({
          aboveAnchor: anchor.top, belowAnchor: below, height: box.height,
          viewportTop: available.top, viewportHeight: available.height,
        }, compact);
        if (top === null) continue;
        const bounds = { left, top, right: left + box.width, bottom: top + box.height };
        const interactive = astralCanHoverHint(anchor, bounds);
        region.current = { trigger: anchor, hint: interactive ? bounds : null };
        element.style.setProperty("--crest-hint-left", left - containerBounds.left + "px");
        element.style.setProperty("--crest-hint-top", top - containerBounds.top + "px");
        element.dataset.hintInteractive = String(interactive);
        element.dataset.hintReady = "true";
        if (lastPointer.current && !astralHoverRegionContains(lastPointer.current, region.current)) setHovered(false);
        return;
      }
      conceal();
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; position(); });
    };
    position();
    // Observe anchors only. Measuring both candidate text widths must not
    // recursively trigger a resize from the hint itself.
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resize?.observe(trigger);
    if (status.current) resize?.observe(status.current);
    const privacy = header && typeof MutationObserver !== "undefined" ? new MutationObserver(schedule) : null;
    if (header) privacy?.observe(header, { subtree: true, childList: true, attributeFilter: ["data-floating", "style"] });
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing) setDismissed(true);
    };
    document.addEventListener("keydown", dismissOnEscape);
    viewport?.addEventListener("scroll", schedule);
    viewport?.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize?.disconnect();
      privacy?.disconnect();
      document.removeEventListener("keydown", dismissOnEscape);
      viewport?.removeEventListener("scroll", schedule);
      viewport?.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      conceal();
    };
  }, [open, status, toggle]);

  function updatePointer(x: number, y: number) {
    const point = { x, y };
    lastPointer.current = point;
    if (!enabled || !region.current || !astralHoverRegionContains(point, region.current)) setHovered(false);
  }

  useEffect(() => {
    if (!hovered || !enabled) return;
    const track = (event: PointerEvent) => {
      if (hoverPointer(event.pointerType)) updatePointer(event.clientX, event.clientY);
    };
    const clearHover = () => { lastPointer.current = null; setHovered(false); };
    const exitWindow = (event: PointerEvent) => { if (!event.relatedTarget) clearHover(); };
    document.addEventListener("pointermove", track, { passive: true });
    document.addEventListener("pointerout", exitWindow);
    document.addEventListener("pointercancel", clearHover);
    window.addEventListener("blur", clearHover);
    return () => {
      document.removeEventListener("pointermove", track);
      document.removeEventListener("pointerout", exitWindow);
      document.removeEventListener("pointercancel", clearHover);
      window.removeEventListener("blur", clearHover);
    };
  }, [enabled, hovered]);

  return {
    ref,
    focus(target: HTMLButtonElement) {
      setFocused(target.matches(":focus-visible"));
      setDismissed(false);
    },
    blur() { setFocused(false); },
    hover(pointerType: string, x: number, y: number) {
      if (!hoverPointer(pointerType)) return;
      lastPointer.current = { x, y };
      setHovered(true);
      setDismissed(false);
    },
    hold(pointerType: string, x: number, y: number) {
      if (!open || !hoverPointer(pointerType) || !region.current?.hint) return;
      lastPointer.current = { x, y };
      setHovered(true);
    },
    unhover(pointerType: string, x: number, y: number) {
      if (hoverPointer(pointerType)) updatePointer(x, y);
    },
    dismiss() {
      if (!open) return false;
      setDismissed(true);
      return true;
    },
  };
}
