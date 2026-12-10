import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";

const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
const optics=await server.ssrLoadModule("/src/spatial/derinSkinMaterialStudy.ts");
const preview=await server.ssrLoadModule("/src/spatial/inspectedDerinPreview.ts");
test.after(()=>server.close());

const {DERIN_SKIN_STUDY_ASSET:tuned,DERIN_SKIN_STUDY_REFERENCE:source}=optics;
const {DERIN_PREVIEW_ASSET:stock,DERIN_CLOTHING_PREVIEW_ASSET:clothing}=preview;

test("material combinations never silently substitute a channel or use unrecognized modes",()=>{
  assert.deepEqual(optics.derinSkinChannels("onceki"),{color:false,roughness:false});
  assert.deepEqual(optics.derinSkinChannels("renk"),{color:true,roughness:false});
  assert.deepEqual(optics.derinSkinChannels("puruz"),{color:false,roughness:true});
  assert.deepEqual(optics.derinSkinChannels("birlikte"),{color:true,roughness:true});
  for(const name of ["",null,undefined,NaN,"__proto__","renk ","Renk","metal",{},true])
    assert.equal(optics.derinSkinChannels(name),null);
  assert.deepEqual(Object.keys(optics.DERIN_SKIN_MODE_NAMES),["onceki","renk","puruz","birlikte"]);
});

function receipt(actor=stock.actor,storySha=stock.story){
  return {actor,storySha,sha:tuned.receipt,glb:{name:"karakter.glb",size:tuned.size,hash:tuned.glb}};
}
test("a skin study needs the one full approved asset tuple and real scoped file review",()=>{
  const correct=receipt(),proof={manifest:tuned.receipt};
  assert.equal(preview.eligibleDerinPreview(correct,proof),"ten-denemesi");
  for(const m of [stock,clothing]){
    assert.equal(preview.eligibleDerinPreview(correct,{manifest:m.receipt}),null);
    assert.equal(preview.eligibleDerinPreview({...correct,glb:{...correct.glb,hash:m.glb,size:m.size}},proof),null);
    assert.equal(preview.eligibleDerinPreview({...correct,sha:m.receipt},{manifest:m.receipt}),null);
  }
  assert.equal(preview.eligibleDerinPreview({...correct,glb:{...correct.glb,size:tuned.size-4}},proof),null);
  assert.equal(preview.eligibleDerinPreview({...correct,glb:{...correct.glb,name:"başka.glb"}},proof),null);
  assert.equal(preview.eligibleDerinPreview(receipt("başka"),proof),null);
  assert.equal(preview.eligibleDerinPreview(receipt(stock.actor,"0".repeat(64)),proof),null);
});

test("old reference requires exact type, bytes and name and reads no arbitrary input",async()=>{
  const oracle=()=>assert.fail("wrong artifact must not be read");
  for(const patch of [{name:"second.glb"},{size:source.size+4},{size:tuned.size}]){
    await assert.rejects(optics.readDerinReferenceImages({name:"karakter.glb",size:source.size,arrayBuffer:oracle,...patch},
      new AbortController().signal),/tam GLB’si gerekli/u);
  }
  for(const wrongSize of [source.size-4,source.size]){
    let gets=0;
    await assert.rejects(optics.readDerinReferenceImages({name:"karakter.glb",size:source.size,
      arrayBuffer:async()=>{gets++;return new ArrayBuffer(wrongSize);}},new AbortController().signal),/tam GLB’si gerekli/u);
    assert.equal(gets,1);
  }
});

test("closing before and during the only actual file read cannot reach texture decode",async()=>{
  const file={name:"karakter.glb",size:source.size,arrayBuffer:()=>assert.fail("closed input must not be loaded")};
  const ctrl=new AbortController();
  ctrl.abort();
  await assert.rejects(optics.readDerinReferenceImages(file,ctrl.signal),{name:"AbortError"});
  const pending=new AbortController(),wait=Promise.withResolvers();
  let called=0;
  const sequence=optics.readDerinReferenceImages({...file,arrayBuffer:()=>{called++;return wait.promise;}},pending.signal);
  pending.abort();wait.resolve(new ArrayBuffer(source.size));
  await assert.rejects(sequence,{name:"AbortError"});
  assert.equal(called,1);
});
