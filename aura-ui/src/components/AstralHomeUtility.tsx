import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "./astral-home-shell.css";
import { restoreAstralDisclosureFocus } from "./astralDisclosureFocus";
import { positionAstralUtility } from "./astralUtilityPlacement";
import { keepAstralWorkspaceFocus } from "./astralWorkspaceVisibility";

type Action=(opener:HTMLButtonElement)=>void;

export default function AstralHomeUtility({children}:{children:(choose:(action:Action)=>void)=>ReactNode}) {
  const identity=useId(), root=useRef<HTMLDivElement>(null), button=useRef<HTMLButtonElement>(null), panel=useRef<HTMLDivElement>(null);
  const closeControl=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false);
  const [unavailable,setUnavailable]=useState(false);
  function closeUtilities() {
    setOpen(false);
    restoreAstralDisclosureFocus(button.current);
  }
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
    const dashboard=anchor.closest(".astral-dashboard");
    const crest=dashboard?.querySelector(".crest-toggle");
    const header=anchor.closest(".astral-top");
    let last="", frame=0;
    const revealFocused=()=>{
      if (document.activeElement?.matches(":focus-visible")) keepAstralWorkspaceFocus(body);
    };
    const align=()=>{
      const site=anchor.getBoundingClientRect();
      const visualLeft=viewport?.offsetLeft??0, visualTop=viewport?.offsetTop??0;
      const privacy=header?.querySelector<HTMLButtonElement>(".astral-capture-stop");
      const frame={left:visualLeft, top:visualTop, right:visualLeft+(viewport?.width??window.innerWidth),
        bottom:visualTop+(viewport?.height??window.innerHeight)};
      const trigger=target.getBoundingClientRect();
      const privacyBounds=privacy?.getBoundingClientRect();
      const next=positionAstralUtility({
        viewport:frame, trigger, crest:crest?.getBoundingClientRect(), privacy:privacyBounds,
      });
      if (next.height < 1) {
        // At extreme zoom there may be room for Stop, but not for both Stop
        // and the tools trigger. Keep keyboard focus usable without panning
        // the live privacy control out of the viewport.
        if (body.contains(document.activeElement) || document.activeElement===target) {
          const centerVisible=(rect:DOMRect)=>{
            const x=(rect.left+rect.right)/2, y=(rect.top+rect.bottom)/2;
            return x>frame.left && x<frame.right && y>frame.top && y<frame.bottom;
          };
          if (!centerVisible(trigger) && privacyBounds && centerVisible(privacyBounds) && privacy && !privacy.disabled) {
            privacy.focus({preventScroll:true});
          } else if (document.activeElement!==target) {
            target.focus({preventScroll:true});
          }
        }
        setUnavailable(true);
        setOpen(false);
        return;
      }
      const placement=[next.left-site.left,next.top-site.top,next.width,next.height,next.placement].join(":");
      if (placement===last) return;
      last=placement;
      if (next.placement!=="overlay" && document.activeElement===closeControl.current) {
        // Rotation can put the opener back beside the menu. Don't drop a
        // keyboard user's focus when its temporary duplicate close disappears.
        restoreAstralDisclosureFocus(target);
      }
      body.dataset.utilityPlacement=next.placement;
      body.style.setProperty("--tool-left",next.left-site.left+"px");
      body.style.setProperty("--tool-top",next.top-site.top+"px");
      body.style.setProperty("--tool-width",next.width+"px");
      body.style.setProperty("--tool-height",next.height+"px");
      revealFocused();
    };
    const schedule=()=>{
      if (!frame) frame=requestAnimationFrame(()=>{frame=0;align();});
    };
    body.scrollTop=0;
    align();
    body.addEventListener("focusin",revealFocused);
    window.addEventListener("resize",schedule);
    window.addEventListener("scroll",schedule,{passive:true});
    viewport?.addEventListener("resize",schedule);
    viewport?.addEventListener("scroll",schedule);
    const geometry=typeof ResizeObserver==="undefined"?null:new ResizeObserver(schedule);
    geometry?.observe(target);
    if (crest) geometry?.observe(crest);
    if (header) geometry?.observe(header);
    // The persistent stop can resize as it moves from "hazırlanıyor" to
    // "açık", or move while visibility stays floating. Never let a stale
    // rect reserve the wrong column or let utility styles trigger themselves.
    let observedStop:Element|null=null;
    const syncStop=()=>{
      const stop=header?.querySelector(".astral-capture-stop")??null;
      if (stop===observedStop) return;
      if (observedStop) geometry?.unobserve(observedStop);
      observedStop=stop;
      if (stop) geometry?.observe(stop);
    };
    syncStop();
    const capture=header&&typeof MutationObserver!=="undefined"?new MutationObserver(records=>{
      syncStop();
      if (records.some(record=>record.type==="childList"||record.target instanceof Element
        && record.target.matches(".astral-capture-anchor,.astral-capture-stop"))) schedule();
    }):null;
    if (header) capture?.observe(header,{subtree:true,childList:true,attributeFilter:["data-floating","style"]});
    return ()=>{
      if (frame) cancelAnimationFrame(frame);
      capture?.disconnect();
      geometry?.disconnect();
      body.removeEventListener("focusin",revealFocused);
      window.removeEventListener("resize",schedule);
      window.removeEventListener("scroll",schedule);
      viewport?.removeEventListener("resize",schedule);
      viewport?.removeEventListener("scroll",schedule);
      delete body.dataset.utilityPlacement;
    };
  },[open]);
  return <div ref={root} className="astral-utilities" onBlur={event=>{
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event=>{
    if (!open||event.key!=="Escape"||event.nativeEvent.isComposing) return;
    event.preventDefault(); event.stopPropagation();
    closeUtilities();
  }}>
    <button ref={button} className="astral-pill astral-home-utility-toggle" type="button" aria-expanded={open} aria-controls={identity}
      aria-describedby={unavailable?identity+"-fit":undefined}
      onClick={()=>{setUnavailable(false);setOpen(current=>!current);}}>
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 4h10M3 8h10M3 12h10M6 2v4m4 0v4m-3 0v4"/></svg>Ayarlar ve araçlar
    </button>
    <span id={identity+"-fit"} className="sr-only" role="status">{unavailable?"Ayarları açmak için görünümü küçültüp tekrar dene.":""}</span>
    <div ref={panel} id={identity} className="astral-utility-links astral-home-utility" hidden={!open} role="group" aria-label="AURA ayarları ve araçları">
      {open&&<>
        {children(action=>{
          const opener=button.current;
          if (!opener) return;
          setOpen(false); action(opener);
        })}
        <button ref={closeControl} type="button" className="astral-pill astral-utility-close"
          aria-label="Araçları kapat" onClick={closeUtilities}>×</button>
      </>}
    </div>
  </div>;
}
