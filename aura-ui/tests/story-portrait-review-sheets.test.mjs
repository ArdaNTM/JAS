import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { asFile, makeSheet, paintPng, pngChunk, sha } from "./fixtures/portrait-sheet-files.mjs";

const source=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
const story=Uint8Array.from(source).buffer;
const manifestName="aura-portre-inceleme.json";
const actor="ipek";
const {doc,files}=makeSheet(source,actor);
const named=(payload,name=manifestName)=>asFile(name,payload);
const fresh=()=>structuredClone(doc);
const boot=async t=>{
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  return server.ssrLoadModule("/src/spatial/storyPortraitReviewSheets.ts");
};

test("six ordered native views are joined to exact story bytes, chosen actor and explicitly approved digest", async t=>{
  const api=await boot(t);
  const bytes=files.get(manifestName), picked=named(bytes);
  const approve=sha(bytes);
  const result=await api.inspectPortraitSheet(picked,approve,story,actor);
  assert.equal(result.views.length,6);
  assert.equal(result.contact.width,1008);
  assert.equal(result.storySha256,sha(source));
  assert.equal(result.manifestSha256,approve);
  assert.equal(result.glbSha256,doc.kaynak.glb_sha256);
  assert.deepEqual(result.views.map(x=>[x.id,x.fileName]),doc.kareler.map(x=>[x.kimlik,x.dosya]));
  for(const hash of ["", "0".repeat(64),approve.slice(1),approve.toUpperCase()]){
    await assert.rejects(api.inspectPortraitSheet(picked,hash,story,actor),/teslim izi/);
  }
  await assert.rejects(api.inspectPortraitSheet(picked,approve,story,"jale"),/seçili öykü ve karakterle/);
  await assert.rejects(api.inspectPortraitSheet(picked,approve,story,"yok"),/ait bir karakter seç/);
  const changed=Uint8Array.from(Buffer.concat([source,Buffer.from(" ")])).buffer;
  await assert.rejects(api.inspectPortraitSheet(picked,approve,changed,actor),/seçili öykü ve karakterle/);
  await assert.rejects(api.inspectPortraitSheet(named(bytes,"portre-inceleme.html"),approve,story,actor),/Yalnız aura-portre-inceleme/);
  const tooBig={name:manifestName,size:32_769,arrayBuffer:()=>assert.fail("oversized reads are forbidden")};
  await assert.rejects(api.inspectPortraitSheet(tooBig,approve,story,actor),/yerel sınırı/);
  const replaced={...picked,arrayBuffer:async()=>new ArrayBuffer(16)};
  await assert.rejects(api.inspectPortraitSheet(replaced,approve,story,actor),/okunurken/);
});

test("even a matching owner digest cannot approve unsafe records, paths, duplicates or resolution drift",async t=>{
  const api=await boot(t);
  const cases=[
    [x=>{x.betki=true;},/beklenmeyen/],
    [x=>{x.surum=2;},/desteklenmiyor/],
    [x=>{x.kaynak.yetki=true;},/beklenmeyen/],
    [x=>{x.kaynak.blend_sha256="X".repeat(64);},/geçersiz bir dosya izi/],
    [x=>{x.kareler[0].dosya="../01-on.png";},/Kare adı/],
    [x=>{x.kareler[0].genislik=16000;},/çözünürlüğü/],
    [x=>{x.kareler[0].bayt=8_000_001;},/boyutu/],
    [x=>{x.kareler[0].bayt=15;},/boyutu/],
    [x=>{x.kareler.pop();},/Altı sabit/],
    [x=>{[x.kareler[0],x.kareler[1]]=[x.kareler[1],x.kareler[0]];},/sırası/],
    [x=>{x.levha.dosya="https://invalid.example/";},/Kare adı/],
    [x=>{x.indeks.dosya="başka.html";},/Yerel dizin kaydı/],
  ];
  for (const [invalid,error] of cases){
    const mutated=fresh();
    invalid(mutated);
    const raw=Buffer.from(JSON.stringify(mutated));
    await assert.rejects(api.inspectPortraitSheet(named(raw),sha(raw),story,actor),error);
  }
  const repeated=Buffer.from(JSON.stringify(doc).replace('"surum":1','"surum":1,"\\u0073urum":1'));
  await assert.rejects(api.inspectPortraitSheet(named(repeated),sha(repeated),story,actor),/yinelenen/);
});

