import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";
import {asFile,sha} from "./fixtures/portrait-sheet-files.mjs";
import {docketPng} from "./fixtures/portrait-docket-png.mjs";

const actor="derin-kurgu",story="2".repeat(64),active=()=>true;
const frontPixels=docketPng((x,y)=>[120+x,88+y,19]);
const refinedPixels=docketPng((x,y)=>[122+x,92+y,19]);
const json=doc=>Buffer.from(JSON.stringify(doc));
const names={blend:"karakter.blend",glb:"karakter.glb",goruntu:"karakter.png"};
const entry=(name,body)=>({dosya:name,bayt:body.length,sha256:sha(body)});
const mk=(still=frontPixels,e=0)=>({surum:1,profil:"tek-karakter-yerel-teslim-1",karakter:actor,oyku_sha256:story,dosyalar:{
  blend:entry(names.blend,Buffer.alloc(32,e)),glb:entry(names.glb,Buffer.alloc(32,e+1)),
  goruntu:{...entry(names.goruntu,still),genislik:20,yukseklik:20},
}});
const badHash="a".repeat(64);
async function boot(t){
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const m=await vite.ssrLoadModule("/src/spatial/singleCharacterArtifactReview.ts");
  function file(doc,name=m.CHARACTER_REVIEW_FILE){
    const value=json(doc);
    return {selected:asFile(name,value),hash:sha(value)};
  }
  const main=file(mk());
  const baseline=await m.inspectCharacterArtifactReceipt(main.selected,main.hash,actor,story,active);
  const proof={manifest:main.hash,shot:new Blob([frontPixels],{type:"image/png"}),width:20,height:20,blenderVersion:"4.3"};
  function accept(doc,overrides={}){
    const {selected,hash}=file(doc,overrides.name);
    return m.inspectCharacterStillRevisionReceipt(
      selected,overrides.pin??hash,overrides.base??baseline,overrides.proof??proof,overrides.active??active,
    );
  }
  return {m,baseline,proof,accept,main};
}

test("revision stops on wrong exact scope; acceptance is a still, not a model approval",async t=>{
  const {m,baseline,proof,accept,main}=await boot(t);
  const chosen=mk(refinedPixels,7);
  const candidate=await accept(chosen);
  assert.notEqual(candidate.sha,baseline.sha);
  assert.equal(candidate.actor,actor);
  assert.equal(candidate.storySha,story);
  assert.equal(candidate.goruntu.hash,sha(refinedPixels));
  assert.equal(candidate.blend.hash,chosen.dosyalar.blend.sha256);
  assert.equal(candidate.glb.hash,chosen.dosyalar.glb.sha256);
  assert.equal(candidate.goruntu.name,names.goruntu);
  assert.deepEqual([candidate.goruntu.width,candidate.goruntu.height],[proof.width,proof.height]);
  assert.equal(proof.manifest,main.hash);
  assert.notEqual(candidate.sha,proof.manifest);
  assert.ok(!Object.keys(candidate).some(key=>/author|approv|onay|production|uretim/i.test(key)));

  await t.test("two files with equivalent selected actor still require separate exact scoped pins",async()=>{
    await assert.rejects(accept(chosen,{pin:badHash}),/tam izi/);
    await assert.rejects(accept(chosen,{pin:baseline.sha}),/tam izi/);
    await assert.rejects(accept(chosen,{name:"baska.json"}),/ad veya bayt/);
    await assert.rejects(accept(chosen,{proof:{...proof,manifest:badHash}}),/temel teslimini yeniden/);
    await assert.rejects(accept(chosen,{proof:{...proof,width:19}}),/temel teslimini yeniden/);
    await assert.rejects(accept(chosen,{proof:{...proof,height:19}}),/temel teslimini yeniden/);
    await assert.rejects(accept(mk()),/temel teslimle aynı/);
    await assert.rejects(accept(mk(frontPixels,3)),/temel PNG’yi tekrar/);
    await assert.rejects(accept({...chosen,oyku_sha256:badHash}),/karakter ve öyküyle/);
    await assert.rejects(accept({...chosen,karakter:"ayse"}),/karakter ve öyküyle/);
    await assert.rejects(accept({...chosen,dosyalar:{...chosen.dosyalar,goruntu:{...chosen.dosyalar.goruntu,genislik:5}}}),
      /görüntü ölçüleri eşit/);
    await assert.rejects(accept({...chosen,dosyalar:{...chosen.dosyalar,goruntu:{...chosen.dosyalar.goruntu,yukseklik:5}}}),
      /görüntü ölçüleri eşit/);
    await assert.rejects(accept({...chosen,yetki:true}),/beklenen biçimde/);
  });

  await t.test("a stale receipt cannot hand an image lane an accepted object",async()=>{
    await assert.rejects(accept(chosen,{active:()=>false}),/bırakıldı/);
    const raw=json(chosen);
    let resolveRead;
    let stillSelected=true;
    const delayed={
      name:m.CHARACTER_REVIEW_FILE,size:raw.length,
      arrayBuffer:()=>new Promise(resolve=>{resolveRead=resolve;}),
    };
    const trying=m.inspectCharacterStillRevisionReceipt(delayed,sha(raw),baseline,proof,()=>stillSelected);
    assert.equal(typeof resolveRead,"function");
    stillSelected=false;
    resolveRead(Uint8Array.from(raw).buffer);
    await assert.rejects(trying,/bırakıldı/);
  });

  await t.test("wrong proof, archive, dimensions or artifact bytes never decode",async()=>{
    const picture=asFile("karakter.png",refinedPixels);
    const rejects=(next=candidate,base=baseline,done=proof,file=picture)=>m.inspectCharacterStillRevision(file,next,base,done,active);
    await assert.rejects(rejects({...candidate,actor:"baska-figur"}),/temel karakter teslimiyle/);
    await assert.rejects(rejects({...candidate,storySha:badHash}),/temel karakter teslimiyle/);
    await assert.rejects(rejects({...candidate,sha:baseline.sha}),/temel karakter teslimiyle/);
    await assert.rejects(rejects({...candidate,goruntu:{...candidate.goruntu,hash:baseline.goruntu.hash}}),/temel karakter teslimiyle/);
    await assert.rejects(rejects({...candidate,goruntu:{...candidate.goruntu,width:18}}),/temel karakter teslimiyle/);
    await assert.rejects(rejects(candidate,baseline,{...proof,manifest:badHash}),/temel karakter teslimiyle/);
    await assert.rejects(rejects(candidate,baseline,proof,asFile("karakter.blend",refinedPixels)),/ad veya bayt/);
    await assert.rejects(rejects(candidate,baseline,proof,asFile("karakter.png",refinedPixels.subarray(0,-1))),/ad veya bayt/);
    const corrupted=Buffer.from(refinedPixels);corrupted[corrupted.length-1]^=1;
    await assert.rejects(rejects(candidate,baseline,proof,asFile("karakter.png",corrupted)),/tam izi/);
    const badContainer=await accept(mk(corrupted,8));
    await assert.rejects(rejects(badContainer,baseline,proof,asFile("karakter.png",corrupted)),/durağan/);
  });
});
