import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";

const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} ≠ ${expected}`);
const position=(crop,axis,point)=>(1-1/crop.zoom)*crop.center[axis]+point/crop.zoom;
const crop=(zoom,x,y)=>({zoom,center:[x,y]});

test("shared direct inspection maps real viewport, zoom and pointer into opening-only crop",async t=>{
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const {CHARACTER_DETAIL_HOME,detailFramePoint,panDetailBy,setDetailPosition,zoomDetailAt}=await vite.ssrLoadModule("/src/spatial/characterDetailViewport.ts");

  await t.test("fitted viewport makes no movement or empty edge available",()=>{
    assert.deepEqual(CHARACTER_DETAIL_HOME,crop(1,50,50));
    assert.equal(panDetailBy(CHARACTER_DETAIL_HOME,[10,20],[60,90]),CHARACTER_DETAIL_HOME);
    assert.equal(zoomDetailAt(CHARACTER_DETAIL_HOME,1),CHARACTER_DETAIL_HOME);
    assert.equal(zoomDetailAt(crop(3,10,75),1),CHARACTER_DETAIL_HOME);
    assert.deepEqual(zoomDetailAt(CHARACTER_DETAIL_HOME,2),crop(2,50,50));
    assert.deepEqual(zoomDetailAt(CHARACTER_DETAIL_HOME,3,[0,100]),crop(3,0,100));
  });

  await t.test("zoom preserves the observed image point when it is inside the new crop",()=>{
    for(const [from,to] of [[1,2],[1,3],[2,3],[3,2]]) {
      for(const pct of [25,33,50,64,75]){
        const original=crop(from,from===1?50:pct,from===1?50:100-pct);
        // Keep the new travel inside its open interval in the down-zoom case.
        const anchor=[pct,100-pct];
        const scaled=zoomDetailAt(original,to,anchor);
        for(const axis of [0,1])close(position(original,axis,anchor[axis]),position(scaled,axis,anchor[axis]));
        assert.deepEqual(original,crop(from,from===1?50:pct,from===1?50:100-pct));
      }
    }
  });

  await t.test("edge limits never introduce an uncovered viewport",()=>{
    for(const zoom of [2,3])for(const x of [0,50,100])for(const y of [0,50,100]){
      const original=crop(zoom,x,y);
      for(const end of [[0,0],[100,0],[0,100],[100,100],[500,-500]]){
        const moved=panDetailBy(original,[50,50],end);
        assert.ok(moved.center.every(n=>n>=0&&n<=100));
        for(const axis of [0,1]){
          assert.ok(position(moved,axis,0)>=0&&position(moved,axis,100)<=100+1e-9);
        }
      }
    }
    assert.deepEqual(zoomDetailAt(crop(3,0,100),2,[100,0]),crop(2,0,100));
    assert.deepEqual(panDetailBy(crop(2,50,50),[50,50],[30,75]),crop(2,70,25));
    assert.deepEqual(panDetailBy(crop(3,50,50),[50,50],[30,75]),crop(3,60,37.5));
  });

  await t.test("same relative motion maps identically on differently sized image panes",()=>{
    const small={left:11,top:21,width:360,height:320},large={left:400,top:200,width:540,height:480};
    const smallStart=detailFramePoint(small,[191,181]),smallEnd=detailFramePoint(small,[119,261]);
    const largeStart=detailFramePoint(large,[670,440]),largeEnd=detailFramePoint(large,[562,560]);
    assert.deepEqual(smallStart,largeStart);
    assert.deepEqual(smallEnd,largeEnd);
    assert.deepEqual(panDetailBy(crop(2,50,50),smallStart,smallEnd),panDetailBy(crop(2,50,50),largeStart,largeEnd));
    assert.deepEqual(detailFramePoint(small,[-20,600]),[0,100]);
    for(const viewport of [{...small,width:0},{...small,width:-1},{...small,height:Infinity},{...small,left:NaN}]){
      assert.equal(detailFramePoint(viewport,[0,0]),null);
    }
    for(const coordinate of [[NaN,0],[0,Infinity],[0,-Infinity]])assert.equal(detailFramePoint(small,coordinate),null);
  });

  await t.test("keyboard/native ranges share the same bounds and reject nonnumeric coordinates",()=>{
    const original=crop(2,49.5,50.6);
    assert.deepEqual(setDetailPosition(original,0,0),crop(2,0,50.6));
    assert.deepEqual(setDetailPosition(original,1,100),crop(2,49.5,100));
    assert.deepEqual(setDetailPosition(original,0,-1),crop(2,0,50.6));
    assert.deepEqual(setDetailPosition(original,1,101),crop(2,49.5,100));
    assert.deepEqual(setDetailPosition(original,0,NaN),original);
    assert.deepEqual(setDetailPosition(original,1,Infinity),original);
    assert.equal(panDetailBy(original,[50,50],[50,Infinity]),original);
  });
});
