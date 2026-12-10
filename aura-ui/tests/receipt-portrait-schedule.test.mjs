import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";

const snapshot=(yaw=0,focus=null,points=geometry)=>({points,inspection:palette,yaw,zoom:1,focus});
const geometry=new Float32Array(9),palette={state:"ready",materials:[],sampleIds:new Uint16Array()};
const dimensions=(width,height=240)=>({width,height});

test("receipt-bound native surface renders only its newest effective slot",async t=>{
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const {createReceiptPortraitSurfaceSchedule:create}=await vite.ssrLoadModule("/src/spatial/receiptPortraitSurfaceSchedule.ts");

  function harness(strategy=x=>x){
    let bounds=dimensions(300);
    let next=0;
    const callbacks=new Map(),paint=[],attempts=[];
    const stats={clears:0,unavailable:0};
    const schedule=create({
      schedule(callback){callbacks.set(++next,callback);return next;},
      cancel:id=>callbacks.delete(id),
      measure:()=>bounds,
      draw(scene,layout){
        const captured={yaw:scene.yaw,focus:scene.focus,points:scene.points,layout};
        attempts.push(captured);
        return strategy(captured,schedule);
      },
      present:(frame,reduced)=>paint.push({frame,reduced}),
      clear:()=>stats.clears++,
      unavailable:()=>stats.unavailable++,
    });
    function tick(){
      const entry=callbacks.entries().next().value;
      assert.ok(entry,"expected one pending animation frame");
      callbacks.delete(entry[0]);entry[1]();
    }
    return {schedule,callbacks,paint,attempts,stats,tick,measure:x=>{bounds=x;}};
  }

  await t.test("six control updates + duplicate observer events produce only latest slot and one frame",()=>{
    const h=harness();
    for(const angle of [3,6,9,12,15,18]){
      h.schedule.setScene(snapshot(angle,4));
      h.schedule.onResize();
    }
    assert.equal(h.callbacks.size,1);
    h.tick();
    assert.equal(h.paint.length,1);
    assert.deepEqual(h.paint[0],{frame:{yaw:18,focus:4,points:geometry,layout:dimensions(300)},reduced:false});
    h.schedule.onResize();h.schedule.onResize();h.schedule.setScene(snapshot(18,4));
    assert.equal(h.callbacks.size,0);
    h.schedule.setScene(snapshot(24,7));
    h.schedule.setScene(snapshot(18,4));
    assert.equal(h.callbacks.size,0,"cancel changed slot that never drew when matching the last paint");
  });

  await t.test("re-measures CSS before actual frame and deduplicates delayed delivery",()=>{
    const h=harness();
    h.schedule.setScene(snapshot());
    h.measure(dimensions(340,210));
    h.tick();
    assert.deepEqual(h.paint[0].frame.layout,dimensions(340,210));
    assert.equal(h.callbacks.size,0);
    h.schedule.onResize();
    assert.equal(h.callbacks.size,0,"observer completing the same change cannot repaint");
    h.measure(dimensions(305,210));
    h.schedule.onResize();
    h.tick();
    assert.equal(h.paint.length,2);
    assert.deepEqual(h.paint[1].frame.layout,dimensions(305,210));
  });

  await t.test("equal observer notifications preserve the single reduced attempt, not retrying full",()=>{
    const h=harness(frame=>frame.layout.width>=200?null:frame);
    h.schedule.setScene(snapshot());
    h.tick();
    assert.equal(h.stats.clears,1);
    assert.equal(h.paint.length,0);
    h.schedule.onResize();h.schedule.onResize();
    h.tick();
    assert.equal(h.callbacks.size,0);
    assert.deepEqual(h.attempts.map(x=>x.layout.width),[300,156]);
    assert.deepEqual(h.paint[0],{frame:{yaw:0,focus:null,points:geometry,layout:dimensions(156,125)},reduced:true});
    h.schedule.onResize();h.schedule.onResize();
    assert.equal(h.callbacks.size,0,"matching geometry and size does not restore full quality unsolicited");
  });

  await t.test("a newer size or view supersedes the older reduced retry and disposes pending frames",()=>{
    const h=harness(frame=>frame.yaw===0?null:frame);
    h.schedule.setScene(snapshot());
    h.tick();
    assert.equal(h.callbacks.size,1);
    h.schedule.setScene(snapshot(45,2));
    h.measure(dimensions(280,190));
    h.schedule.onResize();
    h.tick();
    assert.deepEqual(h.attempts.map(frame=>[frame.yaw,frame.layout.width]),[[0,300],[45,280]]);
    assert.equal(h.paint.length,1);
    h.schedule.setScene(snapshot(12));
    h.schedule.dispose();
    h.schedule.onResize();
    h.schedule.setScene(snapshot(15));
    assert.equal(h.callbacks.size,0);
  });

  await t.test("budget rejection stays blank until a changed view; no duplicate calls on the same slot",()=>{
    const h=harness(frame=>frame.yaw===0?null:frame);
    h.schedule.setScene(snapshot());
    h.tick();h.tick();
    assert.deepEqual(h.stats,{clears:1,unavailable:1});
    h.schedule.onResize();h.schedule.setScene(snapshot());
    assert.equal(h.callbacks.size,0);
    h.schedule.setScene(snapshot(15));
    h.tick();
    assert.equal(h.paint[0].frame.yaw,15);
  });

  await t.test("an invalidated raster attempt may not paint, even if its driver synchronously became stale",()=>{
    const h=harness((frame,schedule)=>{
      if(frame.yaw===0)schedule.setScene(snapshot(22));
      return frame;
    });
    h.schedule.setScene(snapshot());
    h.tick();
    assert.equal(h.paint.length,0);
    h.tick();
    assert.equal(h.paint.length,1);
    assert.equal(h.paint[0].frame.yaw,22);
  });

  await t.test("subpixel repeats that do not alter full or reduced dimensions are coalesced",()=>{
    const h=harness();
    h.schedule.setScene(snapshot());
    h.tick();
    h.measure(dimensions(300.01,240.01));
    h.schedule.onResize();
    assert.equal(h.callbacks.size,0);
    h.measure(dimensions(300.8,240));
    h.schedule.onResize();
    h.tick();
    assert.equal(h.paint[1].frame.layout.width,301);
    const changed=new Float32Array(9);
    h.schedule.setScene(snapshot(0,null,changed));
    h.tick();
    assert.equal(h.paint[2].frame.points,changed,"same view with a different verified asset must repaint");
  });
});
