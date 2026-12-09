import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";
import {asFile,sha} from "./fixtures/portrait-sheet-files.mjs";
import {docketPng,pngChunk} from "./fixtures/portrait-docket-png.mjs";
const intact=()=>true, story="1".repeat(64),actor="jale";
const bytes=value=>Uint8Array.from(value).buffer;
const json=value=>Buffer.from(JSON.stringify(value));
async function boot(t){
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  return vite.ssrLoadModule("/src/spatial/singleCharacterArtifactReview.ts");
}
const block=(tag,contents)=>{
  const header=Buffer.alloc(24);
  header.write(tag);header.writeUInt32LE(contents.length,4);
  return Buffer.concat([header,contents]);
};
const blend=Buffer.concat([Buffer.from("BLENDER-v403"),block("OB",Buffer.alloc(8)),block("ME",Buffer.alloc(8)),
  block("DNA1",Buffer.from("SDNANAME")),block("ENDB",Buffer.alloc(0))]);
const glbShape={asset:{version:"2.0"},buffers:[{byteLength:4}],bufferViews:[{buffer:0,byteLength:4}],
  accessors:[{type:"VEC3",count:1,bufferView:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}]};
function glb(payload=glbShape){
  const raw=json(payload),padding=(4-raw.length%4)%4;
  const seg=Buffer.concat([raw,Buffer.alloc(padding,0x20)]),result=Buffer.alloc(28+seg.length+4);
  result.write("glTF");result.writeUInt32LE(2,4);result.writeUInt32LE(result.length,8);
  result.writeUInt32LE(seg.length,12);result.write("JSON",16);seg.copy(result,20);
  result.writeUInt32LE(4,20+seg.length);result.write("BIN\0",24+seg.length);
  return result;
}
const png=docketPng(()=>[27,79,31]);
const rawAsset=(dosya,body)=>({dosya,bayt:body.length,sha256:sha(body)});
const document=()=>({surum:1,profil:"tek-karakter-yerel-teslim-1",karakter:actor,oyku_sha256:story,dosyalar:{
  blend:rawAsset("karakter.blend",blend),glb:rawAsset("karakter.glb",glb()),
  goruntu:{...rawAsset("karakter.png",png),genislik:20,yukseklik:20},
}});
test("unsigned local review binds exact selected story and actor plus three fixed bounded artifact declarations",async t=>{
  const mod=await boot(t);
  const read=(doc,pin,name,s=story,a=actor)=>{
    const payload=json(doc);
    return mod.inspectCharacterArtifactReceipt(asFile(name??mod.CHARACTER_REVIEW_FILE,payload),pin??sha(payload),a,s,intact);
  };
  const cert=await read(document());
  assert.equal(cert.actor,actor);
  assert.equal(cert.storySha,story);
  assert.equal(cert.goruntu.width,20);
  await assert.rejects(read(document(),"0".repeat(64)),/tam izi/);
  await assert.rejects(read(document(),undefined,"fake.html"),/ad veya bayt/);
  await assert.rejects(read(document(),undefined,undefined,story,"ipek"),/karakter ve öyküyle/);
  await assert.rejects(read(document(),undefined,undefined,"2".repeat(64)),/karakter ve öyküyle/);
  for(const [mutate,message] of [
    [d=>d.dosyalar.goruntu.genislik=2500,/izin verilen sınır/],
    [d=>d.dosyalar.blend.bayt=200_000_000,/izin verilen sınır/],
    [d=>d.dosyalar.glb.dosya="../karakter.glb",/sabit adlı/],
    [d=>d.dosyalar.goruntu.sha256="x".repeat(64),/SHA-256/],
    [d=>d.onay_kimligi="fake-grant",/beklenen biçimde/],
  ]){
    const changed=document();mutate(changed);
    await assert.rejects(read(changed),message);
  }
  const triplet=[asFile("karakter.blend",blend),asFile("karakter.glb",glb()),asFile("karakter.png",png)];
  assert.deepEqual(mod.selectCharacterArtifactFiles(triplet.toReversed(),cert).map(a=>a.file.name),triplet.map(a=>a.name));
  assert.throws(()=>mod.selectCharacterArtifactFiles(triplet.slice(1),cert),/birlikte seçilmeli/);
  assert.throws(()=>mod.selectCharacterArtifactFiles([triplet[0],triplet[0],triplet[2]],cert),/birer kez/);
  await assert.rejects(mod.inspectCharacterArtifacts(triplet,cert,()=>false),/bırakıldı/);
});
test("inert model checks reject disguised, embedded-resource and animated inputs before display",async t=>{
  const mod=await boot(t);
  assert.equal(mod.inspectCharacterBlendHeader(bytes(blend)),"4.3");
  assert.throws(()=>mod.inspectCharacterBlendHeader(bytes(Buffer.alloc(128))),/başlığı/);
  assert.throws(()=>mod.inspectCharacterBlendHeader(bytes(blend.subarray(0,-1))),/blok sınırları/);
  assert.throws(()=>mod.inspectCharacterBlendHeader(bytes(Buffer.concat([blend,Buffer.alloc(1)]))),/blok sınırları/);
  assert.doesNotThrow(()=>mod.inspectCharacterGlbContainer(bytes(glb())));
  for(const invalid of [
    Buffer.from("# fake text"),Buffer.concat([glb(),Buffer.alloc(4)]),
    glb({...glbShape,images:[{uri:"relative-resource.png"}]}),
    glb({...glbShape,bufferViews:[{buffer:0,byteLength:4,byteOffset:1}]}),
    glb({...glbShape,accessors:[{type:"SCALAR",count:1,bufferView:0}]}),
    glb({...glbShape,buffers:[{byteLength:250}]}),glb({...glbShape,meshes:[]}),
  ])assert.throws(()=>mod.inspectCharacterGlbContainer(bytes(invalid)),/GLB 2.0/);
  assert.doesNotThrow(()=>mod.inspectCharacterPngContainer(bytes(png),20,20));
  assert.throws(()=>mod.inspectCharacterPngContainer(bytes(png),20,21),/durağan/);
  const badCrc=Buffer.from(png);badCrc[badCrc.length-1]^=1;
  for(const invalid of [
    badCrc,Buffer.concat([png,Buffer.alloc(1)]),
    docketPng(()=>[27,79,31],{extra:[pngChunk("acTL",Buffer.alloc(8))]}),
    docketPng(()=>[27,79,31],{extra:[pngChunk("tEXt",Buffer.from("text"))]}),
  ])assert.throws(()=>mod.inspectCharacterPngContainer(bytes(invalid),20,20),/durağan/);
});

