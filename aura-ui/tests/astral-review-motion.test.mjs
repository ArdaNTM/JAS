import {reviewScrollOffset} from "../src/components/astralReviewMotionVisibility.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  createReviewMotionClock, REVIEW_MOTION_END, REVIEW_MOTION_FRAME_MS, REVIEW_MOTION_MARKS,
  hasReviewWorkMotion, reviewMotionFrame,
} from "../src/components/astralReviewMotionState.ts";

function fixture(){
  let seq=0, visible=true, acceptsPaint=true;
  const queued=new Map(),painted=[],results=[];
  const clock=createReviewMotionClock({
    enqueue(fn){queued.set(++seq,fn);return seq;}, remove(id){queued.delete(id);},
  },()=>visible,ms=>{painted.push(ms);return acceptsPaint;},result=>results.push(result));
  return {
    ...clock,painted,results,
    get pending(){return queued.size;},
    toggleVisible(value){visible=value;},
    allowPaint(value){acceptsPaint=value;},
    tick(now){const callbacks=[...queued.values()];queued.clear();callbacks.forEach(fn=>fn(now));},
    staleCallback(){return queued.values().next().value;},
  };
}

test("single time axis maps the real Flow/Focus/Still rules to visibly distinct behavior",()=>{
  assert.equal(hasReviewWorkMotion("processing"),true);
  assert.equal(hasReviewWorkMotion("responding"),true);
  assert.equal(hasReviewWorkMotion("listening"),false);
  assert.deepEqual(REVIEW_MOTION_MARKS.map(m=>m.millis),[0,320,640,1600]);
  const flowAt=ms=>reviewMotionFrame("flow","processing",ms);
  const focusAt=ms=>reviewMotionFrame("focus","processing",ms);
  const stillAt=ms=>reviewMotionFrame("still","processing",ms);
  assert.equal(flowAt(320).behavior,"Akış sürüyor");
  assert.notEqual(flowAt(640).clock,flowAt(1600).clock);
  assert.equal(focusAt(320).behavior,"Kısa geçiş");
  assert.equal(focusAt(640).behavior,"Geçiş tamamlandı");
  assert.equal(focusAt(640).clock,focusAt(1600).clock);
  assert.equal(stillAt(320).stationary,true);
  assert.equal(stillAt(320).clock,stillAt(1600).clock);
  assert.equal(reviewMotionFrame("flow","listening",320).stationary,true);
  assert.equal(focusAt(Infinity).millis,0);
  assert.equal(focusAt(9000).millis,REVIEW_MOTION_END);
});

test("play uses one queued callback and limits work even at 240Hz; final frame is exact",()=>{
  const run=fixture();
  run.play();
  assert.equal(run.pending,1);
  for(let now=100;now<2100;now+=1000/240){
    run.tick(now);
    assert.ok(run.pending<=1);
  }
  assert.equal(run.painted[0],0);
  assert.equal(run.painted.at(-1),REVIEW_MOTION_END);
  assert.deepEqual(run.results,["complete"]);
  assert.ok(run.painted.length<=Math.ceil(REVIEW_MOTION_END/REVIEW_MOTION_FRAME_MS)+1);
  assert.equal(run.pending,0);
});

test("clipping, canvas failure, cancel and superseded callbacks cannot continue playback",()=>{
  const hidden=fixture();hidden.play();hidden.toggleVisible(false);hidden.tick(1);
  assert.deepEqual(hidden.results,["clipped"]);assert.deepEqual(hidden.painted,[]);assert.equal(hidden.pending,0);
  const failed=fixture();failed.play();failed.allowPaint(false);failed.tick(1);
  assert.deepEqual(failed.results,["fallback"]);assert.deepEqual(failed.painted,[0]);assert.equal(failed.pending,0);
  const stale=fixture();stale.play();const old=stale.staleCallback();stale.stop();old(1);
  assert.equal(stale.pending,0);assert.deepEqual(stale.painted,[]);
  stale.play();const first=stale.staleCallback();stale.play();first(1);
  assert.equal(stale.pending,1);assert.deepEqual(stale.painted,[]);stale.tick(100);assert.deepEqual(stale.painted,[0]);
});

test("playback scrolls only far enough for the visible action and both specimens",()=>{
  const lane={top:100,bottom:400};
  const action={top:320,bottom:360,required:40};
  const first={top:350,bottom:450,required:50};
  const second={top:438,bottom:538,required:50};
  assert.equal(reviewScrollOffset(lane,[action,first,second],{top:-400,bottom:400}),88);
  assert.equal(reviewScrollOffset(lane,[action,first,second],{top:-35,bottom:70}),null);
  assert.equal(reviewScrollOffset(lane,[action,first],{top:-1,bottom:1}),0);
  assert.equal(reviewScrollOffset({top:100,bottom:145},[first],{top:-600,bottom:600}),null);
  assert.equal(reviewScrollOffset(lane,[{top:0,bottom:20,required:20}],{top:-250,bottom:0}),-100);
});
