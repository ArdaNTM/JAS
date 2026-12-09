import { intersectsAstralViewport } from "./astralOrbitViewport.ts";

export const ASTRAL_DRIFT={
  fromX:-10, fromY:20, toX:24, toY:-35, pointDiameter:3,
  // Keep the entire halo and future animation path eligible to be seen.
  halo:18,
} as const;

export const astralStarPositions=Array.from({length:24},(_,index)=>({
  x:(index*37+11)%97, y:(index*23+7)%91,
}));

type Sky=Readonly<{left:number;top:number;width:number;height:number}>;
type Viewport=Parameters<typeof intersectsAstralViewport>[1];

export function astralStarCanEnterViewport(
  sky:Sky, position:{x:number;y:number}, viewport:Viewport,
) {
  const x=sky.left+sky.width*position.x/100, y=sky.top+sky.height*position.y/100;
  const {fromX,fromY,toX,toY,pointDiameter,halo}=ASTRAL_DRIFT;
  return intersectsAstralViewport({
    left:x+Math.min(fromX,toX)-halo, right:x+Math.max(fromX,toX)+pointDiameter+halo,
    top:y+Math.min(fromY,toY)-halo, bottom:y+Math.max(fromY,toY)+pointDiameter+halo,
  },viewport);
}
