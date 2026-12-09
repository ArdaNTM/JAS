import type { MouthPixel, RgbPose, RgbProof, RgbRegions } from "./storyPortraitMouthRgb";

export const MOUTH_MARKS_FILENAME="agiz-isaret-secimi.json";
export const MOUTH_MARKS_MAX=6;
const RADIUS=4;
const SHA=/^[a-f0-9]{64}(?![\s\S])/u;

export const MOUTH_MARK_TOPICS=[
  ["genel","Genel inceleme"],
  ["kenar","Dudak kenarı"],
  ["kapanis","Dudak kapanışı"],
  ["golge","Gölge"],
  ["malzeme","Malzeme"],
] as const;

export type MouthMarkTopic=typeof MOUTH_MARK_TOPICS[number][0];
export type MouthMark=Readonly<{pose:RgbPose["id"];topic:MouthMarkTopic;pixel:MouthPixel}>;

export function isMouthMarkTopic(value:string):value is MouthMarkTopic {
  return MOUTH_MARK_TOPICS.some(([key])=>key===value);
}

export function acceptsMouthMarkPosition(focus:RgbRegions["focus"],[x,y]:MouthPixel) {
  const width=focus[2]-focus[0], height=focus[3]-focus[1];
  return Number.isInteger(x)&&Number.isInteger(y)&&x>=RADIUS&&y>=RADIUS&&x<width-RADIUS&&y<height-RADIUS;
}

export function sameMouthMarkPoint(before:Pick<MouthMark,"pose"|"pixel">,after:Pick<MouthMark,"pose"|"pixel">) {
  return before.pose===after.pose&&before.pixel[0]===after.pixel[0]&&before.pixel[1]===after.pixel[1];
}

export function canAddMouthMark(current:readonly MouthMark[], point:Pick<MouthMark,"pose"|"pixel">) {
  if(current.some(prior=>sameMouthMarkPoint(prior,point)))return "duplicate";
  return current.length>=MOUTH_MARKS_MAX?"limit":"ok";
}

/** Pure, minimal native selection input. Never contains source PNG pixels, paths, or free-form notes. */
export function encodeMouthMarks(proof:RgbProof, marks:readonly MouthMark[]) {
  if(!SHA.test(proof.manifestSha256)||!proof.actor||!marks.length||marks.length>MOUTH_MARKS_MAX){
    throw Error("Onaylı görüntü raporu ve bir ila altı işaret gerekli.");
  }
  const seen=new Set<string>();
  const entries=marks.map(({pose,topic,pixel})=>{
    if(!proof.poses.some(item=>item.id===pose)||!isMouthMarkTopic(topic)||!acceptsMouthMarkPosition(proof.regions.focus,pixel)){
      throw Error("İşaret, onaylı ağız biçiminin odak kutusunda kalmalı.");
    }
    const token=[pose,...pixel].join(":");
    if(seen.has(token))throw Error("Aynı biçimdeki bir konum ikinci kez eklenemez.");
    seen.add(token);
    return {bicim:pose,konu:topic,konum:[...pixel]};
  });
  return JSON.stringify({surum:1,karakter:proof.actor,rgb_sha256:proof.manifestSha256,isaretler:entries},null,2)+"\n";
}
