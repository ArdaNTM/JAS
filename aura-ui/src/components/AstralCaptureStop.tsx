import { useEffect, useRef, useState } from "react";

/** One persistent button for keyboard and touch, mounted only during a live/starting session. */
export default function AstralCaptureStop({ active, onStop }: { active: boolean; onStop: () => void }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    const element = anchor.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const visibleThreshold = .98;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setFloating(entry.intersectionRatio < visibleThreshold);
    }, { threshold: visibleThreshold });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const label = active ? "Mikrofonu kapat" : "Başlatmayı iptal et";
  return <span ref={anchor} className="astral-capture-anchor" data-floating={floating}>
    <span className="astral-pill astral-capture-reservation" aria-hidden="true">{label}</span>
    <button type="button" className="astral-pill astral-capture-stop" onClick={onStop}>{label}</button>
  </span>;
}
