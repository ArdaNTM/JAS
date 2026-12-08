type ViewAxis = { start:number; length:number };

export function astralFocusOutsideAxis(start:number,end:number,viewport:ViewAxis) {
  const edge=viewport.start+viewport.length;
  if (end-start>viewport.length) {
    const center=(start+end)/2;
    return center<viewport.start+1 || center>edge-1;
  }
  return start<viewport.start-1 || end>edge+1;
}

/** Deliberate dismissals return focus without panning unless the trigger is clipped. */
export function restoreAstralDisclosureFocus(element: HTMLElement | null, alignment: "nearest" | "center-clipped" = "nearest") {
  if (!element?.isConnected || !element.getClientRects().length
      || element.matches(":disabled,[aria-disabled='true']")
      || element.closest("[hidden],[inert],[aria-hidden='true']")) return;
  const document=element.ownerDocument;
  const viewport=document.defaultView?.visualViewport;
  const left=viewport?.offsetLeft??0, top=viewport?.offsetTop??0;
  const width=viewport?.width??document.documentElement.clientWidth;
  const height=viewport?.height??document.documentElement.clientHeight;
  const box=element.getBoundingClientRect();
  const clippedX=astralFocusOutsideAxis(box.left,box.right,{start:left,length:width});
  const clippedY=astralFocusOutsideAxis(box.top,box.bottom,{start:top,length:height});
  element.focus({preventScroll:true});
  if ((clippedX || clippedY) && document.activeElement===element) {
    element.scrollIntoView({
      block:box.height>height || (alignment==="center-clipped" && clippedY)?"center":"nearest",
      inline:box.width>width || (alignment==="center-clipped" && clippedX)?"center":"nearest",
      behavior:"instant",
    });
  }
}
