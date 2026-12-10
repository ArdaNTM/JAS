import { ASTRAL_FOCUS_SWEEP_MS, astralWorkMotion, type AstralMotionId } from "./astralMotion.ts";
import type { AstralSignalMode } from "./astralSignals.ts";

export const REVIEW_MOTION_END=1600;
export const REVIEW_MOTION_FRAME_MS=1000/30;
export const REVIEW_MOTION_MARKS=[
  {id:"entry",millis:0,label:"Başlangıç"},
  {id:"transition",millis:ASTRAL_FOCUS_SWEEP_MS/2,label:"Geçiş sırasında"},
  {id:"settled",millis:ASTRAL_FOCUS_SWEEP_MS,label:"Odak durduğunda"},
  {id:"later",millis:REVIEW_MOTION_END,label:"Daha sonra"},
] as const;
export type ReviewMotionMark=typeof REVIEW_MOTION_MARKS[number]["id"];

export function hasReviewWorkMotion(mode:AstralSignalMode) {
  return mode==="processing"||mode==="responding";
}

export function clipReviewTime(ms:number) {
  return Number.isFinite(ms)?Math.min(REVIEW_MOTION_END,Math.max(0,ms)):0;
}

export function reviewMotionFrame(profile:AstralMotionId,mode:AstralSignalMode,ms:number) {
  const millis=clipReviewTime(ms);
  const {clock,continues}=astralWorkMotion(profile,mode,millis/1000);
  const behavior=!hasReviewWorkMotion(mode)||profile==="still"?"Sabit"
    :profile==="flow"?"Akış sürüyor"
    :continues?"Kısa geçiş":"Geçiş tamamlandı";
  return {clock,millis,behavior,stationary:!hasReviewWorkMotion(mode)||profile==="still"};
}

type SchedulerEnvironment={
  enqueue:(tick:FrameRequestCallback)=>number;
  remove:(handle:number)=>void;
};

/** One local clock for both columns. A static side gets no duplicate paint. */
export function createReviewMotionClock(
  env:SchedulerEnvironment,
  canContinue:()=>boolean,
  paint:(millis:number)=>boolean,
  finish:(result:"complete"|"clipped"|"fallback")=>void,
){
  let pending:number|null=null;
  let generation=0;
  let start:number|null=null;
  let last=-Infinity;

  function stop(){
    ++generation;
    if(pending!==null)env.remove(pending);
    pending=null;
  }
  function play(){
    stop();
    start=null;
    last=-Infinity;
    const run=generation;
    function tick(now:number){
      if(run!==generation)return;
      pending=null;
      if(!canContinue()){finish("clipped");return;}
      if(start===null)start=now;
      const millis=clipReviewTime(now-start);
      if(millis===REVIEW_MOTION_END||millis-last>=REVIEW_MOTION_FRAME_MS){
        if(!paint(millis)){finish("fallback");return;}
        last=millis;
      }
      if(run!==generation)return;
      if(millis===REVIEW_MOTION_END){finish("complete");return;}
      pending=env.enqueue(tick);
    }
    pending=env.enqueue(tick);
  }
  return {play,stop};
}