test("a chosen still PNG must match name, bounded packed format, dimensions and exact approved bytes",async t=>{
  const api=await boot(t);
  const manifest=files.get(manifestName);
  const proof=await api.inspectPortraitSheet(named(manifest),sha(manifest),story,actor);
  const view=proof.views[0], approved=files.get(view.fileName);
  const blob=await api.inspectPortraitSheetPng(named(approved,view.fileName),view);
  assert.equal(blob.type,"image/png");
  assert.equal(blob.size,approved.byteLength);
  await assert.rejects(api.inspectPortraitSheetPng(named(approved,"same-bytes-renamed.png"),view),/Yalnız 01-on.png/);
  const another=files.get(proof.views[1].fileName);
  await assert.rejects(api.inspectPortraitSheetPng(named(another,view.fileName),view),/boyutu|izi/);
  const edited=Buffer.from(approved);
  // Change a CRC octet while preserving the container header, resolution, and size.
  edited[edited.length-1]^=1;
  await assert.rejects(api.inspectPortraitSheetPng(named(edited,view.fileName),view),/izi onaylı kareyle/);
  for(const invalid of [
    paintPng(321,320,[1,2,3]),
    paintPng(320,320,[1,2,3],[pngChunk("acTL",Buffer.alloc(8))]),
    paintPng(320,320,[1,2,3],[pngChunk("sHEX") ,pngChunk("BADX")]),
    Buffer.concat([approved,Buffer.from("trailing")]),
    approved.subarray(0,-12),
  ]){
    const fabricated={...view,bytes:invalid.byteLength,sha256:sha(invalid)};
    await assert.rejects(api.inspectPortraitSheetPng(named(invalid,view.fileName),fabricated),/çözünürlükte geçerli bir durağan PNG/);
  }
  const contact=files.get(proof.contact.fileName);
  const wide=await api.inspectPortraitSheetPng(named(contact,proof.contact.fileName),proof.contact);
  assert.equal(wide.size,contact.byteLength);
});

test("before/after pairs two independently pinned productions only, at each same named angle",async t=>{
  const api=await boot(t);
  const original=files.get(manifestName);
  const before=await api.inspectPortraitSheet(named(original),sha(original),story,actor);
  const amended=fresh();
  amended.kaynak.bildirim_sha256="1".repeat(64);
  amended.kaynak.blend_sha256="2".repeat(64);
  amended.kaynak.glb_sha256="3".repeat(64);
  const png=paintPng(320,320,[221,103,84]);
  amended.kareler[0].bayt=png.byteLength;
  amended.kareler[0].sha256=sha(png);
  const later=Buffer.from(JSON.stringify(amended)+"\n");
  const after=await api.inspectPortraitSheet(named(later),sha(later),story,actor);
  const pair=api.comparePortraitSheetEditions(before,after);
  assert.equal(pair.angles.length,6);
  assert.notEqual(pair.before.assetManifestSha256,pair.after.assetManifestSha256);
  assert.deepEqual(pair.angles.map(angle=>[angle.id,angle.before.id,angle.after.id]),before.views.map(row=>[row.id,row.id,row.id]));
  assert.equal(pair.angles[0].before.fileName,pair.angles[0].after.fileName);
  assert.notEqual(pair.angles[0].before.sha256,pair.angles[0].after.sha256);
  assert.equal((await api.inspectPortraitSheetPng(named(png,"01-on.png"),pair.angles[0].after)).size,png.byteLength);
  await assert.rejects(api.inspectPortraitSheetPng(named(png,"01-on.png"),pair.angles[0].before),/boyutu|izi/);
  const identical=clone=>api.comparePortraitSheetEditions(before,clone);
  for(const key of ["manifestSha256","assetManifestSha256","blendSha256","glbSha256"]){
    assert.throws(()=>identical({...after,[key]:before[key]}),/aynı üretimin kopyasını/);
  }
  assert.throws(()=>identical({...after,actor:"jale"}),/aynı seçili karaktere ve aynı öyküye/);
  assert.throws(()=>identical({...after,storySha256:"4".repeat(64)}),/aynı seçili karaktere ve aynı öyküye/);
  assert.throws(()=>identical({...after,views:[after.views[1],after.views[0],...after.views.slice(2)]}),/aynı sabit açı/);
  assert.throws(()=>identical({...after,views:[{...after.views[0],width:319},...after.views.slice(1)]}),/aynı sabit açı/);
});

