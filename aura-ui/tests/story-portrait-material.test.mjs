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
  const material=await server.ssrLoadModule("/src/spatial/storyPortraitMaterial.ts");
  const before=emit(makeSheet(source,actor).doc), next=JSON.parse(before);
  Object.assign(next.kaynak,{bildirim_sha256:"1".repeat(64),blend_sha256:"2".repeat(64),glb_sha256:"3".repeat(64)});
  const inspect=bytes=>sheets.inspectPortraitSheet(asFile(sheets.SHEET_MANIFEST,bytes),sha(bytes),buf,actor);
  const pair=sheets.comparePortraitSheetEditions(...await Promise.all([inspect(before),inspect(emit(next))]));
  const makeReport=()=>({
    surum:1, profil:"ortak-kadraj-portre-malzeme-1", cift_sha256:stamp, karakter:actor, oyku_sha256:sha(source),
    once_glb_sha256:pair.before.glbSha256, sonra_glb_sha256:pair.after.glbSha256, genislik:128, yukseklik:128,
    kanal_esigi:3,pbr_boleni:1000000,
    alanlar:material.MATERIAL_ROLES.map(([kimlik],index)=>{
      const h=kimlik==="hair", stem=String(index+1).padStart(2,"0");
      return {kimlik,degisen:h?["renk_q"]:[],
        once:{pbr:{renk_q:[1,2,3],puruz_q:500000,metalik_q:0},
          numune:{dosya:stem+"-once.png",bayt:100,sha256:"8".repeat(64)}},
        sonra:{pbr:{renk_q:h?[9,2,3]:[1,2,3],puruz_q:500000,metalik_q:0},
          numune:{dosya:stem+"-sonra.png",bayt:100,sha256:(h?"9":"8").repeat(64)}},
        numune_farki:{ornek:4096,esik_ustu:h?4096:0,tepe:h?3:0,ortalama_q:h?3000:0,
          once_rgb:[9,10,11],sonra_rgb:h?[12,10,11]:[9,10,11]},
      };
    }),
  });
  const approve=(doc,expected,name=material.PORTRAIT_MATERIAL_REPORT)=>{
    const bytes=emit(doc);
    return material.inspectPortraitMaterialReport(asFile(name,bytes),expected??sha(bytes),pair,{manifestSha256:stamp});
  };
  return { material, approve, makeReport, pair };
}

test("material proof pins exact camera and both ordered editions, fixed names and schema",async t=>{
  const {approve,makeReport}=await boot(t);
  const report=makeReport(), approved=await approve(report);
  assert.deepEqual(approved.regions.map(({id})=>id),["face","hair","brow","lid","iris","lip-upper","lip-lower","concha"]);
  assert.deepEqual(approved.regions[1].changed,["renk_q"]);
  assert.equal(approved.regions[1].after.image.fileName,"02-sonra.png");
  await assert.rejects(approve(report,"0".repeat(64)),/izi kayıtlı onayla/);
  await assert.rejects(approve(report,undefined,"malzeme-inceleme.html"),/Yalnız/);
  for(const key of ["cift_sha256","oyku_sha256","once_glb_sha256","sonra_glb_sha256","karakter"]){
    const altered=makeReport();altered[key]="5".repeat(64);
    await assert.rejects(approve(altered),/ortak kadraj ve iki üretimle/);
  }
  for(const [key,value] of [["surum",2],["genislik",129],["kanal_esigi",2],["pbr_boleni",256]]){
    const altered=makeReport();altered[key]=value;
    await assert.rejects(approve(altered),/biçimi desteklenmiyor/);
  }
  for(const [mutate,message] of [
    [r=>r.alanlar.reverse(),/kimliği veya sırası/],
    [r=>{r.alanlar[1].degisen=[];},/değişikliği listesi/],
    [r=>{r.alanlar[0].sonra.numune.sha256="a".repeat(64);},/aynı olması gerekir/],
    [r=>{r.alanlar[1].once.numune.dosya="../02-once.png";},/PNG adı/],
    [r=>{r.alanlar[1].once.numune.bayt=96001;},/aralığın dışında/],
    [r=>{r.alanlar[1].sonra.pbr.metalik_q=false;},/aralığın dışında/],
    [r=>{r.alanlar[1].sonra.pbr.renk_q=[0,0,1000001];},/aralığın dışında/],
    [r=>{r.alanlar[1].numune_farki.esik_ustu=9000;},/aralığın dışında/],
    [r=>{r.alanlar[1].numune_farki.ortalama_q=2999;},/birbiriyle uyuşmuyor/],
    [r=>{r.alanlar[1].numune_farki.ornek=1;},/merkez pikseli/],
    [r=>{r.alanlar[1].numune_farki.aux="photo";},/eksik alan/],
  ]){
    const altered=makeReport();mutate(altered);
    await assert.rejects(approve(altered),message);
  }
});

test("swatch evidence audits only 64×64 center RGB, with all pixels opaque and ties-to-even",async t=>{
  const {material}=await boot(t);
  const before=new Uint8ClampedArray(128*128*4);
  const after=new Uint8ClampedArray(before.length);
  for(let y=0;y<128;y++) for(let x=0;x<128;x++){
    const i=4*(y*128+x);
    const inner=x>=32&&x<96&&y>=32&&y<96;
    const odd=x%2;
    before.set(inner?[10+odd,21+odd,34,255]:[0,0,0,255],i);
    after.set(inner?[19+odd,21+odd,35,255]:[255,255,255,255],i);
  }
  assert.deepEqual(material.measurePortraitMaterialSamples(before,after),{
    before:[10,22,34],after:[20,22,35],above:4096,peak:9,meanMilli:9000,
  });
  const edge=(32*128+32)*4;
  after[edge]=13;
  assert.equal(material.measurePortraitMaterialSamples(before,after).above,4096);
  after[edge]=12;
  assert.equal(material.measurePortraitMaterialSamples(before,after).above,4095);
  assert.throws(()=>material.measurePortraitMaterialSamples(before,after.slice(4)),/128 × 128/);
  before[3]=0;
  assert.throws(()=>material.measurePortraitMaterialSamples(before,after),/opak/);
});
