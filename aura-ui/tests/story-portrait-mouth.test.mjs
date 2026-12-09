import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { asFile, makeSheet, sha } from "./fixtures/portrait-sheet-files.mjs";

const source=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
const buf=Uint8Array.from(source).buffer, actor="ipek", stamp="7".repeat(64);
const emit=contents=>Buffer.from(JSON.stringify(contents)+"\n");

async function boot(t) {
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  const sheets=await server.ssrLoadModule("/src/spatial/storyPortraitReviewSheets.ts");
  const mouth=await server.ssrLoadModule("/src/spatial/storyPortraitMouth.ts");
  const before=emit(makeSheet(source,actor).doc), next=JSON.parse(before);
  Object.assign(next.kaynak,{bildirim_sha256:"1".repeat(64),blend_sha256:"2".repeat(64),glb_sha256:"3".repeat(64)});
  const inspect=bytes=>sheets.inspectPortraitSheet(asFile(sheets.SHEET_MANIFEST,bytes),sha(bytes),buf,actor);
  const pair=sheets.comparePortraitSheetEditions(...await Promise.all([inspect(before),inspect(emit(next))]));
  const box=[[-20000,-120000,1350000],[20000,-70000,1380000]];
  const base={manifestSha256:stamp,targetUm:[0,-80000,1430000]};
  const makeReport=()=>({
    surum:1, profil:"ortak-kadraj-agiz-bicimi-1", cift_sha256:stamp, karakter:actor, oyku_sha256:sha(source),
    once_glb_sha256:pair.before.glbSha256, sonra_glb_sha256:pair.after.glbSha256, genislik:224, yukseklik:172,
    birim:"0.1mm",esik_q:3,kadraj:{kutular_um:[structuredClone(box),structuredClone(box)],hedef_um:[0,-95000,1365000],olcek_um:72000},
    bicimler:mouth.MOUTH_POSES.map(([kimlik])=>{
      const record=side=>({
        kare:{dosya:side+"-"+kimlik+".png",bayt:100,sha256:"8".repeat(64)},
        aglar:kimlik==="dinlen"?{}:Object.fromEntries(mouth.MOUTH_PARTS.map(([id])=>[id,{
          vektor:{dosya:side+"-"+kimlik+"-"+id+".i16",bayt:240,sha256:"9".repeat(64)},
          nokta:40,hareketli:21,ortanca_q:3,tepe_q:5,en_az_q:[-3,-2,0],en_cok_q:[1,4,2],
        }])),
      });
      return {kimlik,once:record("once"),sonra:record("sonra")};
    }),
  });
  const approve=(doc,expected,name=mouth.MOUTH_REPORT_NAME,calibration=base)=>{
    const bytes=emit(doc);
    return mouth.inspectPortraitMouthProof(asFile(name,bytes),expected??sha(bytes),pair,calibration);
  };
  return { mouth, approve, makeReport, base };
}

