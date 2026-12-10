import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";
import {asFile,sha} from "./fixtures/portrait-sheet-files.mjs";
import {docketPng} from "./fixtures/portrait-docket-png.mjs";

const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
test.after(()=>vite.close());
const api=await vite.ssrLoadModule("/src/spatial/derinExpressionPair.ts");
const rawNormal=docketPng((x,y)=>[25+x,48+y,26]);
const rawBefore=docketPng((x,y)=>[34+x,48+y,26]);
const rawAfter=docketPng((x,y)=>[44+x,48+y,26]);
const sent="a".repeat(64), old="b".repeat(64), story="c".repeat(64), wrong="0".repeat(64);
const type=(file,raw)=>({dosya:file,bayt:raw.length,sha256:sha(raw),genislik:20,yukseklik:20});
const ref=(hash,raw)=>({teslim_sha256:hash,notr:type("karakter.png",rawNormal),ifade:type("ifade.png",raw)});
const fixture=()=>({surum:1,profil:api.DERIN_PAIR_PROFILE,karakter:"derin-kurgu",oyku_sha256:story,
                    onceki:ref(old,rawBefore),sonraki:ref(sent,rawAfter)});
const receipt={actor:"derin-kurgu",storySha:story,sha:sent,goruntu:{name:"karakter.png",size:rawNormal.length,
  hash:sha(rawNormal),width:20,height:20}};
const current={manifest:sent,shot:new Blob([rawNormal],{type:"image/png"}),width:20,height:20};
function submit(doc=fixture(),overrides={}){
  const payload=Buffer.from(JSON.stringify(doc));
  return api.inspectDerinPairReceipt(asFile(overrides.name??api.DERIN_PAIR_FILE,payload),
    overrides.pin??sha(payload),overrides.delivery??receipt,overrides.proof??current,overrides.active);
}
function images(){
  return {oldRest:asFile("karakter.png",rawNormal),oldPose:asFile("ifade.png",rawBefore),newPose:asFile("ifade.png",rawAfter)};
}

test("exact expression roles are scoped to one active delivery",async()=>{
  const row=await submit();
  assert.equal(row.next.manifest,sent);assert.equal(row.old.manifest,old);
  assert.equal(row.story,story);
  assert.equal(row.next.neutral.name,"karakter.png");assert.equal(row.next.posed.name,"ifade.png");
  assert.notEqual(row.next.posed.hash,row.old.posed.hash);
  assert.deepEqual(Object.keys(row).sort(),["next","old","pin","story"]);
});

test("wrong exact pins, roles and actor/story scope fail",async()=>{
  await assert.rejects(submit(fixture(),{pin:wrong}),/tam izi/);
  await assert.rejects(submit(fixture(),{pin:"A".repeat(64)}),/tam SHA/);
  await assert.rejects(submit(fixture(),{name:"baska.json"}),/adı veya bayt/);
  await assert.rejects(submit(fixture(),{proof:{...current,manifest:wrong}}),/önce seçili Derin/i);
  await assert.rejects(submit(fixture(),{delivery:{...receipt,actor:"baska"}}),/önce seçili Derin/i);
  await assert.rejects(submit({...fixture(),karakter:"baska"}),/öyküsüne ait değil/);
  await assert.rejects(submit({...fixture(),oyku_sha256:wrong}),/öyküsüne ait değil/);
  await assert.rejects(submit({...fixture(),oyku_sha256:".."}),/tam SHA/);
});

test("even rehashed stale metadata cannot change either active title or neutral proof",async()=>{
  const same=fixture();same.onceki.teslim_sha256=sent;
  await assert.rejects(submit(same),/nötr görünüşle eşleşmiyor/);
  const oldRest=fixture();oldRest.onceki.notr.dosya="ifade.png";
  await assert.rejects(submit(oldRest),/rolleri karışamaz/);
  const newRest=fixture();newRest.sonraki.notr.sha256=wrong;
  await assert.rejects(submit(newRest),/nötr görünüşle eşleşmiyor/);
  const before=fixture();before.onceki.ifade.yukseklik=18;
  await assert.rejects(submit(before),/aynı piksel ölçüsü/);
  const changed=fixture();changed.sonraki.ifade.sha256=changed.onceki.ifade.sha256;
  await assert.rejects(submit(changed),/ayrı olmalı/);
  await assert.rejects(submit({...fixture(),kurulum_onayı:true}),/beklenen biçimde/);
  await assert.rejects(submit(fixture(),{proof:{...current,width:22}}),/seçili Derin/);
});

