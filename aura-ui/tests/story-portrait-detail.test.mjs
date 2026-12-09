import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const boot=async t=>{
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  return server.ssrLoadModule("/src/spatial/storyPortraitDetail.ts");
};

test("the two approved stills use one source center and an exactly bounded crop at every discrete multiplier", async t=>{
  const api=await boot(t);
  const initial=api.FULL_PORTRAIT_DETAIL;
  assert.deepEqual(api.projectPortraitDetail(initial).layout,{width:"100%",height:"100%",left:"0%",top:"0%"});
  let moved=api.zoomPortraitDetail(initial,"detail");
  assert.deepEqual(api.projectPortraitDetail(moved).layout,{width:"200%",height:"200%",left:"-50%",top:"-50%"});
  moved=api.stepPortraitDetail(api.stepPortraitDetail(moved,"right"),"up");
  assert.deepEqual(moved,{scale:"detail",x:5500,y:4500});
  assert.deepEqual(api.projectPortraitDetail(moved).crop,{left:30,top:20,width:50,height:50});
  assert.deepEqual(api.projectPortraitDetail(moved).layout,{width:"200%",height:"200%",left:"-60%",top:"-40%"});
  assert.deepEqual(api.centerPortraitDetail(moved),{scale:"detail",x:5000,y:5000});
  assert.deepEqual(api.zoomPortraitDetail(moved,"whole"),initial);
  assert.equal(api.zoomPortraitDetail(moved,"invalid"),moved);
  for(const stop of api.DETAIL_STOPS) {
    for(const direction of ["left","right","up","down"]) {
      let zoom=api.zoomPortraitDetail(initial,stop.id);
      for(let index=0;index<40;index++)zoom=api.stepPortraitDetail(zoom,direction);
      const result=api.projectPortraitDetail(zoom);
      assert.ok(result.crop.left>=0 && result.crop.top>=0);
      assert.ok(result.crop.left+result.crop.width<=100.000000001);
      assert.ok(result.crop.top+result.crop.height<=100.000000001);
      const read=value=>Number.parseFloat(value);
      assert.ok(read(result.layout.left)<=0 && read(result.layout.top)<=0);
      assert.ok(read(result.layout.left)+read(result.layout.width)>=99.999999999);
      assert.ok(read(result.layout.top)+read(result.layout.height)>=99.999999999);
    }
  }
});

test("touch targets are inverse-projected into stored image coordinates without exaggerating a narrow or panned view",async t=>{
  const api=await boot(t);
  let current=api.zoomPortraitDetail(api.FULL_PORTRAIT_DETAIL,"detail");
  assert.deepEqual(api.pointPortraitDetail(current,.75,.2),{scale:"detail",x:6250,y:3500});
  current=api.pointPortraitDetail(current,.75,.2);
  assert.deepEqual(api.pointPortraitDetail(current,.75,.9),{scale:"detail",x:7500,y:5500});
  assert.deepEqual(api.pointPortraitDetail(current,0,1),{scale:"detail",x:3750,y:6000});
  assert.deepEqual(api.pointPortraitDetail(current,.5,.5),current);
  const tall=api.zoomPortraitDetail(api.pointPortraitDetail(current,1,1),"close");
  assert.deepEqual(api.pointPortraitDetail(tall,1,1),{scale:"close",x:8333,y:7667});
  for(const [x,y] of [[NaN,.7],[-.1,.5],[1.01,.5],[.5,Infinity],[.5,-1]]) {
    assert.equal(api.pointPortraitDetail(current,x,y),current);
  }
  assert.deepEqual(api.projectPortraitDetail({scale:"near",x:Infinity,y:-20}).source,{scale:"near",x:5000,y:3334});
});
