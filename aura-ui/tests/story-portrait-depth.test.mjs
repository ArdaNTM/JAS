import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { asFile, makeSheet, sha } from "./fixtures/portrait-sheet-files.mjs";

const source=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
const buf=Uint8Array.from(source).buffer;
const actor="ipek";
const stamp="7".repeat(64);
const emit=contents=>Buffer.from(JSON.stringify(contents)+"\n");

async function boot(t) {
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  const sheets=await server.ssrLoadModule("/src/spatial/storyPortraitReviewSheets.ts");
  const depth=await server.ssrLoadModule("/src/spatial/storyPortraitDepth.ts");
  const before=emit(makeSheet(source,actor).doc), next=JSON.parse(before);
  Object.assign(next.kaynak,{bildirim_sha256:"1".repeat(64),blend_sha256:"2".repeat(64),glb_sha256:"3".repeat(64)});
  const inspect=bytes=>sheets.inspectPortraitSheet(asFile(sheets.SHEET_MANIFEST,bytes),sha(bytes),buf,actor);
  const pair=sheets.comparePortraitSheetEditions(...await Promise.all([inspect(before),inspect(emit(next))]));
  const makeReport=()=>({
    surum:1, profil:"ortak-kadraj-derinlik-1", cift_sha256:stamp, karakter:actor, oyku_sha256:sha(source),
    once_glb_sha256:pair.before.glbSha256, sonra_glb_sha256:pair.after.glbSha256,
    genislik:320, yukseklik:320, birim:"0.1mm", esik_q:3,
    gorunumler:pair.angles.map(({id},index)=>{
      const stem=`${String(index+1).padStart(2,"0")}-derinlik`;
      return { kimlik:id, ortak:500, sabit:499, yaklasan:1, uzaklasan:0, yalniz_once:1, yalniz_sonra:1,
        ortanca_q:0, en_yakin_q:5, en_uzak_q:0,
        goruntu:{dosya:stem+".png",bayt:100,sha256:"8".repeat(64)},
        veri:{dosya:stem+".i16",bayt:204800,sha256:"9".repeat(64)},
      };
    }),
  });
  const approve=(doc,expected)=>{const bytes=emit(doc);
    return depth.inspectPortraitDepthReport(asFile(depth.PORTRAIT_DEPTH_REPORT,bytes),expected??sha(bytes),pair,{manifestSha256:stamp});};
  return { depth, approve, makeReport };
}

test("only a distinct exact report bound to ordered actor, story, camera and two editions may describe depth",async t=>{
  const {approve,makeReport}=await boot(t);
  const report=makeReport();
  const result=await approve(report);
  assert.equal(result.views.length,6);
  assert.equal(result.views[3].data.fileName,"04-derinlik.i16");
  assert.equal(result.views[5].data.sha256,result.views[0].data.sha256);
  await assert.rejects(approve(report,"0".repeat(64)),/iz/);
  for(const key of ["oyku_sha256","cift_sha256","once_glb_sha256","sonra_glb_sha256","karakter"]){
    const altered=makeReport(); altered[key]="1".repeat(64);
    await assert.rejects(approve(altered),/ortak kadraj ve iki üretimle eşleşmiyor/);
  }
  for(const [path,value] of [
    ["birim","cm"],["esik_q",0],["genislik",1000],["surum",2],
  ]) {
    const altered=makeReport(); altered[path]=value;
    await assert.rejects(approve(altered),/biçimi desteklenmiyor/);
  }
  for(const [key,value,reason] of [
    ["ortak",501,/sayım/],["ortanca_q",-9,/sayım/],["yalniz_once",102400,/sayım/],["en_yakin_q",2,/sayım/],
    ["kimlik","sol-profil",/açı/],["gizli","değer",/alan/],
  ]) {
    const altered=makeReport(); altered.gorunumler[0][key]=value;
    await assert.rejects(approve(altered),reason);
  }
  const differentForm=makeReport();
  differentForm.gorunumler[5].veri.sha256="6".repeat(64);
  await assert.rejects(approve(differentForm),/Yalnız ışığı değişen/);
  const file=makeReport();file.gorunumler[0].goruntu.dosya="run.html";
  await assert.rejects(approve(file),/bu açıya ait değil/);
});

test("signed LE samples enforce pixel classifications, low median, maxima, common count and every RGBA pixel",async t=>{
  const {depth}=await boot(t);
  const bytes=new ArrayBuffer(204800);
  const view=new DataView(bytes);
  const rgba=new Uint8ClampedArray(409600);
  for(let i=0;i<102400;i++){
    const value=i<250 ? -3 : i<500 ? 3 : i===500 ? -32767 : i===501 ? 32767 : -32768;
    view.setInt16(i*2,value,true);
    const color=depth.depthPixelColor(value);
    rgba.set([color >>> 16,(color >>> 8)&255,color&255,255],i*4);
  }
  assert.deepEqual(depth.inspectPortraitDepthValues(bytes,rgba),{
    ortak:500,sabit:0,yaklasan:250,uzaklasan:250,yalniz_once:1,yalniz_sonra:1,ortanca_q:-3,en_yakin_q:3,en_uzak_q:3,
  });
  for (const [q,rgb] of [[-32768,0x131a23],[-32767,0xf9ca4f],[32767,0xd290ee],[2,0x728192],[-2,0x728192],
    [3,0xf99574],[9,0xf99574],[10,0xf46757],[29,0xf46757],[30,0xdc3a43],[-3,0x84ccd9],
    [-9,0x84ccd9],[-10,0x41aecf],[-29,0x41aecf],[-30,0x1a79af]]) assert.equal(depth.depthPixelColor(q),rgb);
  rgba[3]=0;
  assert.throws(()=>depth.inspectPortraitDepthValues(bytes,rgba),/PNG renkleri/);
  assert.throws(()=>depth.inspectPortraitDepthValues(bytes.slice(0,-2)),/320 × 320/);
  view.setInt16(0,3201,true);
  assert.throws(()=>depth.inspectPortraitDepthValues(bytes),/geçersiz işaretli/);
  view.setInt16(0,-32768,true);
  assert.throws(()=>depth.inspectPortraitDepthValues(bytes),/yeterli ortak/);
});
