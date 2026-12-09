import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "vite";

const encode=data=>new TextEncoder().encode(JSON.stringify(data)+"\n").buffer;
const sha=raw=>createHash("sha256").update(new Uint8Array(raw)).digest("hex");
const stamp=letter=>letter.repeat(64);
const transfer={name:"Nisan",id:"rol-1",role:"İz sürücü",location:"cati"};
const withOtherRoom={name:"Bora",id:"rol-2",role:"Arşivci",location:"avlu"};
const resident={name:"Derya",id:"rol-3",role:"Saatçi",location:"atolye"};
const scene=(packageNo,room,name,x,z)=>({package:String(packageNo),room,name,x:String(x),depth:String(z)});
const prior=(packet,room,name,x,depth=190)=>({packet,room,name,x,depth});
const asClue=(paket,mekan,ad,karakter=null)=>({paket,mekan,ad,metin:"Eski defter bir işaret veriyor.",
  x_cm:0,derinlik_cm:145,karakter});

async function fixture(t) {
  const local=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>local.close());
  const mod=path=>local.ssrLoadModule("/src/spatial/"+path+".ts");
  const [core,notes,partial,routeImport]=await Promise.all([
    mod("storyProjectClueRoute"),mod("storyRoleClueCorrection"),mod("storyRoleClueProgress"),mod("storyProjectDiamondImport"),
  ]);
  const workspace=stamp("1"),old=stamp("2"),source=stamp("3"),index=stamp("4");
  const proof={sourceSha:source,indexSha:index,batches:[
    {number:1,story:{locations:[{id:"cati",label:"Çatı"},{id:"avlu",label:"Avlu"}],characters:[transfer,withOtherRoom]}},
    {number:2,story:{locations:[{id:"atolye",label:"Atölye"}],characters:[resident]}},
  ]};
  const oldAudit={version:3,digest:stamp("a"),routeSha:stamp("b"),
    before:{receipt:old},after:{receipt:workspace,source,index},player:{id:transfer.id,newScene:"p0001-cati"},
    edges:[
      {id:"onceki-ilk",departure:prior(1,"avlu","Önceki avlu",164),arrival:prior(2,"atolye","Önceki atölye varışı",-167)},
      {id:"onceki-ikinci",departure:prior(2,"atolye","Önceki atölye çıkışı",168),arrival:prior(1,"cati","Önceki çatı varışı",-169)},
    ],priorClues:[asClue(1,"avlu","Önceki bir"),asClue(2,"atolye","Önceki iki","rol-3"),asClue(1,"cati","Önceki üç")]};
  const file=await notes.makeClueCorrection(oldAudit,source);
  const reference=await notes.readClueCorrection(file.bytes.buffer,file.digest,proof,workspace);
  const noteBody=JSON.parse(new TextDecoder().decode(file.bytes));
  const read=(changed,expect=proof,current=workspace)=>{
    const bytes=encode(changed);
    return notes.readClueCorrection(bytes,sha(bytes),expect,current);
  };
  const draft={actor:"rol-1",portable:true,edges:[
    {exit:scene(1,"cati","Yeni çatı çıkışı",169,190),arrival:scene(2,"atolye","Yeni atölye varışı",-167,190)},
    {exit:scene(2,"atolye","Yeni atölye çıkışı",166,191),arrival:scene(1,"avlu","Yeni avlu varışı",-174,189)},
  ]};
  const groups=Object.fromEntries(["1:cati","2:atolye","1:avlu"].map((key,i)=>[key,{name:`Yeni ipucu ${i+1}`,
    clue:"Saat yeniden çalışıyor.",x:"0",depth:"145",resident:i===1?"rol-3":""}]));
  return {core,notes,partial,routeImport,workspace,old,source,index,proof,oldAudit,file,reference,noteBody,read,draft,groups};
}

