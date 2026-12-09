import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { asFile, makeSheet, sha } from "./fixtures/portrait-sheet-files.mjs";

const source=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
const buf=Uint8Array.from(source).buffer;
const fileName="aura-portre-siluet.json";
const selectedActor="ipek";
const {doc}=makeSheet(source,selectedActor);
const shared="7".repeat(64);
const emit=contents=>Buffer.from(JSON.stringify(contents)+"\n");

async function boot(t) {
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  const sheets=await server.ssrLoadModule("/src/spatial/storyPortraitReviewSheets.ts");
  const masks=await server.ssrLoadModule("/src/spatial/storyPortraitSilhouette.ts");
  const before=emit(doc);
  const next=structuredClone(doc);
  next.kaynak.bildirim_sha256="1".repeat(64);
  next.kaynak.blend_sha256="2".repeat(64);
  next.kaynak.glb_sha256="3".repeat(64);
  const after=emit(next);
  const inspect=bytes=>sheets.inspectPortraitSheet(asFile(sheets.SHEET_MANIFEST,bytes),sha(bytes),buf,selectedActor);
  const pair=sheets.comparePortraitSheetEditions(...await Promise.all([inspect(before),inspect(after)]));
  const calibration={manifestSha256:shared};
  const fixed=(index,part)=>({
    ortak:part==="bas"?16:12,eklenen:4,cikarilan:3,once_kutu:[1,1,7,9],sonra_kutu:[1,1,8,9],
    dosya:`${String(index+1).padStart(2,"0")}-${part}.png`,bayt:400,
    sha256:(part==="bas"?"b":"c").repeat(64),
  });
  const docForPair={
    surum:1,profil:"ortak-kadraj-siluet-1",cift_sha256:shared,karakter:selectedActor,oyku_sha256:sha(source),
    once_glb_sha256:pair.before.glbSha256,sonra_glb_sha256:pair.after.glbSha256,
    genislik:320,yukseklik:320,gorunumler:pair.angles.map(({id},index)=>({kimlik:id,bas:fixed(index,"bas"),yuz:fixed(index,"yuz")})),
  };
  return { masks,docForPair,pair,calibration };
}

test("silhouette report requires its additional approval and both exact GLB and shared-camera proofs",async t=>{
  const {masks,docForPair,pair,calibration}=await boot(t);
  const check=(bytes,pin=sha(bytes))=>masks.inspectPortraitSilhouetteReport(asFile(fileName,bytes),pin,pair,calibration);
  const correct=emit(docForPair);
  const result=await check(correct);
  assert.equal(result.views.length,6);
  assert.deepEqual(result.views[0].bas.before,[1,1,7,9]);
  assert.equal(result.views[3].yuz.artifact.fileName,"04-yuz.png");
  assert.notEqual(result.views[5].bas.artifact.fileName,result.views[0].bas.artifact.fileName);
  assert.equal(result.views[5].bas.artifact.sha256,result.views[0].bas.artifact.sha256);
  await assert.rejects(check(correct,""),/64 karakterlik rapor izini/);
  await assert.rejects(check(correct,"0".repeat(64)),/not aldığın izle/);
  await assert.rejects(masks.inspectPortraitSilhouetteReport(asFile("../aura-portre-siluet.json",correct),sha(correct),pair,calibration),/Yalnız/);
  await assert.rejects(masks.inspectPortraitSilhouetteReport(asFile(fileName,correct),sha(correct),pair,
    {manifestSha256:"8".repeat(64)}),/onaylı ortak kadraj/);
  const oversized={name:fileName,size:32_769,arrayBuffer:()=>assert.fail("reports over budget should not be read")};
  await assert.rejects(masks.inspectPortraitSilhouetteReport(oversized,sha(correct),pair,calibration),/rapor sınırları/);
  for(const [edit,error] of [
    [r=>{r.yukseklik=321;},/biçimi desteklenmiyor/],
    [r=>{r.karakter="başka";},/onaylı ortak kadraj/],
    [r=>{[r.once_glb_sha256,r.sonra_glb_sha256]=[r.sonra_glb_sha256,r.once_glb_sha256];},/onaylı ortak kadraj/],
    [r=>{r.gorunumler.pop();},/altı sabit görünüm/],
    [r=>{r.gorunumler[1].kimlik="on";},/açı kimliği veya sırası/],
    [r=>{r.gorunumler[0].bas.once_kutu[0]=320;},/Önce sınırı/],
    [r=>{r.gorunumler[0].bas.once_kutu=[8,1,5,9];},/köşeleri ters/],
    [r=>{r.gorunumler[0].bas.sonra_kutu=[1,1,1,1];},/sınır kutuları uyumsuz/],
    [r=>{r.gorunumler[0].bas.ortak=0;r.gorunumler[0].bas.eklenen=0;},/sınır kutuları uyumsuz/],
    [r=>{r.gorunumler[0].bas.ortak=102_401;},/rapor sınırları/],
    [r=>{r.gorunumler[0].yuz.eklenen=55;},/sınır kutuları uyumsuz|baş silüeti alanını/],
    [r=>{r.gorunumler[1].bas.dosya="../02-bas.png";},/görüntü adı/],
    [r=>{r.gorunumler[1].bas.bayt=800_001;},/rapor sınırları/],
    [r=>{r.gorunumler[5].yuz.cikarilan=1;},/yalnız ışığı değişirken/],
    [r=>{r.gorunumler[5].bas.sha256="e".repeat(64);},/yalnız ışığı değişirken/],
  ]){
    const changed=structuredClone(docForPair);
    edit(changed);
    await assert.rejects(check(emit(changed)),error);
  }
  const duplicate=Buffer.from(correct.toString().replace('"genislik":320','"genislik":320,"\\u0067enislik":320'));
  await assert.rejects(check(duplicate),/yinelenen/);
});

