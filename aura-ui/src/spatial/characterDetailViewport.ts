/** Shared crop for two static, independently verified portrait images. */
import type {CharacterAngleZoom} from "./singleCharacterArtifactReview";

export type DetailPoint=readonly [number,number];
export type CharacterDetailCrop=Readonly<{zoom:CharacterAngleZoom;center:DetailPoint}>;
export const CHARACTER_DETAIL_HOME:CharacterDetailCrop=Object.freeze({
  zoom:1,center:Object.freeze([50,50] as const),
});

function percent(value:number,fallback=50){
  return Number.isFinite(value)?Math.min(100,Math.max(0,value)):fallback;
}

export function detailFramePoint(
  viewport:Readonly<{left:number;top:number;width:number;height:number}>,
  client:DetailPoint,
):DetailPoint|null {
  const {left,top,width,height}=viewport;
  if(![left,top,width,height,...client].every(Number.isFinite)||width<=0||height<=0)return null;
  return [percent(100*(client[0]-left)/width),percent(100*(client[1]-top)/height)];
}

export function setDetailPosition(crop:CharacterDetailCrop,axis:0|1,value:number):CharacterDetailCrop {
  const center:DetailPoint=axis===0?[percent(value,crop.center[0]),crop.center[1]]:[crop.center[0],percent(value,crop.center[1])];
  return {zoom:crop.zoom,center};
}

export function zoomDetailAt(
  crop:CharacterDetailCrop,
  zoom:CharacterAngleZoom,
  anchor:DetailPoint=[50,50],
):CharacterDetailCrop {
  if(crop.zoom===zoom)return crop;
  if(zoom===1)return CHARACTER_DETAIL_HOME;
  const oldRange=1-1/crop.zoom,newRange=1-1/zoom;
  function preserve(axis:0|1){
    const viewportPoint=percent(anchor[axis]);
    return percent((oldRange*crop.center[axis]+viewportPoint*(1/crop.zoom-1/zoom))/newRange);
  }
  return {zoom,center:[preserve(0),preserve(1)]};
}

export function panDetailBy(crop:CharacterDetailCrop,start:DetailPoint,end:DetailPoint):CharacterDetailCrop {
  if(crop.zoom===1||![...start,...end].every(Number.isFinite))return crop;
  const range=crop.zoom-1;
  return {zoom:crop.zoom,center:[
    percent(crop.center[0]-(end[0]-start[0])/range),
    percent(crop.center[1]-(end[1]-start[1])/range),
  ]};
}
