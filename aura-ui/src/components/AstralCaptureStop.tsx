import { useEffect, useRef, useState } from "react";

/** One persistent button for keyboard and touch, mounted only during a live/starting session. */
export default function AstralCaptureStop({ active, onStop }: { active: boolean; onStop: () => void }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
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
  const label = active ? "Mikrofonu kapat" : "Başlatmayı iptal et";
  return <span ref={anchor} className="astral-capture-anchor" data-floating={floating}>
    <span className="astral-pill astral-capture-reservation" aria-hidden="true">{label}</span>
    <button ref={button} type="button" className="astral-pill astral-capture-stop" onClick={onStop}>{label}</button>
  </span>;
}