test("stored mask recount uses four exact opaque palette classes and reconstructs inclusive bounds",async t=>{
  const {masks}=await boot(t);
  const pixels=new Uint8ClampedArray(320*320*4);
  function paint(x,y,color) {pixels.set(color,(320*y+x)*4);}
  for(let y=0;y<320;y++)for(let x=0;x<320;x++)paint(x,y,[19,26,35,255]);
  paint(13,20,[127,140,159,255]);paint(14,20,[127,140,159,255]);
  paint(14,21,[255,171,56,255]);paint(0,0,[255,171,56,255]);
  paint(3,9,[62,224,199,255]);paint(319,319,[62,224,199,255]);
  assert.deepEqual(masks.measurePortraitSilhouetteMask(pixels),
    {shared:2,added:2,removed:2,before:[0,0,14,21],after:[3,9,319,319]});
  assert.throws(()=>masks.measurePortraitSilhouetteMask(pixels.subarray(4)),/doğru boyutta/);
  paint(319,319,[62,224,199,1]);
  assert.throws(()=>masks.measurePortraitSilhouetteMask(pixels),/opak/);
  paint(319,319,[62,223,199,255]);
  assert.throws(()=>masks.measurePortraitSilhouetteMask(pixels),/desteklenmeyen bir piksel rengi/);
  for(const [x,y] of [[13,20],[14,20],[14,21],[0,0],[319,319]])paint(x,y,[19,26,35,255]);
  assert.throws(()=>masks.measurePortraitSilhouetteMask(pixels),/iki üretim de görünür/);
});

test("batch only reads allowed unique names, in report order, and isolates one invalid mask",async t=>{
  const {masks,docForPair,pair,calibration}=await boot(t);
  const bytes=emit(docForPair);
  const report=await masks.inspectPortraitSilhouetteReport(asFile(fileName,bytes),sha(bytes),pair,calibration);
  const select=name=>({name,size:400,arrayBuffer:()=>assert.fail("test verifier owns byte access")});
  const calls=[];
  const verified=new Blob(["verified"]);
  const batch=await masks.inspectPortraitMaskBatch([
    select("04-yuz.png"),select("01-yuz.png"),select("01-bas.png"),select("not-in-report.png"),
    select("portre-inceleme.html"),select("01-yuz.png"),select("02-bas.png"),
  ],report,()=>true,async (file,region)=>{
    calls.push(file.name);
    assert.equal(file.name,region.artifact.fileName);
    if(file.name==="02-bas.png") throw Error("not available");
    return verified;
  });
  assert.deepEqual(calls,["01-bas.png","02-bas.png","04-yuz.png"]);
  assert.equal(batch.skipped,2);
  assert.deepEqual([...batch.masks],[
    ["01-bas.png",{kind:"verified",blob:verified}],["01-yuz.png",{kind:"duplicate"}],
    ["02-bas.png",{kind:"invalid"}],["04-yuz.png",{kind:"verified",blob:verified}],
  ]);
});

test("too many masks reject before reading, and a retired review stops before next file",async t=>{
  const {masks,docForPair,pair,calibration}=await boot(t);
  const bytes=emit(docForPair);
  const report=await masks.inspectPortraitSilhouetteReport(asFile(fileName,bytes),sha(bytes),pair,calibration);
  const untouched={name:"01-bas.png",size:400,arrayBuffer:()=>assert.fail("unselected masks must not be read")};
  await assert.rejects(masks.inspectPortraitMaskBatch(Array(25).fill(untouched),report),/24 dosya/);
  let active=true;
  const calls=[];
  await masks.inspectPortraitMaskBatch([untouched,{...untouched,name:"01-yuz.png"}],report,()=>active,async file=>{
    calls.push(file.name);
    active=false;
    return new Blob();
  });
  assert.deepEqual(calls,["01-bas.png"]);
});
