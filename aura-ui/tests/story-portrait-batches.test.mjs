import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const raw=value=>new TextEncoder().encode(JSON.stringify(value)).buffer;
const sha=bytes=>createHash("sha256").update(new Uint8Array(bytes.buffer||bytes)).digest("hex");
const setup=async t=>{
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  return server.ssrLoadModule("/src/spatial/storyPortraitDraft.ts");
};
const people=num=>Array.from({length:num},(_,i)=>({id:`kurgu-${String(i+1).padStart(2,"0")}-${"k".repeat(23)}`,
  name:`Kişi ${i+1}`,location:i%2?"çatı":"avlu",role:"Saha görevlisi"}));

test("an unsplit 26th role is an explicit package error, not a dropped portrait",async t=>{
  const svc=await setup(t);
  const cast=people(26);
  assert.throws(()=>svc.fillMissingPortraits({surum:2,portreler:[]},{title:"Atölye",cast}),/yerel portre planı/);
  const legal={title:"Atölye",cast:cast.slice(0,25)};
  const full=svc.fillMissingPortraits({surum:2,portreler:[]},legal);
  assert.deepEqual(full.portreler.map(row=>row.karakter),legal.cast.map(actor=>actor.id));
  const tail=svc.fillMissingPortraits({surum:2,portreler:[]},{title:"Atölye",cast:cast.slice(25)});
  assert.equal(tail.portreler[0].karakter,cast[25].id);
});

test("20 and 25 local characters retain all ids and exact owner-selected advanced options",async t=>{
  const svc=await setup(t);
  for(const size of [20,25]){
    const cast=people(size);
    const story={title:"Atölye",cast};
    const manual={...svc.seedPortrait(cast.at(-1),2),sac:"katli",sac_dokusu:"kivircik",sac_ayrimi:"sol",sac_hacmi:125};
    const result=svc.fillMissingPortraits({surum:2,portreler:[manual]},story);
    const keys=cast.map(actor=>actor.id);
    assert.deepEqual(result.portreler.map(row=>row.karakter),keys);
    assert.deepEqual(result.portreler.at(-1),manual);
    assert.equal(svc.fillMissingPortraits(result,story),result);
    assert.ok(new Set(result.portreler.map(row=>row.sac_rengi)).size>=6);
    assert.ok(new Set(result.portreler.map(row=>row.yuz)).size>=2);
    const source=raw({story});
    const receipt=await svc.makePortraitReceipt(result,story,source,keys,keys,keys,keys);
    assert.equal(receipt.storySha,sha(source));
    assert.equal(receipt.planSha,sha(receipt.bytes));
    assert.equal(receipt.optionsSha,sha(receipt.optionsBytes));
    assert.ok(receipt.optionsBytes.byteLength<=svc.PORTRAIT_OPTIONS_LIMIT);
    const options=JSON.parse(new TextDecoder().decode(receipt.optionsBytes));
    assert.deepEqual(options,{surum:2,oyku_sha256:receipt.storySha,portre_sha256:receipt.planSha,
      ayrintili_iris:keys,yatay_bakis:keys,kas_mimigi:keys,goz_ifadesi:keys});
    assert.deepEqual(svc.decodePortraitPlan(receipt.bytes.buffer,story),result);
    assert.equal(result.portreler.length,size);
  }
});

test("generated draft choices depend on stable fictional ids only and never auto-upgrade",async t=>{
  const svc=await setup(t);
  const cast=people(20);
  const current={surum:1,portreler:[svc.seedPortrait(cast[7],1)]};
  const story={title:"Atölye",cast};
  const one=svc.fillMissingPortraits(current,story);
  const changed=cast.map(actor=>({...actor,name:"Değişen ad",location:"Teras",role:"Yeni görev"})).reverse();
  const next=svc.fillMissingPortraits(current,{...story,cast:changed});
  assert.equal(one.surum,1);
  assert.equal(next.surum,1);
  assert.deepEqual(one.portreler,next.portreler.slice().reverse());
  assert.deepEqual(one.portreler[7],current.portreler[0]);
  assert.ok(one.portreler.every(row=>!Object.hasOwn(row,"sac_dokusu")));
  const receipt=await svc.makePortraitReceipt(one,story,raw({story}));
  assert.equal(receipt.optionsBytes,null);
});
