type ReadingGeometry = {
  scrollTop:number;
  contentHeight:number;
  viewportHeight:number;
  laneTop:number;
  laneBottom:number;
  itemTop:number;
  itemBottom:number;
  lineHeight:number;
};

/** A read-only region owns navigation only inside its two material examples. */
export function surfaceReadingOffset(key:string, geometry:ReadingGeometry):number|null {
  const { scrollTop,contentHeight,viewportHeight,laneTop,laneBottom,itemTop,itemBottom,lineHeight }=geometry;
  const laneHeight=laneBottom-laneTop;
  const line=Number.isFinite(lineHeight)&&lineHeight>0?lineHeight:18;
  const page=Math.max(line,laneHeight-line);
  const clamp=(y:number)=>Math.max(0,Math.min(y,Math.max(0,contentHeight-viewportHeight)));
  const start=clamp(scrollTop + itemTop-laneTop);
  const end=Math.max(start,clamp(scrollTop + itemBottom-laneBottom));
  const inside=(y:number)=>Math.min(end,Math.max(start,y));
  switch(key) {
    case "Home": return start;
    case "End": return end;
    case "ArrowUp": return Math.min(scrollTop,inside(scrollTop-line));
    case "ArrowDown": return Math.max(scrollTop,inside(scrollTop+line));
    case "PageUp": return Math.min(scrollTop,inside(scrollTop-page));
    case "PageDown": return Math.max(scrollTop,inside(scrollTop+page));
    default: return null;
  }
}

type ReadingEdge = "Home" | "End";
const readingEdges = new WeakMap<Element, ReadingEdge | null>();

function galleryGeometry(gallery: HTMLDivElement) {
  const panel=gallery.closest<HTMLDivElement>(".crest-links");
  const window=gallery.ownerDocument.defaultView;
  if (!panel||!window) return null;
  const view=window.visualViewport;
  const scrollport=panel.getBoundingClientRect();
  const region=gallery.getBoundingClientRect();
  const scrollStyle=window.getComputedStyle(panel);
  const visualTop=view?.offsetTop??0;
  const visualBottom=visualTop+(view?.height??window.innerHeight);
  const top=Math.max(visualTop,scrollport.top+(Number.parseFloat(scrollStyle.scrollPaddingBlockStart)||0))+4;
  const bottom=Math.min(visualBottom,scrollport.bottom-(Number.parseFloat(scrollStyle.scrollPaddingBlockEnd)||0))-4;
  if (bottom<=top) return null;
  return { panel, top, bottom, region, geometry: {
    scrollTop:panel.scrollTop,contentHeight:panel.scrollHeight,viewportHeight:panel.clientHeight,
    laneTop:top,laneBottom:bottom,itemTop:region.top,itemBottom:region.bottom,
    lineHeight:Number.parseFloat(window.getComputedStyle(gallery).lineHeight),
  }};
}

export function readSurfaceGallery(gallery:HTMLDivElement,key:string) {
  const lane=galleryGeometry(gallery);
  if (!lane) return false;
  if (key==="entering" && lane.region.top>=lane.top && lane.region.bottom<=lane.bottom) {
    readingEdges.set(gallery,null);
    return false;
  }
  const action=key==="entering"?"Home":key;
  const next=surfaceReadingOffset(action,lane.geometry);
  if (next===null) return false;
  readingEdges.set(gallery,action==="Home"||action==="End"?action:null);
  lane.panel.scrollTop=next;
  return true;
}

/** Geometry changes retain the reader's explicit edge, not the top of a tall focused element. */
export function preserveAstralGalleryReading(panel: HTMLDivElement) {
  const gallery=panel.ownerDocument.activeElement;
  if (!(gallery instanceof HTMLDivElement)||!readingEdges.has(gallery)) return false;
  const lane=galleryGeometry(gallery);
  if (!lane||lane.panel!==panel) return false;
  const edge=readingEdges.get(gallery);
  if (!edge) return lane.region.bottom>lane.top&&lane.region.top<lane.bottom;
  const next=surfaceReadingOffset(edge,lane.geometry);
  if (next===null) return false;
  lane.panel.scrollTop=next;
  return true;
}

export function releaseAstralGalleryEdge(target: EventTarget | null) {
  if (target instanceof Element&&readingEdges.has(target)) readingEdges.set(target,null);
}
