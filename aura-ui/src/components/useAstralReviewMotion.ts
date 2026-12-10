import { useEffect, useRef, useState, type RefObject } from "react";
import type { AstralReviewLayout } from "./astralAppearanceReviewState";
import { positionReviewMotion } from "./astralReviewMotionVisibility";
import { isAstralDemoVisible } from "./astralDemoVisibility";
import { createReviewMotionPainter, type AstralReviewMotionSource } from "./astralReviewMotionRenderer";
import { createReviewMotionClock, REVIEW_MOTION_END } from "./astralReviewMotionState";

type MotionReport = "inactive" | "ready" | "playing" | "paused" | "complete" | "clipped" | "fallback";
type MotionRuntime={seek:(ms:number)=>void;play:(actions:HTMLElement)=>void;stop:()=>void};

export function useAstralReviewMotion({
  gallery, layout, active, canDraw, current, staged,
}:{
  gallery:RefObject<HTMLDivElement>;
  layout:AstralReviewLayout;
  active:boolean;
  canDraw:boolean;
  current:AstralReviewMotionSource;
  staged:AstralReviewMotionSource;
}){
  const runtime=useRef<MotionRuntime|null>(null);
  const position=useRef(0);
  const needsReset=useRef("");
  const [report,setReport]=useState<MotionReport>("inactive");
  const [millis,setMillis]=useState(0);
  const currentKey=[current.mode,current.shape,current.appearance,current.profile].join("/");
  const stagedKey=[staged.mode,staged.shape,staged.appearance,staged.profile].join("/");

  useEffect(()=>{
    const root=gallery.current;
    const key=currentKey+":"+stagedKey;
    if(key!==needsReset.current){
      position.current=0;
      needsReset.current=key;
      setMillis(0);
    }
    if(!active||!canDraw||!root){
      position.current=0;
      setMillis(0);
      setReport("inactive");
      return;
    }
    const panel=root.closest(".crest-links");
    const viewport=window.visualViewport;
    let playing=false;
    let actions:HTMLElement|null=null;
    let disposed=false;
    const paints=Array.from(root.querySelectorAll<HTMLCanvasElement>("canvas[data-review-motion]")).flatMap(node=>{
      const plate=node.parentElement;
      return plate?[{
        node,plate,source:node.dataset.reviewMotion==="current"?current:staged,
        painter:null as ReturnType<typeof createReviewMotionPainter>|null,
      }]:[];
    });
    function canPlay(reveal=false){
      return actions!==null&&positionReviewMotion(paints.map(({plate})=>plate),actions,reveal);
    }
    function syncSurfaces(){
      for(const entry of paints){
        const eligible=!document.hidden&&isAstralDemoVisible(entry.plate);
        if(eligible&&!entry.painter){
          entry.painter=createReviewMotionPainter(entry.node,entry.source,refresh);
        }else if(!eligible&&entry.painter){
          entry.painter.dispose();
          entry.painter=null;
        }
      }
    }
    function paint(ms:number,previewOnly=false){
      position.current=ms;
      if(document.hidden||!paints.length)return false;
      // Playback requires every displayed specimen. Manual selection can be
      // retained without a painter until a clipped plate comes back in view.
      for(const {painter} of paints){
        if(!painter){if(!previewOnly)return false;continue;}
        if(!painter.paint(ms))return false;
      }
      return true;
    }
    function finish(next:MotionReport){
      playing=false;
      setMillis(Math.round(position.current));
      setReport(next);
    }
    const clock=createReviewMotionClock({
      enqueue:requestAnimationFrame.bind(window),remove:cancelAnimationFrame.bind(window),
    },()=>playing&&!document.hidden,paint,finish);
    function refresh(){
      if(disposed)return;
      if(playing&&(document.hidden||!canPlay())){
        clock.stop();
        finish(document.hidden?"paused":"clipped");
      }
      syncSurfaces();
      if(!playing&&!document.hidden&&paints.some(entry=>entry.painter)&&paint(position.current,true)){
        setReport(previous=>previous==="fallback"?"paused":previous);
      }
    }
    runtime.current={
      seek(ms){
        clock.stop();
        position.current=ms;
        syncSurfaces();
        if(!document.hidden&&paints.length&&paint(ms,true))finish("paused");
        else finish("fallback");
      },
      play(row){
        if(playing)return;
        actions=row;
        if(!canPlay(true)){finish("clipped");return;}
        syncSurfaces();
        if(!paint(0)){finish("fallback");return;}
        playing=true;
        setReport("playing");
        setMillis(0);
        clock.play();
      },
      stop(){
        clock.stop();
        finish(position.current>=REVIEW_MOTION_END?"complete":"paused");
      },
    };
    const geometry=typeof ResizeObserver==="undefined"?null:new ResizeObserver(refresh);
    // Keep the native visibility observer small: plates only, one shared
    // observer. Position-only layout shifts may clip a plate without a
    // scroll, window resize or a change to the plate's dimensions.
    const intersection=typeof IntersectionObserver==="undefined"?null
      :new IntersectionObserver(refresh,{root:panel,threshold:[0,.5,1]});
    if(panel)geometry?.observe(panel);
    for(const {plate} of paints){
      geometry?.observe(plate);
      intersection?.observe(plate);
    }
    setMillis(Math.round(position.current));
    setReport("ready");
    refresh();
    panel?.addEventListener("scroll",refresh,{passive:true});
    viewport?.addEventListener("scroll",refresh);
    viewport?.addEventListener("resize",refresh);
    window.addEventListener("resize",refresh,{passive:true});
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      disposed=true;
      clock.stop();
      runtime.current=null;
      geometry?.disconnect();
      intersection?.disconnect();
      for(const {painter} of paints)painter?.dispose();
      panel?.removeEventListener("scroll",refresh);
      viewport?.removeEventListener("scroll",refresh);
      viewport?.removeEventListener("resize",refresh);
      window.removeEventListener("resize",refresh);
      document.removeEventListener("visibilitychange",refresh);
    };
    // Source objects carry no identity; compare the exact paint dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[gallery,layout,active,canDraw,currentKey,stagedKey]);

  return {report,millis,seek:(ms:number)=>runtime.current?.seek(ms),play:(actions:HTMLElement)=>runtime.current?.play(actions),stop:()=>runtime.current?.stop()};
}