test("optional calibration receipt is bound independently to both ordered editions and a closed quantized rig profile",async t=>{
  const api=await boot(t);
  const original=files.get(manifestName), amended=fresh();
  amended.kaynak.bildirim_sha256="1".repeat(64);
  amended.kaynak.blend_sha256="2".repeat(64);
  amended.kaynak.glb_sha256="3".repeat(64);
  const afterBytes=Buffer.from(JSON.stringify(amended)+"\n");
  const [before,after]=await Promise.all([
    api.inspectPortraitSheet(named(original),sha(original),story,actor),
    api.inspectPortraitSheet(named(afterBytes),sha(afterBytes),story,actor),
  ]);
  const pair=api.comparePortraitSheetEditions(before,after);
  const edition=row=>({
    makbuz_sha256:row.manifestSha256,bildirim_sha256:row.assetManifestSha256,glb_sha256:row.glbSha256,
  });
  const doc={
    surum:1,profil:"ortak-kadraj-portre-1",karakter:actor,oyku_sha256:before.storySha256,
    once:edition(before),sonra:edition(after),kadraj:{
      hedef_um:[0,6000,1550000],olcek_um:314000,
      kameralar:pair.angles.map(angle=>({kimlik:angle.id,matris_q:[0,0,0,1000000,1000000,0,0,0,0,1000000,0,1000000,0,0,0,1000000],
        isiklar:[[1500000,780000,1600000],[-1000000,0,1700000],[1200000,584000,2000000]]
          .map(konum_um=>({konum_um,guc_q:15000000,boyut_um:400000}))})),
    },
  };
  const emit=(shape=doc)=>Buffer.from(JSON.stringify(shape)+"\n");
  const manifest=emit(), file=named(manifest,api.SHEET_PAIR_MANIFEST);
  const inspect=(bytes,pin=sha(bytes))=>api.inspectPortraitSharedCalibration(named(bytes,api.SHEET_PAIR_MANIFEST),pin,pair);
  const approvedCalibration=JSON.parse(manifest).kadraj;
  const front=approvedCalibration.kameralar[0].matris_q;
  assert.deepEqual(await inspect(manifest),{manifestSha256:sha(manifest),targetUm:approvedCalibration.hedef_um,
    frontAxesQ:[[front[0],front[4],front[8]],[front[1],front[5],front[9]]]});
  await assert.rejects(inspect(manifest,"0".repeat(64)),/not aldığın izle/);
  await assert.rejects(inspect(manifest,""),/64 karakterlik izi/);
  await assert.rejects(api.inspectPortraitSharedCalibration(named(manifest,"portre-inceleme.html"),sha(manifest),pair),
    /Yalnız aura-portre-cifti.json/);
  await assert.rejects(api.inspectPortraitSharedCalibration(file,sha(manifest),api.comparePortraitSheetEditions(after,before)),
    /Önce kadraj kaynağı/);
  const policies=[
    [r=>{r.yetki=true;},/beklenmeyen/],
    [r=>{r.profil="başka";},/desteklenmiyor/],
    [r=>{r.karakter="jale";},/karakterle/],
    [r=>{r.oyku_sha256="4".repeat(64);},/öykü ve karakterle/],
    [r=>{[r.once,r.sonra]=[r.sonra,r.once];},/Önce kadraj kaynağı/],
    [r=>{r.once.makbuz_sha256=sha(afterBytes);},/Önce kadraj kaynağı/],
    [r=>{r.once.glb_sha256=after.glbSha256;},/Önce kadraj kaynağı/],
    [r=>{r.sonra.bildirim_sha256=before.assetManifestSha256;},/Sonra kadraj kaynağı/],
    [r=>{r.kadraj.hedef_um[0]=1.01;},/Kadraj hedefi/],
    [r=>{r.kadraj.hedef_um[0]=170000;},/portre sınırının dışında/],
    [r=>{r.kadraj.hedef_um[2]=630000;},/portre sınırının dışında/],
    [r=>{r.kadraj.olcek_um=0;},/Kadraj ölçeği/],
    [r=>{r.kadraj.olcek_um=139999;},/Kadraj ölçeği/],
    [r=>{r.kadraj.olcek_um=990001;},/Kadraj ölçeği/],
    [r=>{r.kadraj.olcek_um=-1;},/Kadraj ölçeği/],
    [r=>{r.kadraj.kameralar.pop();},/altı sabit kamera/],
    [r=>{r.kadraj.kameralar[0].kimlik=r.kadraj.kameralar[1].kimlik;},/kamera kimliği veya sırası/],
    [r=>{r.kadraj.kameralar[0].matris_q.pop();},/Kamera matrisi/],
    [r=>{r.kadraj.kameralar[0].matris_q[0]=6_000_001;},/Kamera matrisi/],
    [r=>{r.kadraj.kameralar[0].matris_q[15]=999999;},/sabit dönüşüm/],
    [r=>{r.kadraj.kameralar[0].isiklar[0].konum_um.push(1);},/Işık konumu/],
    [r=>{r.kadraj.kameralar[0].isiklar[0].guc_q="yüksek";},/Işık gücü/],
    [r=>{r.kadraj.kameralar[0].isiklar[0].guc_q=300000001;},/Işık gücü/],
    [r=>{r.kadraj.kameralar[0].isiklar[0].boyut_um=0;},/Işık boyutu/],
    [r=>{r.kadraj.kameralar[0].isiklar[0].boyut_um=2000001;},/Işık boyutu/],
    [r=>{r.kadraj.kameralar[0].isiklar[0].hex="#ffffff";},/beklenmeyen/],
    [r=>{r.kadraj.kameralar[0].isiklar.pop();},/üç ışık/],
  ];
  for(const [mutate,error] of policies){
    const changed=structuredClone(doc);
    mutate(changed);
    await assert.rejects(inspect(emit(changed)),error);
  }
  const duplicate=Buffer.from(manifest.toString().replace('"olcek_um":314000',
    '"olcek_um":314000,"\\u006flcek_um":314000'));
  await assert.rejects(inspect(duplicate),/yinelenen/);
});
