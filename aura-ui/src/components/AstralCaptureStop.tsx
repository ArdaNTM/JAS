import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { canRestoreCaptureFocus } from "./astralCaptureReturnFocus.ts";

/** One persistent button for keyboard and touch, mounted only during a live/starting session. */
export default function AstralCaptureStop({ active, onStop, label, status, announce = true }: { active: boolean; onStop: () => void; label: string; status: string; announce?: boolean }) {
  const identity = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    const element = anchor.current;
    const control = button.current;
    const viewport = window.visualViewport;
    if (!element || !control) return;
    let layoutVisible = true;
    const update = () => {
      if (!viewport) { setFloating(!layoutVisible); return; }
      const { offsetLeft: left, offsetTop: top, width, height } = viewport;
      const rect = element.getBoundingClientRect();
      // IntersectionObserver's layout root can still include a control clipped by pinch zoom.
      const visualVisible = rect.left >= left - 1 && rect.right <= left + width + 1
        && rect.top >= top - 1 && rect.bottom <= top + height + 1;
      const right = Math.max(0, document.documentElement.clientWidth - left - width);
      control.style.setProperty("--astral-stop-visual-top", top + "px");
      control.style.setProperty("--astral-stop-visual-right", right + "px");
      control.style.setProperty("--astral-stop-visual-width", width + "px");
      setFloating(!layoutVisible || !visualVisible);
    };
    const visibleThreshold = .98;
    const observer = typeof IntersectionObserver === "undefined" ? undefined
      : new IntersectionObserver(([entry]) => {
        if (!entry) return;
        layoutVisible = entry.intersectionRatio >= visibleThreshold;
        update();
      }, { threshold: visibleThreshold });
    const onPageScroll = () => { if (viewport && (viewport.scale > 1 || viewport.offsetTop > 0)) update(); };
    observer?.observe(element);
    update();
    window.addEventListener("scroll", onPageScroll, { passive: true });
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", onPageScroll);
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
    };
  }, []);
  function stop(event: MouseEvent<HTMLButtonElement>) {
    const where = event.currentTarget.ownerDocument;
    const modal = where.querySelector("dialog[open]");
    const host = event.currentTarget.closest("dialog[open]");
    const source = previous.current;
    const restore = event.isTrusted && where.activeElement === event.currentTarget && host === modal;
    onStop();
    if (!restore || where.querySelector("dialog[open]") !== modal
      || (where.activeElement !== event.currentTarget && where.activeElement !== where.body)) return;
    const viewport = where.defaultView?.visualViewport;
    const bounds = {
      left: viewport?.offsetLeft ?? 0, top: viewport?.offsetTop ?? 0,
      width: viewport?.width ?? where.documentElement.clientWidth,
      height: viewport?.height ?? where.documentElement.clientHeight,
    };
    if (canRestoreCaptureFocus(source, bounds, host)) source?.focus({ preventScroll: true });
    else if (host) {
      // The former source may be in a different tab or above a pinched screen.
      const fallback = host.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (canRestoreCaptureFocus(fallback, bounds, host)) fallback?.focus({ preventScroll: true });
    }
  }
  return <span ref={anchor} className="astral-capture-anchor" data-floating={floating} data-capture-active={active}>
    <span className="astral-pill astral-capture-reservation" aria-hidden="true">
      <span className="astral-capture-indicator">{status}</span><span>{label}</span>
    </span>
    <button ref={button} type="button" className="astral-pill astral-capture-stop" aria-label={label} aria-describedby={identity}
      onFocus={event => { previous.current = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null; }}
      onClick={stop}>
      <span id={identity} className="astral-capture-indicator" role="status" aria-live={announce ? undefined : "off"}>{status}</span><span>{label}</span>
    </button>
  </span>;
}
