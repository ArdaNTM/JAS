import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { asFile, makeSheet, sha } from "./fixtures/portrait-sheet-files.mjs";

const source=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
const buf=Uint8Array.from(source).buffer, actor="ipek", stamp="7".repeat(64),parent="6".repeat(64);
const emit=contents=>Buffer.from(JSON.stringify(contents)+"\n");

async function boot(t) {
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  const sheets=await server.ssrLoadModule("/src/spatial/storyPortraitReviewSheets.ts");
  const rgb=await server.ssrLoadModule("/src/spatial/storyPortraitMouthRgb.ts");
  const before=emit(makeSheet(source,actor).doc), next=JSON.parse(before);
  Object.assign(next.kaynak,{bildirim_sha256:"1".repeat(64),blend_sha256:"2".repeat(64),glb_sha256:"3".repeat(64)});
  const inspect=bytes=>sheets.inspectPortraitSheet(asFile(sheets.SHEET_MANIFEST,bytes),sha(bytes),buf,actor);
  const pair=sheets.comparePortraitSheetEditions(...await Promise.all([inspect(before),inspect(emit(next))]));
  const calibration={manifestSha256:stamp,targetUm:[0,-95000,1430000],
    frontAxesQ:[[1000000,0,0],[0,0,1000000]]};
  const image=(side,id)=>({fileName:side+"-"+id+".png",bytes:100,sha256:(side==="once"?"8":"9").repeat(64),
    width:224,height:172});
  const box=[[-20000,-120000,1350000],[20000,-70000,1380000]];
  const mouth={manifestSha256:parent,scale:72000,cropTarget:[0,-95000,1365000],boxes:[box,box],
    poses:["dinlen","a","e","m"].map(id=>({id,label:id,before:{image:image("once",id),parts:[]},after:{image:image("sonra",id),parts:[]}}))};
  const regions=rgb.projectMouthRgbRegions(mouth,calibration);
  const area=([l,t,r,b])=>(r-l)*(b-t), focus=area(regions.focus), ring=area(regions.outer)-focus;
  const stats=piksel=>({piksel,esik_ustu:0,tepe:0,yuzdelik95:0,ortalama_q:0});
  const makeReport=()=>({
    surum:1,profil:"ortak-kadraj-agiz-rgb-1",agiz_sha256:parent,cift_sha256:stamp,karakter:actor,oyku_sha256:sha(source),
    once_glb_sha256:pair.before.glbSha256,sonra_glb_sha256:pair.after.glbSha256,kare_genislik:224,kare_yukseklik:172,
    levha_genislik:456,levha_yukseklik:352,kanal_esigi:8,odak_payi:3,cevre_payi:8,
    bolgeler:{odak:[...regions.focus],cevre_disi:[...regions.outer]},
    bicimler:mouth.poses.map(({id,before,after})=>({kimlik:id,once_kare_sha256:before.image.sha256,sonra_kare_sha256:after.image.sha256,
      ham:{odak:stats(focus),cevre:stats(ring)},notre_gore:{odak:stats(focus),cevre:stats(ring)},
      levha:{dosya:id+"-rgb.png",bayt:100,sha256:"a".repeat(64)}})),
  });
  const approve=(doc,expected,name=rgb.MOUTH_RGB_NAME)=>{
    const bytes=emit(doc);
    return rgb.inspectMouthRgbProof(asFile(name,bytes),expected??sha(bytes),mouth,pair,calibration);
  };
  return {rgb,approve,makeReport,calibration,mouth};
}

test("a local RGB report must bind exact parent mouth receipt, crop projection and original frame proofs",async t=>{
  const {approve,makeReport}=await boot(t);
  const report=makeReport(), proven=await approve(report);
  assert.deepEqual(proven.regions,{focus:[46,36,178,136],outer:[38,28,186,144]});
  assert.deepEqual(proven.poses[0].frameFiles.map(item=>item.fileName),["once-dinlen.png","sonra-dinlen.png"]);
  assert.deepEqual(proven.poses[1].frameFiles.map(item=>item.fileName),["once-dinlen.png","sonra-dinlen.png","once-a.png","sonra-a.png"]);
  await assert.rejects(approve(report,"0".repeat(64)),/izi kayıtlı onayla/);
  await assert.rejects(approve(report,undefined,"agiz-rgb-inceleme.html"),/Yalnız/);
  for(const key of ["agiz_sha256","cift_sha256","oyku_sha256","once_glb_sha256","sonra_glb_sha256","karakter"]){
    const altered=makeReport();altered[key]="5".repeat(64);
    await assert.rejects(approve(altered),/ağız biçimi, ortak kadraj/);
  }
  for(const [mutate,message] of [
    [r=>r.bicimler.reverse(),/biçimi veya kare izleri/],
    [r=>{r.bolgeler.odak[0]++;},/yansıttığı ağız alanıyla/],
    [r=>{r.bolgeler.cevre_disi[3]++;},/yansıttığı ağız alanıyla/],
    [r=>{r.bicimler[1].once_kare_sha256="b".repeat(64);},/biçimi veya kare izleri/],
    [r=>{r.bicimler[1].levha.dosya="../a-rgb.png";},/levhasının adı/],
    [r=>{r.bicimler[1].levha.bayt=550001;},/tam sayı sınırında/],
    [r=>{r.bicimler[1].ham.odak.piksel++;},/piksel sayısıyla/],
    [r=>{r.bicimler[1].ham.odak.tepe=8;},/eşiği ve yüzdelik/],
    [r=>{r.bicimler[0].notre_gore.odak.tepe=1;},/kendi nötründen/],
  ]){
    const altered=makeReport();mutate(altered);
    await assert.rejects(approve(altered),message);
  }
});