test("mouth receipt pins both authored editions, exact crop and four ordered neutral/posed frames",async t=>{
  const {approve,makeReport,base}=await boot(t);
  const report=makeReport(), verified=await approve(report);
  assert.deepEqual(verified.poses.map(item=>item.id),["dinlen","a","e","m"]);
  assert.deepEqual(verified.poses[0].before.parts,[]);
  assert.equal(verified.poses[3].after.parts[2].data.fileName,"sonra-m-lip-seam.i16");
  assert.deepEqual(verified.cropTarget,[0,-95000,1365000]);
  await assert.rejects(approve(report,"0".repeat(64)),/izi kayıtlı onayla/);
  await assert.rejects(approve(report,undefined,"agiz-inceleme.html"),/Yalnız/);
  await assert.rejects(approve(report,undefined,undefined,{...base,targetUm:[200000,0,1100000]}),/ortak baş bölgesi/);
  for(const key of ["cift_sha256","oyku_sha256","once_glb_sha256","sonra_glb_sha256","karakter"]){
    const altered=makeReport();altered[key]="5".repeat(64);
    await assert.rejects(approve(altered),/ortak kadraj ve iki üretimle/);
  }
  for(const [mutate,message] of [
    [r=>r.bicimler.reverse(),/kimliği veya sırası/],
    [r=>{r.kadraj.olcek_um++;},/ortak baş bölgesi/],
    [r=>{r.kadraj.hedef_um[1]++;},/ortak baş bölgesi/],
    [r=>{r.kadraj.kutular_um[0][0][0]=20000;},/köşeleri geçersiz/],
    [r=>{r.bicimler[0].once.aglar["lip-upper"]=r.bicimler[1].once.aglar["lip-upper"];},/eksik alan/],
    [r=>{r.bicimler[1].once.kare.dosya="../once-a.png";},/dosya adı/],
    [r=>{r.bicimler[1].once.kare.bayt=175001;},/aralığın dışında/],
    [r=>{r.bicimler[1].once.aglar["lip-upper"].vektor.bayt=242;},/aralığın dışında/],
    [r=>{r.bicimler[2].once.aglar["lip-upper"].en_az_q[0]=2;},/birbiriyle uyuşmuyor/],
    [r=>{r.bicimler[2].once.aglar["lip-upper"].hareketli=20;},/birbiriyle uyuşmuyor/],
    [r=>{r.bicimler[2].once.aglar["lip-upper"].nokta=41;r.bicimler[2].once.aglar["lip-upper"].vektor.bayt=246;},/ağ noktası sayısı/],
  ]){
    const altered=makeReport();mutate(altered);
    await assert.rejects(approve(altered),message);
  }
});

test("signed LE vector evidence measures the exact threshold, lower median, peak and each axis",async t=>{
  const {mouth,approve,makeReport}=await boot(t);
  const bytes=new ArrayBuffer(240), data=new DataView(bytes);
  for(let i=19;i<40;i++){
    const [x,y,z]=i===19?[1,-2,2]:[-3,4,0];
    data.setInt16(i*6,x,true);
    data.setInt16(i*6+2,y,true);
    data.setInt16(i*6+4,z,true);
  }
  const exact={points:40,moved:21,median:3,peak:5,low:[-3,-2,0],high:[1,4,2]};
  assert.deepEqual(mouth.measureMouthVectors(bytes),exact);
  const saved=Buffer.from(bytes);
  const report=makeReport(), stamp=sha(saved);
  for(const side of ["once","sonra"]) report.bicimler[1][side].aglar["lip-upper"].vektor.sha256=stamp;
  const proof=await approve(report), entry=proof.poses[1];
  const before=asFile(entry.before.parts[0].data.fileName,saved), after=asFile(entry.after.parts[0].data.fileName,saved);
  await mouth.inspectMouthVectorPair(before,after,entry.before.parts[0],entry.after.parts[0],()=>true);
  await assert.rejects(mouth.inspectMouthVectorPair(before,after,entry.before.parts[0],entry.after.parts[1],()=>true),
    /aynı ağız ağını/);
  const forged={...entry.before.parts[0],measures:{...exact,peak:6}};
  await assert.rejects(mouth.inspectMouthVectorPair(before,after,forged,entry.after.parts[0],()=>true),/ölçümleri onaylı raporla/);
  let live=true;
  const earlier={...before,arrayBuffer:async()=>{live=false;return bytes;}};
  const untouched={...after,arrayBuffer:()=>assert.fail("old scope cannot read its second vector table")};
  await assert.rejects(mouth.inspectMouthVectorPair(earlier,untouched,entry.before.parts[0],entry.after.parts[0],()=>live),
    /durduruldu/);
  assert.throws(()=>mouth.measureMouthVectors(bytes.slice(0,-1)),/ikili kayıt boyutunda/);
  data.setInt16(0,501,true);
  assert.throws(()=>mouth.measureMouthVectors(bytes),/işaretli eksen sınırını/);
  data.setInt16(0,500,true);data.setInt16(2,-500,true);data.setInt16(4,500,true);
  assert.equal(mouth.measureMouthVectors(bytes).peak,866);
});
