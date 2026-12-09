const boundedScale = (n: number) => Number.isFinite(n) ? Math.min(2,Math.max(1,n)) : 1;

export function astralCanvasMetrics(width: number, deviceScale: number) {
  if (!Number.isFinite(width) || width <= 0) return null;
  const pixels = Math.max(1,Math.round(width*boundedScale(deviceScale)));
  return { width, pixels, scale:pixels/width };
}

type ScaleEnvironment = {
  read:()=>number; isVisible:()=>boolean; onHint:(fn:()=>void)=>()=>void;
  setTimer:(fn:()=>void,delay:number)=>number; clearTimer:(id:number)=>void;
};

/** One passive visible-document monitor, shared across the live and sample canvases. */
export function createAstralScaleMonitor(env: ScaleEnvironment) {
  let effective = boundedScale(env.read());
  let interval: number | null = null;
  let removeHints: (()=>void) | null = null;
  const listeners = new Set<(value:number)=>void>();
  function stop() {
    if (interval !== null) env.clearTimer(interval);
    interval = null;
  }
  function read() {
    if (!env.isVisible()) { stop(); return; }
    const next=boundedScale(env.read());
    if (next !== effective) {
      effective=next;
      for (const listener of listeners) listener(next);
    }
    // Chromium can change DPR without firing resize or a resolution media event.
    if (listeners.size && interval === null) interval=env.setTimer(read,1000);
  }
  return {
    subscribe(listener:(value:number)=>void) {
      listeners.add(listener);
      if (listeners.size===1) removeHints=env.onHint(read);
      read();
      return () => {
        listeners.delete(listener);
        if (!listeners.size) { stop(); removeHints?.(); removeHints=null; }
      };
    },
  };
}

let sharedMonitor: ReturnType<typeof createAstralScaleMonitor> | undefined;
function monitor() {
  return sharedMonitor ??= createAstralScaleMonitor({
    read:()=>window.devicePixelRatio || 1,
    isVisible:()=>!document.hidden,
    onHint(check) {
      let query:MediaQueryList | undefined;
      const update=()=>{
        query?.removeEventListener("change",update);
        query=window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
        query.addEventListener("change",update);
        check();
      };
      update();
      window.addEventListener("resize",update,{passive:true});
      document.addEventListener("visibilitychange",update);
      return ()=>{
        query?.removeEventListener("change",update);
        window.removeEventListener("resize",update);
        document.removeEventListener("visibilitychange",update);
      };
    },
    setTimer:(listener,delay)=>window.setInterval(listener,delay),
    clearTimer:handle=>window.clearInterval(handle),
  });
}

type CanvasSurfaceChange = "geometry" | "backing";

export function observeAstralCanvas(element:HTMLCanvasElement, changed:(reason:CanvasSurfaceChange)=>void) {
  let width=element.getBoundingClientRect().width;
  let dpr=window.devicePixelRatio || 1;
  let desired=astralCanvasMetrics(width,dpr);
  let applied:typeof desired=null;
  let appliedContext:CanvasRenderingContext2D | null=null;
  let resetContextState=false;
  function refresh() {
    const next=astralCanvasMetrics(width,dpr);
    if (desired?.width===next?.width && desired?.pixels===next?.pixels) return;
    desired=next;
    changed("geometry");
  }
  const observer=new ResizeObserver(([entry])=>{
    if (entry) { width=entry.contentRect.width; refresh(); }
  });
  observer.observe(element);
  const invalidateBacking=()=>{ applied=null; appliedContext=null; resetContextState=true; };
  const backingObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
    // Assigning either intrinsic size resets the bitmap even if its value
    // remains unchanged or a batch ends at the original dimensions.
    invalidateBacking();
    changed("backing");
  });
  backingObserver?.observe(element,{attributes:true,attributeFilter:["width","height"]});
  const removeScale=monitor().subscribe(next=>{ dpr=next; refresh(); });
  return {
    hasDrawableSize:()=>desired!==null,
    invalidateBacking,
    prepare(context:CanvasRenderingContext2D) {
      if (!desired) return null;
      // Any observer records already queued are external resets. This paint
      // can recover them synchronously rather than queueing another frame.
      if (backingObserver?.takeRecords().length) invalidateBacking();
      const mismatched=element.width!==desired.pixels || element.height!==desired.pixels;
      if (mismatched || resetContextState || appliedContext!==context || applied?.width!==desired.width || applied.pixels!==desired.pixels) {
        // Reassigning even an unchanged width clears a partially failed
        // draw's transform, alpha and save/restore stack before recovery.
        try {
          if (resetContextState || element.width!==desired.pixels) element.width=desired.pixels;
          if (element.height!==desired.pixels) element.height=desired.pixels;
        } finally {
          // Only intrinsic writes made inside this synchronous block are
          // ours. Never turn them into another recovery draw.
          backingObserver?.takeRecords();
        }
        context.setTransform(desired.scale,0,0,desired.scale,0,0);
        applied=desired;
        appliedContext=context;
        resetContextState=false;
      }
      return desired.width;
    },
    disconnect() { observer.disconnect(); backingObserver?.disconnect(); removeScale(); },
  };
}