test("V3 audit note carries exact old endpoints/clues but no runnable route or old grants",async t=>{
  const {notes,oldAudit,source,proof,workspace,file,reference,noteBody}=await fixture(t);
  assert.equal(sha(file.bytes.buffer),file.digest);
  assert.equal(reference.actor.place.mekan,"cati");
  assert.deepEqual(reference.clues,oldAudit.priorClues);
  assert.equal(noteBody.onceki_gecitler.length,2);
  assert.equal(noteBody.oyuncu,"rol-1");
  for(const key of ["baglantilar","ipuclari","calisma_sha256","tasima"])assert.equal(Object.hasOwn(noteBody,key),false);
  for(const version of [1,2,4,5,6,7])await assert.rejects(notes.makeClueCorrection({...oldAudit,version},source),/Sürüm 3/u);
  await assert.rejects(notes.makeClueCorrection(oldAudit,stamp("f")),/aynı yeni kadro/u);
  await assert.rejects(notes.readClueCorrection(file.bytes.buffer,stamp("f"),proof,workspace),/kesin iz/u);
});

test("strict note parser rejects old/replaced target, unrelated actors, duplicate edges and wrong clue anchors",async t=>{
  const {workspace,old,proof,noteBody,read,notes}=await fixture(t);
  await assert.rejects(read(noteBody,proof,old),/aynı doğrulanmış yeni teslimde/u);
  await assert.rejects(read(noteBody,{...proof,indexSha:stamp("e")}),/aynı doğrulanmış yeni teslimde/u);
  await assert.rejects(read({...noteBody,oyuncu:"rol-2"}),/kesin yeni başlangıç/u);
  await assert.rejects(read({...noteBody,tasima:true}),/alanları/u);
  const repeated=structuredClone(noteBody);
  repeated.onceki_gecitler[1].kimlik=repeated.onceki_gecitler[0].kimlik;
  await assert.rejects(read(repeated),/bağlantılı, ayrı ve tek yönlü/u);
  const changed=structuredClone(noteBody);
  changed.onceki_ipuclari[1].mekan="avlu";
  await assert.rejects(read(changed),/ipucunun mekân/u);
  const tooNear=structuredClone(noteBody);
  tooNear.onceki_ipuclari[0].x_cm=160;
  await assert.rejects(read(tooNear),/eşik ilişkisi/u);
  const tooBig=new ArrayBuffer(notes.CLUE_CORRECTION_BYTES+1);
  await assert.rejects(notes.readClueCorrection(tooBig,sha(tooBig),proof,workspace));
});

test("new route requires separately selected actor transport and new clue permission, exact per-room assignments",async t=>{
  const {core,proof,workspace,draft,groups}=await fixture(t);
  const inspect=(next=draft,clues=groups,flag=true)=>core.inspectProjectClueRoute(proof,workspace,next,clues,flag);
  assert.throws(()=>inspect({...draft,portable:false}),/izin/u);
  assert.throws(()=>inspect(draft,groups,false),/ayrıca onayla/u);
  assert.throws(()=>inspect(draft,{...groups,"3:cati":groups["1:cati"]}),/Rota dışındaki/u);
  assert.throws(()=>inspect(draft,{...groups,"1:cati":{...groups["1:cati"],resident:"rol-3"}}),/başka gerçek kişiye/u);
  assert.throws(()=>inspect(draft,{...groups,"1:cati":{...groups["1:cati"],resident:"rol-1"}}),/başka gerçek kişiye/u);
  assert.throws(()=>inspect(draft,{...groups,"1:cati":{...groups["1:cati"],x:"169",depth:"190"}}),/80 cm/u);
  assert.throws(()=>inspect(draft,{...groups,"2:atolye":{...groups["2:atolye"],x:"-100",depth:"190"}}),/80 cm/u);
  const result=inspect();
  assert.equal(result.plan.surum,3);
  assert.deepEqual(result.plan.ipuclari.map(clue=>[clue.paket,clue.mekan,clue.karakter]),[
    [1,"cati",null],[2,"atolye","rol-3"],[1,"avlu",null],
  ]);
  assert.equal(result.plan.baglantilar.length,2);
  const receipt=await core.makeClueRouteReceipt(result);
  assert.equal(receipt.sha256,sha(receipt.byteView.buffer));
});

