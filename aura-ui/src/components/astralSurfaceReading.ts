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

export function readSurfaceGallery(gallery:HTMLDivElement,key:string) {
  const panel=gallery.closest<HTMLDivElement>(".crest-links");
  const window=gallery.ownerDocument.defaultView;
  if (!panel||!window) return false;
  const view=window.visualViewport;
  const scrollport=panel.getBoundingClientRect();
  const region=gallery.getBoundingClientRect();
  const scrollStyle=window.getComputedStyle(panel);
  const visualTop=view?.offsetTop??0;
  const visualBottom=visualTop+(view?.height??window.innerHeight);
  const top=Math.max(visualTop,scrollport.top+(Number.parseFloat(scrollStyle.scrollPaddingBlockStart)||0))+4;
  const bottom=Math.min(visualBottom,scrollport.bottom-(Number.parseFloat(scrollStyle.scrollPaddingBlockEnd)||0))-4;
  if (bottom<=top) return false;
  if (key==="entering" && region.top>=top && region.bottom<=bottom) return false;
  const next=surfaceReadingOffset(key==="entering"?"Home":key,{
    scrollTop:panel.scrollTop,contentHeight:panel.scrollHeight,viewportHeight:panel.clientHeight,
    laneTop:top,laneBottom:bottom,itemTop:region.top,itemBottom:region.bottom,
    lineHeight:Number.parseFloat(window.getComputedStyle(gallery).lineHeight),
  });
  if (next===null) return false;
  panel.scrollTop=next;
  return true;
}
