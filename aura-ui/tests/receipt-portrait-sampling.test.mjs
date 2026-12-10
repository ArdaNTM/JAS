import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";

test("deterministic native geometry sampling keeps small surfaces in the fixed budget",async t=>{
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const {allocatePortraitTriangleSamples:allocate,portraitSampledTriangle:index}
    =await vite.ssrLoadModule("/src/spatial/receiptPortraitSampling.ts");

  await t.test("one tiny primitive is never hidden by a much larger surface",()=>{
    assert.deepEqual(allocate([870_000,1,1,1],14),[11,1,1,1]);
    assert.deepEqual(allocate([1,1,1],3),[1,1,1]);
    assert.deepEqual(allocate([1,9,5],40),[1,9,5]);
    assert.deepEqual(allocate([3,3,3],4),[2,1,1],"ties follow native primitive order");
  });

  await t.test("maximum balanced allocation preserves exact totals and never duplicates a primitive triangle",()=>{
    const source=Array.from({length:600},(_,id)=>id%31===0?1:31+id*11);
    const plan=allocate(source,12_000);
    assert.equal(plan.reduce((a,b)=>a+b,0),12_000);
    assert.deepEqual(allocate(source,12_000),plan);
    for(let row=0;row<source.length;row++){
      const count=source[row],samples=plan[row];
      assert.ok(samples>=1&&samples<=count);
      const positions=Array.from({length:samples},(_,i)=>index(i,count,samples));
      assert.ok(positions.every((p,i)=>p>=0&&p<count&&(!i||p>positions[i-1])));
    }
    assert.deepEqual(Array.from({length:3},(_,i)=>index(i,9,3)),[1,4,7]);
  });

  await t.test("invalid shape or no room for one sample per primitive refuses the plan",()=>{
    for(const [source,budget] of [
      [[],60], [[NaN],15], [[0],15], [[5,3],1], [[4,7],2.5], [[900_001],15],
      [Array.from({length:601},()=>1),605], [[1],Infinity],
    ])assert.throws(()=>allocate(source,budget),/yerel GLB/iu);
  });
});