test("whole atlas recount decodes signed baseline differences up to 510, exact outlines, gap and all pane pixels",async t=>{
  const {rgb}=await boot(t);
  const region={focus:[40,30,140,110],outer:[32,22,148,118]};
  const w=224,h=172,aw=456,ah=352;
  const image=color=>{
    const bytes=new Uint8ClampedArray(w*h*4);
    for(let i=0;i<bytes.length;i+=4)bytes.set([...color,255],i);
    return bytes;
  };
  const neutral0=image([0,0,0]),neutral1=image([255,0,0]),left=image([255,0,0]),right=image([0,0,0]);
  const atlas=new Uint8ClampedArray(aw*ah*4);
  const point=(x,y)=>(y*aw+x)*4;
  const within=(a,b,[l,t,r,d])=>a>=l&&a<r&&b>=t&&b<d;
  for(let y=0;y<ah;y++)for(let x=0;x<aw;x++){
    let shade=[13,19,26];
    const px=x>=232?x-232:x,py=y>=180?y-180:y;
    if(px<w&&py<h){
      if(y<h){
        shade=x<w?[255,0,0]:[0,0,0];
        if(within(px,py,region.focus)&&([40,139].includes(px)||[30,109].includes(py)))shade=[109,238,203];
        else if(within(px,py,region.outer)&&([32,147].includes(px)||[22,117].includes(py)))shade=[93,116,145];
      }else if(within(px,py,region.outer))shade=[247,91,83];
    }
    atlas.set([...shade,255],point(x,y));
  }
  const metrics=rgb.recountMouthRgbAtlas(neutral0,neutral1,left,right,atlas,region);
  assert.deepEqual(metrics.raw.focus,{pixels:8000,over:8000,peak:255,p95:255,meanMilli:255000});
  assert.deepEqual(metrics.relative.ring,{pixels:3136,over:3136,peak:510,p95:510,meanMilli:510000});
  for(const pixel of [point(224,0),point(0,177),point(40,30),point(10,10),point(272,210),point(40,210)]){
    atlas[pixel]^=1;
    assert.throws(()=>rgb.recountMouthRgbAtlas(neutral0,neutral1,left,right,atlas,region),/levhasının pikselleri/);
    atlas[pixel]^=1;
  }
  atlas[3]=0;
  assert.throws(()=>rgb.recountMouthRgbAtlas(neutral0,neutral1,left,right,atlas,region),/opak RGB/);
});

test("file selection fails closed on duplicates and missing exact local sources without reading any",async t=>{
  const {rgb,approve,makeReport}=await boot(t);
  const proof=await approve(makeReport()), pose=proof.poses[1];
  const local=name=>({name,size:100,arrayBuffer:()=>assert.fail("selection must not read bytes")});
  const selected=[local("a-rgb.png"),local("once-a.png"),local("agiz-rgb-inceleme.html"),local("sonra-a.png")];
  const checked=rgb.selectMouthRgbFiles(selected,pose);
  assert.equal(checked.ignored,1);
  assert.deepEqual(checked.missing,["once-dinlen.png","sonra-dinlen.png"]);
  assert.deepEqual(checked.entries.map(item=>item.asset.fileName),["once-a.png","sonra-a.png","a-rgb.png"]);
  assert.throws(()=>rgb.selectMouthRgbFiles([...selected,local("once-a.png")],pose),/aynı adlı PNG/);
  assert.throws(()=>rgb.selectMouthRgbFiles(Array(17).fill(local("diger.png")),pose),/16 dosya/);
  await assert.rejects(rgb.inspectMouthRgbAtlas(selected,pose,proof.regions,()=>true),/tümü gerekli/);
});

