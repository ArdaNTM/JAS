import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "./astral-home-shell.css";
import { restoreAstralDisclosureFocus } from "./astralDisclosureFocus";

type Action=(opener:HTMLButtonElement)=>void;

export default function AstralHomeUtility({children}:{children:(choose:(action:Action)=>void)=>ReactNode}) {
  const identity=useId(), root=useRef<HTMLDivElement>(null), button=useRef<HTMLButtonElement>(null), panel=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    if (!open) return;
    const outside=(event:PointerEvent)=>{
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown",outside);
    return ()=>document.removeEventListener("pointerdown",outside);
  },[open]);
  useLayoutEffect(()=>{
    const anchor=root.current, target=button.current, body=panel.current;
    if (!open||!anchor||!target||!body) return;
    const viewport=window.visualViewport;
    const crest=anchor.closest(".astral-dashboard")?.querySelector(".crest-toggle");
    const align=()=>{
      const shot=target.getBoundingClientRect(), site=anchor.getBoundingClientRect();
      const visualLeft=viewport?.offsetLeft??0, visualTop=viewport?.offsetTop??0;
      const visualWidth=viewport?.width??window.innerWidth, visualHeight=viewport?.height??window.innerHeight;
      const frameLeft=visualLeft+8, frameRight=visualLeft+visualWidth-8;
      const top=shot.bottom+6;
      let width=Math.min(270,Math.max(1,frameRight-frameLeft));
      let left=Math.max(frameLeft,Math.min(shot.right-width,frameRight-width));
      let limit=visualTop+visualHeight-8;
      const centerpiece=crest?.getBoundingClientRect();
      if (centerpiece && centerpiece.bottom>top && centerpiece.top<limit
        && centerpiece.left<left+width && centerpiece.right>left) {
        const toRight=frameRight-centerpiece.right-8;
        const toLeft=centerpiece.left-frameLeft-8;
        if (centerpiece.top-top<100 && Math.max(toRight,toLeft)>=150) {
          // A short landscape viewport can use the side of the crest instead
          // of overflowing it or hiding all meaningful settings in 50 pixels.
          const side=toRight>=150 && (toLeft<150 || shot.left>=centerpiece.left);
          width=Math.min(270,side?toRight:toLeft);
          left=side?frameRight-width:frameLeft;
        } else if (centerpiece.top-top>=46) {
          limit=Math.min(limit,centerpiece.top-5);
        }
      }
      body.style.setProperty("--tool-left",left-site.left+"px");
      body.style.setProperty("--tool-width",width+"px");
      body.style.setProperty("--tool-height",Math.max(50,limit-top)+"px");
    };
    align();
    window.addEventListener("resize",align);
    window.addEventListener("scroll",align,{passive:true});
    viewport?.addEventListener("resize",align);
    viewport?.addEventListener("scroll",align);
    const geometry=typeof ResizeObserver==="undefined"?null:new ResizeObserver(align);
    geometry?.observe(target);
    if (crest) geometry?.observe(crest);
    return ()=>{
      geometry?.disconnect();
      window.removeEventListener("resize",align);
      window.removeEventListener("scroll",align);
      viewport?.removeEventListener("resize",align);
      viewport?.removeEventListener("scroll",align);
    };
  },[open]);
  return <div ref={root} className="astral-utilities" onBlur={event=>{
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event=>{
    if (!open||event.key!=="Escape"||event.nativeEvent.isComposing) return;
    event.preventDefault(); event.stopPropagation();
    setOpen(false); restoreAstralDisclosureFocus(button.current);
  }}>
    <button ref={button} className="astral-pill astral-home-utility-toggle" type="button" aria-expanded={open} aria-controls={identity}
      onClick={()=>setOpen(current=>!current)}>
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 4h10M3 8h10M3 12h10M6 2v4m4 0v4m-3 0v4"/></svg>Ayarlar ve araçlar
    </button>
    <div ref={panel} id={identity} className="astral-utility-links astral-home-utility" hidden={!open} role="group" aria-label="AURA ayarları ve araçları">
      {open&&children(action=>{
        const opener=button.current;
        if (!opener) return;
        setOpen(false); action(opener);
      })}
    </div>
  </div>;
}
