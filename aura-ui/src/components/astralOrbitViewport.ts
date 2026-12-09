type OrbitBounds = Readonly<{left:number; top:number; right:number; bottom:number}>;
type VisibleWindow = Readonly<{offsetLeft:number; offsetTop:number; width:number; height:number}>;

/** IntersectionObserver omits viewport scaling and its visual pan offset. */
export function intersectsAstralViewport(bounds:OrbitBounds, viewport:VisibleWindow) {
  const values=[bounds.left,bounds.top,bounds.right,bounds.bottom,
    viewport.offsetLeft,viewport.offsetTop,viewport.width,viewport.height];
  if (!values.every(Number.isFinite) || viewport.width<=0 || viewport.height<=0
    || bounds.right<=bounds.left || bounds.bottom<=bounds.top) return false;
  return bounds.right>viewport.offsetLeft && bounds.left<viewport.offsetLeft+viewport.width
    && bounds.bottom>viewport.offsetTop && bounds.top<viewport.offsetTop+viewport.height;
}
