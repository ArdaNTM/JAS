import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { positionAstralCrestHint } from "./astralCrestHintPosition";
import { positionAstralInline, reserveAstralPrivacyClearance } from "./astralDisclosurePosition";

const useClientLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;

export function useAstralCrestHint(
  toggle: RefObject<HTMLButtonElement | null>,
  status: RefObject<HTMLDivElement | null>,
  enabled: boolean,
) {
  const ref = useRef<HTMLSpanElement>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = enabled && !dismissed && (hovered || focused);

  useClientLayoutEffect(() => {
    const trigger = toggle.current, element = ref.current;
    if (!trigger || !element || !open) return;
    const viewport = window.visualViewport;
    const header = trigger.closest(".astral-dashboard")?.querySelector(".astral-top");
    let frame = 0;
    const position = () => {
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const viewportHeight = viewport?.height ?? window.innerHeight;
      if (viewportWidth < 32 || viewportHeight < 28) {
        delete element.dataset.hintReady;
        return;
      }
      const anchor = trigger.getBoundingClientRect();
      if (anchor.right < viewportLeft || anchor.left > viewportLeft + viewportWidth
        || anchor.bottom < viewportTop || anchor.top > viewportTop + viewportHeight) {
        delete element.dataset.hintReady;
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
        element.style.setProperty("--crest-hint-left", left - anchor.left + "px");
        element.style.setProperty("--crest-hint-top", top - anchor.top + "px");
        element.dataset.hintReady = "true";
        return;
      }
      delete element.dataset.hintReady;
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
      delete element.dataset.hintReady;
    };
  }, [open, status, toggle]);

  return {
    ref,
    focus(target: HTMLButtonElement) {
      setFocused(target.matches(":focus-visible"));
      setDismissed(false);
    },
    blur() { setFocused(false); },
    hover(pointerType: string) {
      if (pointerType !== "mouse" && pointerType !== "pen") return;
      setHovered(true);
      setDismissed(false);
    },
    unhover() { setHovered(false); },
    dismiss() {
      if (!open) return false;
      setDismissed(true);
      return true;
    },
  };
}
