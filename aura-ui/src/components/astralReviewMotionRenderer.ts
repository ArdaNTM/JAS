import { createAstralCanvasRenderer } from "./astralCanvasRenderer";
import { observeAstralCanvas } from "./astralCanvasSurface";
import type { AstralAppearanceId } from "./astralAppearance";
import type { CrestShape } from "./astralCrestDesign";
import { drawAstralDial } from "./astralDialCanvas.ts";
import type { AstralMotionId } from "./astralMotion";
import type { AstralSignalMode } from "./astralSignals";
import { reviewMotionFrame } from "./astralReviewMotionState";

export type AstralReviewMotionSource=Readonly<{
  mode:AstralSignalMode;
  profile:AstralMotionId;
  shape:CrestShape;
  appearance:AstralAppearanceId;
}>;

/**
 * A wash of SVG remains until the same renderer as the live instrument has
 * produced a complete frame. This renderer has no audio or model dependency.
 */
export function createReviewMotionPainter(node:HTMLCanvasElement,source:AstralReviewMotionSource,changed:()=>void){
  let lastClock:number|null=null;
  const host=node.parentElement;
  const renderer=createAstralCanvasRenderer({
    acquire:()=>node.getContext("2d"),
    isLost:context=>context.isContextLost?.()??false,
    invalidateBacking:()=>surface.invalidateBacking(),
    onReadyChange:ready=>{if(host)host.dataset.reviewMotionReady=String(ready);},
  });
  const surface=observeAstralCanvas(node,reason=>{
    lastClock=null;
    if(reason==="backing")renderer.backingChanged();
    changed();
  });
  function lost(){lastClock=null;renderer.contextLost();changed();}
  function restored(){lastClock=null;renderer.contextRestored();changed();}
  node.addEventListener("contextlost",lost);
  node.addEventListener("contextrestored",restored);
  return {
    paint(millis:number){
      if(!surface.hasDrawableSize()||!renderer.acquire())return false;
      const frame=reviewMotionFrame(source.profile,source.mode,millis);
      if(lastClock===frame.clock)return true;
      const complete=renderer.paint(context=>{
        const width=surface.prepare(context);
        if(!width)return false;
        drawAstralDial(context,{
          width,mode:source.mode,elapsed:frame.clock,stationary:frame.stationary,energy:0,spectrum:null,
          shape:source.shape,appearance:source.appearance,
        });
        return true;
      });
      if(complete){
        lastClock=frame.clock;
      }
      return complete;
    },
    dispose(){
      surface.disconnect();
      node.removeEventListener("contextlost",lost);
      node.removeEventListener("contextrestored",restored);
      if(host)delete host.dataset.reviewMotionReady;
      // A CSS-hidden canvas still holds its old RGBA backing. Clear the
      // intrinsic dimensions only after observers have disconnected, so
      // retirement cannot itself queue another paint.
      node.width=0;
      node.height=0;
    },
  };
}