test("optional angle requires exact verified delivery, actor, story, its own pin and another clean PNG descriptor",async t=>{
  const mod=await boot(t);
  const primaryBytes=json(document()), primaryPin=sha(primaryBytes);
  const primary=await mod.inspectCharacterArtifactReceipt(asFile(mod.CHARACTER_REVIEW_FILE,primaryBytes),primaryPin,actor,story,intact);
  const proof={manifest:primaryPin,shot:new Blob([png],{type:"image/png"}),width:20,height:20,blenderVersion:"4.3"};
  const side=docketPng(()=>[58,33,41]);
  const supplemental=()=>({surum:1,profil:"tek-karakter-iki-aci-1",karakter:actor,oyku_sha256:story,teslim_sha256:primaryPin,
    uc_ceyrek:{...rawAsset(mod.CHARACTER_SECOND_ANGLE_FILE,side),genislik:20,yukseklik:20}});
  const inspect=(doc,{digest,name=mod.CHARACTER_ANGLE_REVIEW_FILE,parent=proof,active=intact}={})=>{
    const raw=json(doc);
    return mod.inspectCharacterAngleReceipt(asFile(name,raw),digest??sha(raw),primary,parent,active);
  };
  const existing=await inspect(supplemental());
  assert.equal(existing.delivery,primaryPin);
  assert.equal(existing.asset.hash,sha(side));
  assert.equal(existing.manifest,sha(json(supplemental())));
  await assert.rejects(inspect(supplemental(),{digest:"0".repeat(64)}),/tam izi/);
  await assert.rejects(inspect(supplemental(),{parent:{...proof,manifest:"7".repeat(64)}}),/Önce bu yerel/);
  await assert.rejects(inspect(supplemental(),{name:"arbitrary.json"}),/ad veya bayt/);
  await assert.rejects(inspect(supplemental(),{active:()=>false}),/bırakıldı/);
  for(const [mutate,message] of [
    [d=>d.karakter="ipek",/karakter, öykü ve teslimle/],
    [d=>d.oyku_sha256="7".repeat(64),/karakter, öykü ve teslimle/],
    [d=>d.teslim_sha256="7".repeat(64),/karakter, öykü ve teslimle/],
    [d=>d.uc_ceyrek.genislik=21,/piksel ölçüleri aynı/],
    [d=>d.uc_ceyrek.sha256=primary.goruntu.hash,/aynı görüntü dosyası/],
    [d=>d.uc_ceyrek.dosya="../uc-ceyrek.png",/sabit adlı/],
    [d=>d.izin=true,/beklenen biçimde/],
  ]){
    const changed=supplemental();mutate(changed);
    await assert.rejects(inspect(changed),message);
  }
  await assert.rejects(mod.inspectCharacterSecondAngle(asFile(existing.asset.name,side),existing,
    {...proof,manifest:"2".repeat(64)},intact),/teslimle eşleşmiyor/);
  await assert.rejects(mod.inspectCharacterSecondAngle(asFile(existing.asset.name,side),existing,proof,()=>false),/bırakıldı/);
});

test("shared still crop never exposes space outside either source and starts exactly centered",async t=>{
  const mod=await boot(t);
  assert.deepEqual(mod.characterAngleWindow(1,0),{scale:1,translate:0});
  assert.deepEqual(mod.characterAngleWindow(1,100),{scale:1,translate:0});
  assert.deepEqual(mod.characterAngleWindow(2,-20),{scale:2,translate:-0});
  assert.deepEqual(mod.characterAngleWindow(2,50),{scale:2,translate:-25});
  assert.deepEqual(mod.characterAngleWindow(2,140),{scale:2,translate:-50});
  assert.deepEqual(mod.characterAngleWindow(2,Number.NaN),{scale:2,translate:-25});
  const right=mod.characterAngleWindow(3,100);
  assert.equal(right.scale,3);
  assert.ok(Math.abs((1+right.translate/100)*right.scale-1)<1e-8);
});
