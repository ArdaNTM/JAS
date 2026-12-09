import { memo, useEffect, useRef, type CSSProperties } from "react";
import { ASTRAL_DRIFT, astralStarCanEnterViewport, astralStarPositions } from "./astralAtmosphereVisibility";
import { intersectsAstralViewport } from "./astralOrbitViewport";

const driftStyle={
  "--astral-drift-from-x":`${ASTRAL_DRIFT.fromX}px`, "--astral-drift-from-y":`${ASTRAL_DRIFT.fromY}px`,
  "--astral-drift-to-x":`${ASTRAL_DRIFT.toX}px`, "--astral-drift-to-y":`${ASTRAL_DRIFT.toY}px`,
  "--astral-drift-point":`${ASTRAL_DRIFT.pointDiameter}px`,
} as CSSProperties;

/** Decorative astrolabe: no simulated metrics or fabricated system telemetry. */
export default memo(function AstralAtmosphere({ paused }: { paused: boolean }) {
  const skyRef=useRef<HTMLDivElement>(null);
  const orbitRef=useRef<SVGSVGElement>(null);

  useEffect(()=>{
    const sky=skyRef.current, orbit=orbitRef.current;
    if (!sky || !orbit || paused) return;
    const window=sky.ownerDocument.defaultView;
    if (!window) return;
    const viewport=window.visualViewport;
    const document=sky.ownerDocument;
    const points=Array.from(sky.querySelectorAll<HTMLElement>(".astral-particles i"));
    let pending=0;
    const clip=(element:HTMLElement|SVGSVGElement, hidden:boolean)=>{
      if (hidden) {
        if (!element.hasAttribute("data-astral-actually-clipped")) element.setAttribute("data-astral-actually-clipped","");
      } else element.removeAttribute("data-astral-actually-clipped");
    };
    const measure=()=>{
      pending=0;
      if (document.hidden) return;
      const view=viewport??{offsetLeft:0,offsetTop:0,width:window.innerWidth,height:window.innerHeight};
      // Read the two stable boxes before writing animation state. A star is
      // eligible if any part of its *entire* path and halo can ever be seen.
      const bounds=sky.getBoundingClientRect();
      const wholeOrbit=orbit.getBoundingClientRect();
      clip(orbit,!intersectsAstralViewport(wholeOrbit,view));
      for (const [index,point] of points.entries()) {
        clip(point,!astralStarCanEnterViewport(bounds,astralStarPositions[index],view));
      }
    };
    const schedule=()=>{
      if (!pending && !document.hidden) pending=window.requestAnimationFrame(measure);
    };
    const visibility=()=>{
      sky.toggleAttribute("data-astral-document-hidden",document.hidden);
      if (document.hidden && pending) {
        window.cancelAnimationFrame(pending);
        pending=0;
      }
      schedule();
    };
    const resize=typeof ResizeObserver==="undefined"?null:new ResizeObserver(schedule);
    resize?.observe(sky);
    window.addEventListener("scroll",schedule,{passive:true});
    window.addEventListener("resize",schedule,{passive:true});
    viewport?.addEventListener("scroll",schedule);
    viewport?.addEventListener("resize",schedule);
    document.addEventListener("visibilitychange",visibility);
    visibility();
    return ()=>{
      if (pending) window.cancelAnimationFrame(pending);
      resize?.disconnect();
      window.removeEventListener("scroll",schedule);
      window.removeEventListener("resize",schedule);
      viewport?.removeEventListener("scroll",schedule);
      viewport?.removeEventListener("resize",schedule);
      document.removeEventListener("visibilitychange",visibility);
    };
  },[paused]);

  return <div ref={skyRef} className="astral-atmosphere" data-paused={paused} aria-hidden="true" style={driftStyle}>
    <div className="astral-grid" />
    <svg ref={orbitRef} className="astral-astrolabe" viewBox="0 0 1000 1000" fill="none">
      <g className="astral-orbit-outer">
        {[460, 420, 365].map(r => <circle key={r} cx="500" cy="500" r={r} stroke="currentColor" strokeWidth="1" />)}
        {Array.from({ length: 72 }, (_, i) => <path key={i} d={i % 6 === 0 ? "M500 40V64" : "M500 40V49"} transform={`rotate(${i * 5} 500 500)`} stroke="currentColor" strokeWidth={i % 6 === 0 ? 2 : 1} />)}
        <path d="M500 40L960 500 500 960 40 500Z" stroke="currentColor" />
      </g>
      <g className="astral-orbit-inner" stroke="currentColor">
        <circle cx="500" cy="500" r="310" strokeDasharray="100 20 5 20" />
        <path d="M500 130L820 685H180Z M500 870L180 315H820Z" />
        <circle cx="500" cy="500" r="255" strokeDasharray="2 13" />
      </g>
    </svg>
    <div className="astral-particles">{astralStarPositions.map(({x,y}, i) => <i key={i} style={{ left:x + "%", top:y + "%", animationDelay: -(i % 13) + "s", animationDuration: (12 + i % 9) + "s" }} />)}</div>
    <div className="astral-corner top-left" /><div className="astral-corner top-right" />
    <div className="astral-corner bottom-left" /><div className="astral-corner bottom-right" />
  </div>;
});