test("oversized dimensions or unsafe declared lengths cannot enter the decode",async()=>{
  for(const [key,value] of [["genislik",100_000],["yukseklik",0],["bayt",8_000_001],["bayt",2.4]]){
    const d=fixture();d.onceki.ifade[key]=value;
    await assert.rejects(submit(d),/sınır dışında/);
  }
  const bytes=Buffer.from(JSON.stringify({...fixture(),large:"x".repeat(9000)}));
  await assert.rejects(api.inspectDerinPairReceipt(asFile(api.DERIN_PAIR_FILE,bytes),sha(bytes),receipt,current),
    /sınır dışında/);
});

test("a stale read cannot produce a scoped pair",async()=>{
  let active=true;
  const bytes=Buffer.from(JSON.stringify(fixture()));
  let resume;
  const file={name:api.DERIN_PAIR_FILE,size:bytes.length,arrayBuffer:()=>new Promise(resolve=>{resume=resolve;})};
  const loading=api.inspectDerinPairReceipt(file,sha(bytes),receipt,current,()=>active);
  assert.equal(typeof resume,"function");
  active=false;resume(Uint8Array.from(bytes).buffer);
  await assert.rejects(loading,/bırakıldı/);
});

test("stale proof, wrong role, exact hash changes, malformed PNG avoid the bitmap stage",async()=>{
  const row=await submit();
  await assert.rejects(api.inspectDerinExpressionStills(images(),row,{...current,manifest:wrong}),/teslimi değişti/);
  await assert.rejects(api.inspectDerinExpressionStills(images(),row,current,()=>false),/bırakıldı/);
  const renamed=images();renamed.oldRest=asFile("ifade.png",rawNormal);
  await assert.rejects(api.inspectDerinExpressionStills(renamed,row,current),/adı veya bayt/);
  const corrupt=Buffer.from(rawNormal); corrupt[corrupt.length-1]^=1;
  const altered=images();altered.oldRest=asFile("karakter.png",corrupt);
  await assert.rejects(api.inspectDerinExpressionStills(altered,row,current),/tam izi/);
  const newMeta=structuredClone(row);newMeta.old.neutral.hash=sha(corrupt);
  await assert.rejects(api.inspectDerinExpressionStills(altered,newMeta,current),/RGB\(A\) PNG/);
});

test("two verified views share a bounded two-axis crop, not a crop-specific recomposition",()=>{
  assert.deepEqual(api.expressionCrop(1,0,100),{scale:1,left:0,top:0});
  assert.deepEqual(api.expressionCrop(2,50,100),{scale:2,left:-25,top:-50});
  assert.deepEqual(api.expressionCrop(3,Number.NaN,200),{scale:3,left:-(100*(1-1/3))/2,top:-(100*(1-1/3))});
});

test("a chosen point is converted back to source coordinates before mirroring both crops",()=>{
  assert.deepEqual(api.expressionFocus(.5,.5,50,50,1),{zoom:2,x:50,y:50});
  assert.deepEqual(api.expressionFocus(0,1,50,50,1),{zoom:2,x:0,y:100});
  assert.deepEqual(api.expressionFocus(1,0,50,50,1),{zoom:2,x:100,y:0});
  assert.deepEqual(api.expressionFocus(.5,.5,10,90,3),{zoom:3,x:10,y:90});
  assert.deepEqual(api.expressionFocus(1,0,20,60,2),{zoom:2,x:70,y:10});
  assert.deepEqual(api.expressionFocus(Infinity,NaN,NaN,NaN,2),{zoom:2,x:50,y:50});
});