test("V3 new route can be reopened only against the exact revised delivery; all authorization removed",async t=>{
  const {core,routeImport,proof,workspace,old,draft,groups}=await fixture(t);
  const result=core.inspectProjectClueRoute(proof,workspace,draft,groups,true);
  const receipt=await core.makeClueRouteReceipt(result);
  const reopened=routeImport.readProjectRouteDraft(receipt.byteView.buffer,proof,workspace,3);
  assert.equal(reopened.draft.portable,false);
  assert.deepEqual({...reopened.draft,portable:true},draft);
  assert.deepEqual(reopened.observations["2:atolye"],[{...groups["2:atolye"],style:""}]);
  assert.throws(()=>routeImport.readProjectRouteDraft(receipt.byteView.buffer,proof,old,3),/açık Godot/u);
  assert.throws(()=>routeImport.readProjectRouteDraft(receipt.byteView.buffer,proof,workspace,4));
  const tampered=structuredClone(result.plan);
  tampered.ipuclari.reverse();
  assert.throws(()=>routeImport.readProjectRouteDraft(encode(tampered),proof,workspace,3),/kesin oyuncu ve geçit/u);
});

test("draft progress is exact note-bound and non-runnable even when all live approvals were picked",async t=>{
  const {partial,reference,proof,draft,groups}=await fixture(t);
  const observations=Object.fromEntries(Object.entries(groups).map(([key,clue])=>[key,[{...clue,style:"",
    clue:key==="2:atolye"?"":clue.clue}]]));
  const bytes=partial.writeClueProgress(draft,observations,reference,proof);
  const opened=partial.readClueProgress(bytes,reference,proof);
  assert.equal(opened.draft.portable,false);
  assert.equal(opened.observations["2:atolye"][0].clue,"");
  assert.equal(opened.observations["2:atolye"][0].resident,"rol-3");
  const raw=JSON.parse(new TextDecoder().decode(bytes));
  for(const key of ["oyuncu","tasima","onay","baglantilar","calisma_sha256","ipuclari"])assert.equal(Object.hasOwn(raw,key),false);
  assert.throws(()=>partial.readClueProgress(bytes,{...reference,digest:stamp("e")},proof),/açık düzeltme notuna/u);
  assert.throws(()=>partial.readClueProgress(encode({...raw,onay:true}),reference,proof),/alanları/u);
  const moved=structuredClone(raw);
  moved.taslak_ipuclari[1].dilim="1:atolye";
  assert.throws(()=>partial.readClueProgress(encode(moved),reference,proof),/rota dışındaki/u);
  const missingLatest={...draft,edges:[draft.edges[0],{...draft.edges[1],
    arrival:{package:"",room:"",name:"",x:"",depth:""}}]};
  const stillSelected=Object.fromEntries(Object.entries(observations).filter(([key])=>key!=="1:avlu"));
  assert.deepEqual(partial.readClueProgress(partial.writeClueProgress(missingLatest,stillSelected,reference,proof),
    reference,proof).observations,stillSelected);
  assert.throws(()=>partial.writeClueProgress(missingLatest,observations,reference,proof),/seçilen mekânlarla/u);
  const onlyStart={actor:"",portable:true,edges:draft.edges.map(edge=>({...edge,
    arrival:{package:"",room:"",name:"",x:"",depth:""}}))};
  const starter=partial.writeClueProgress(onlyStart,{},reference,proof);
  assert.equal(partial.readClueProgress(starter,reference,proof).draft.edges[0].arrival.room,"");
});

test("same-room coordinates at exactly 80 cm are accepted, controls or unreadable local inputs are rejected",async t=>{
  const {core,proof,workspace,draft,groups,notes,reference}=await fixture(t);
  const close={...groups,"1:cati":{...groups["1:cati"],x:"89",depth:"190"}};
  assert.doesNotThrow(()=>core.inspectProjectClueRoute(proof,workspace,draft,close,true));
  assert.throws(()=>core.inspectProjectClueRoute(proof,workspace,draft,{...close,
    "1:cati":{...close["1:cati"],x:"90"}},true),/80 cm/u);
  for(const value of ["\u200dYön", "Satır\nsonu","\u0000","ş".repeat(221)]) {
    assert.throws(()=>core.clueText(value,220,"İpucu"),/görünür düz metin/u);
  }
  const bytes=new Uint8Array([0xC0,0xC1]).buffer;
  await assert.rejects(notes.readClueCorrection(bytes,reference.digest,proof,workspace));
});