test("every mouth atlas pane maps the same source pixel, while seams and outside clicks never probe",async t=>{
  const {rgb}=await boot(t);
  const x=68,y=87;
  for(const [name,[ox,oy]] of Object.entries(rgb.MOUTH_RGB_PANE_OFFSETS)) {
    assert.deepEqual(rgb.projectMouthRgbPointer("all",(x+ox+.5)/456,(y+oy+.5)/352),[x,y]);
    assert.deepEqual(rgb.projectMouthRgbPointer(name,(x+.5)/224,(y+.5)/172),[x,y]);
  }
  for(const seam of [224,225,230,231]){
    assert.equal(rgb.projectMouthRgbPointer("all",(seam+.5)/456,80/352),null);
    assert.equal(rgb.projectMouthRgbPointer("all",(seam+.5)/456,280/352),null);
  }
  for(const seam of [172,173,178,179]){
    assert.equal(rgb.projectMouthRgbPointer("all",80/456,(seam+.5)/352),null);
    assert.equal(rgb.projectMouthRgbPointer("all",280/456,(seam+.5)/352),null);
  }
  for(const bad of [NaN,Infinity,-.1,1,1.1]){
    assert.equal(rgb.projectMouthRgbPointer("before",bad,.5),null);
    assert.equal(rgb.projectMouthRgbPointer("all",.5,bad),null);
  }
  assert.deepEqual(rgb.projectMouthRgbPointer("all",455.5/456,351.5/352),[223,171]);
  assert.deepEqual(rgb.projectMouthRgbPointer("all",223.5/456,171.5/352),[223,171]);
  assert.deepEqual(rgb.projectMouthRgbPointer("all",232.5/456,180.5/352),[0,0]);
});

test("keyboard probe step stays on bounded frame coordinates and rejects unrelated keys",async t=>{
  const {rgb}=await boot(t);
  assert.deepEqual(rgb.moveMouthRgbProbe([100,100],"ArrowUp"),[100,99]);
  assert.deepEqual(rgb.moveMouthRgbProbe([100,100],"ArrowDown",8),[100,108]);
  assert.deepEqual(rgb.moveMouthRgbProbe([7,3],"ArrowLeft",8),[0,3]);
  assert.deepEqual(rgb.moveMouthRgbProbe([222,170],"ArrowRight",8),[223,170]);
  assert.deepEqual(rgb.moveMouthRgbProbe([223,171],"ArrowDown"),[223,171]);
  assert.deepEqual(rgb.moveMouthRgbProbe([0,5],"ArrowUp",8),[0,0]);
  for(const [where,key,step] of [
    [[224,2],"ArrowLeft",1],[[1.5,2],"ArrowRight",1],[[2,172],"ArrowUp",1],[[2,1],"ArrowDown",2],
    [[2,1],"Space",1],[[2,1],"__proto__",1],[[2,1],"PageUp",8]
  ]) assert.equal(rgb.moveMouthRgbProbe(where,key,step),null);
});

test("owner mark JSON contains only exact approved actor/receipt and bounded categorized focus-local picks",async t=>{
  const {approve,makeReport}=await boot(t);
  const proof=await approve(makeReport());
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  const marks=await server.ssrLoadModule("/src/spatial/storyPortraitMouthMarks.ts");
  const e={pose:"e",topic:"malzeme",pixel:[25,33]};
  const a={pose:"a",topic:"kapanis",pixel:[25,33]};
  const exact=marks.encodeMouthMarks(proof,[e,a]);
  assert.deepEqual(JSON.parse(exact),{
    surum:1,karakter:"ipek",rgb_sha256:proof.manifestSha256,
    isaretler:[{bicim:"e",konu:"malzeme",konum:[25,33]},{bicim:"a",konu:"kapanis",konum:[25,33]}],
  });
  assert.equal(sha(emit(makeReport())),proof.manifestSha256);
  assert.throws(()=>marks.encodeMouthMarks(proof,[]),/bir ila altı/);
  assert.throws(()=>marks.encodeMouthMarks(proof,Array(7).fill(e)),/bir ila altı/);
  assert.throws(()=>marks.encodeMouthMarks(proof,[e,{...e,topic:"genel"}]),/ikinci kez/);
  for(const candidate of [
    {...e,pose:"o"},{...e,topic:"yorum"},{...e,pixel:[NaN,33]},{...e,pixel:[25.5,33]},
    {...e,pixel:[3,33]},{...e,pixel:[128,33]},{...e,pixel:[25,3]},{...e,pixel:[25,96]},
  ]) assert.throws(()=>marks.encodeMouthMarks(proof,[candidate]),/odak kutusunda/);
  for (const point of [[4,4],[127,95]])assert.equal(marks.acceptsMouthMarkPosition(proof.regions.focus,point),true);
  assert.throws(()=>marks.encodeMouthMarks({...proof,manifestSha256:"bad"},[e]),/Onaylı görüntü/);
  assert.equal(marks.canAddMouthMark([e],{...e,topic:"genel"}),"duplicate");
  assert.equal(marks.canAddMouthMark([e],a),"ok");
  assert.equal(marks.canAddMouthMark(Array(6).fill(e),a),"limit");
});
