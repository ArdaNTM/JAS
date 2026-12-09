import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "vite";

const encode=data=>new TextEncoder().encode(JSON.stringify(data)+"\n").buffer;
const sha=raw=>createHash("sha256").update(new Uint8Array(raw)).digest("hex");
const stamp=letter=>letter.repeat(64);

async function fixture(t) {
  const local=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>local.close());
  const api=await local.ssrLoadModule("/src/spatial/storyRoleRouteCorrection.ts");
  const progress=await local.ssrLoadModule("/src/spatial/storyRoleRouteCorrectionProgress.ts");
  const passage=await local.ssrLoadModule("/src/spatial/storyProjectPassage.ts");
  const old=stamp("0"),current=stamp("1"),scope=stamp("c"),index=stamp("d");
  const proof={sourceSha:scope,indexSha:index,batches:[
    {number:1,story:{locations:[{id:"giris",label:"Saat çatısı"},{id:"atolye",label:"Bakım atölyesi"}],
      characters:[{id:"rol-1",name:"Nisan",role:"Gözlemci",location:"giris"},{id:"rol-2",name:"Duru",role:"Onarımcı",location:"atolye"}]}},
    {number:2,story:{locations:[{id:"giris",label:"Saat çatısı"},{id:"alti",label:"Merdiven altı"}],
      characters:[{id:"rol-3",name:"Bora",role:"Kayıtçı",location:"giris"}]}},
  ]};
  const verified={version:1,digest:stamp("a"),routeSha:stamp("b"),
    before:{receipt:old,source:stamp("f"),index:stamp("2")},
    after:{receipt:current,source:scope,index},player:{id:"rol-1",newScene:"p0001-giris"},
    edges:[{id:"ilk-esik",departure:{scene:"p0001-atolye",name:"İlk eşik",x:165,depth:190},
      arrival:{scene:"p0002-giris",name:"İlk varış",x:-165,depth:190,sources:["p0001-giris","p0002-giris"]}}],
  };
  const draft=await api.makeRoleRouteCorrection(verified,scope);
  const read=(raw=draft.bytes.buffer,digest=draft.digest,currentProof=proof,workspace=current)=>
    api.inspectRoleRouteCorrection(raw,digest,currentProof,workspace);
  const note=await read();
  const data=JSON.parse(new TextDecoder().decode(draft.bytes));
  return {api,progress,passage,proof,old,current,scope,index,verified,note,draft,read,data};
}

test("V1 note preserves only prior context and exact current source; never old positions or grants in a route",async t=>{
  const {api,passage,proof,scope,current,verified,note,draft}=await fixture(t);
  assert.equal(sha(draft.bytes.buffer),draft.digest);
  await assert.rejects(api.makeRoleRouteCorrection({...verified,version:6},scope),/yalnız bir onaylı tek geçit/u);
  await assert.rejects(api.makeRoleRouteCorrection(verified,stamp("3")),/raporlanan yeni kadro/u);
  const initial=passage.emptyProjectPassage();
  assert.equal(initial.exit.package,"");
  assert.equal(initial.actor,"");
  assert.equal(initial.portable,false);
  const chosen=api.chooseCorrectedDeparture(initial,note);
  assert.deepEqual(chosen.exit,{package:"1",room:"giris",name:"",x:"",depth:""});
  assert.equal(chosen.actor,"rol-1");
  assert.equal(chosen.portable,false);
  assert.equal(api.chooseCorrectedArrival(chosen,note,"p0001-giris"),chosen);
  assert.equal(api.chooseCorrectedArrival(chosen,note,"p0002-alti"),chosen);
  const arrival=api.chooseCorrectedArrival(chosen,note,"p0002-giris");
  assert.deepEqual(arrival.arrival,{package:"2",room:"giris",name:"",x:"",depth:""});
  assert.throws(()=>passage.inspectProjectPassage(proof,current,arrival),/Çıkış adı/u);
});

test("crafting a new explicit placement can never reuse a previous transfer flag or selected coordinates",async t=>{
  const {api,passage,proof,current,note}=await fixture(t);
  const empty=passage.emptyProjectPassage();
  const worked={...empty,exit:{package:"2",room:"alti",name:"Başka çıkış",x:"-170",depth:"198"},
    arrival:{package:"1",room:"atolye",name:"Daha eski hedef",x:"165",depth:"125"},actor:"rol-3",portable:true};
  const departure=api.chooseCorrectedDeparture(worked,note);
  assert.equal(departure.actor,"rol-1");
  assert.deepEqual(departure.arrival,empty.arrival);
  assert.equal(departure.exit.depth,"");
  const target=api.chooseCorrectedArrival({...departure,portable:true},note,"p0002-giris");
  assert.equal(target.portable,false);
  assert.equal(target.arrival.name,"");
  const authored={...target,exit:{...target.exit,name:"Yeni çıkış",x:"168",depth:"189"},
    arrival:{...target.arrival,name:"Yeni varış",x:"-172",depth:"191"}};
  assert.throws(()=>passage.inspectProjectPassage(proof,current,authored),/açıkça izin/u);
  const confirmed=passage.inspectProjectPassage(proof,current,{...authored,portable:true});
  assert.equal(confirmed.plan.calisma_sha256,current);
  assert.deepEqual(confirmed.plan.baglantilar[0].cikis,{paket:1,mekan:"giris",ad:"Yeni çıkış",x_cm:168,derinlik_cm:189});
  assert.deepEqual(confirmed.plan.baglantilar[0].varis,{paket:2,mekan:"giris",ad:"Yeni varış",x_cm:-172,derinlik_cm:191});
});

test("correction note rejects wrong receipt, index, actor or arrival while preserving the previous read-only context",async t=>{
  const {read,draft,proof,old,data,api}=await fixture(t);
  await assert.rejects(read(draft.bytes.buffer,stamp("e")),/iz ile eşleşmiyor/u);
  await assert.rejects(read(draft.bytes.buffer,draft.digest,proof,old),/açık yeni Godot teslimi/u);
  for(const tweak of [
    p=>p.sonraki_dizin_sha256=stamp("9"),
    p=>p.sonraki_kadro_sha256=stamp("9"),
    p=>p.karakter_kimligi="rol-2",
    p=>p.yeni_oyuncu_dilimi="p0001-atolye",
    p=>p.incelenecek_varis_dilimleri=["p0002-alti"],
    p=>p.incelenecek_varis_dilimleri=["p0002-olmayan"],
    p=>p.incelenecek_varis_dilimleri=["p0002-giris","p0002-giris"],
    p=>p.onceki_gecit.cikis.x_cm=500,
    p=>p.onay=true,
  ]) {
    const touched=structuredClone(data);
    tweak(touched);
    const raw=encode(touched);
    await assert.rejects(read(raw,sha(raw)),/ait değil|bulunmuyor|paketinde yok|benzersiz|sınırın dışında|beklenmeyen/u);
  }
  const twin=JSON.stringify(data).replace('"surum":1','"surum":1,"surum":1');
  const bytes=new TextEncoder().encode(twin).buffer;
  await assert.rejects(read(bytes,sha(bytes)),/yinelen|tekrar/u);
  const oversized=new ArrayBuffer(api.ROLE_ROUTE_CORRECTION_BYTES+1);
  await assert.rejects(read(oversized,sha(oversized)),/sınır/u);
});

test("same-scope partial progress reopens only newly typed positions; scope failure or malformed assets cannot grant permission",async t=>{
  const {api,progress,passage,proof,note}=await fixture(t);
  const start=api.chooseCorrectedDeparture(passage.emptyProjectPassage(),note);
  const target=api.chooseCorrectedArrival(start,note,"p0002-giris");
  const active={...target,portable:true,exit:{...target.exit,name:"Düzeltilmiş çıkış",x:"168"}};
  const bytes=progress.writeRoleCorrectionProgress(active,note,proof);
  const saved=JSON.parse(new TextDecoder().decode(bytes));
  assert.equal(saved.cikis.derinlik,"");
  assert.equal(saved.not_sha256,note.digest);
  assert.equal(Object.hasOwn(saved,"portable"),false);
  assert.equal(Object.hasOwn(saved,"oyuncu"),false);
  const current=progress.readRoleCorrectionProgress(bytes,note,proof);
  assert.deepEqual(current,{...active,portable:false});
  assert.throws(()=>progress.readRoleCorrectionProgress(bytes,{...note,digest:stamp("f")},proof),/açık düzeltme notuna/u);
  assert.throws(()=>progress.readRoleCorrectionProgress(bytes,{...note,workspace:stamp("f")},proof),/yeni Godot teslimine ait değil/u);
  for(const tweak of [
    p=>p.cikis.x="1.5",
    p=>p.cikis.derinlik="209999",
    p=>p.varis.paket="03",
    p=>p.varis.paket="1",
    p=>p.varis.mekan="olmayan",
    p=>p.karakter="rol-2",
    p=>p.cikis.ad="Gizli\u202e",
    p=>p.tasima=true,
  ]) {
    const wrong=structuredClone(saved);
    tweak(wrong);
    assert.throws(()=>progress.readRoleCorrectionProgress(encode(wrong),note,proof),
      /tam santimetre|metin sınırını|ait değil|ayrı paketlerde|diliminde değil|beklenmeyen/u);
  }
});

test("note digest protects a byte snapshot even while the local file source changes",async t=>{
  const {read,data}=await fixture(t);
  const bytes=encode(data);
  const pending=read(bytes,sha(bytes));
  new Uint8Array(bytes).fill(0);
  assert.equal((await pending).actor.start.id,"p0001-giris");
});

test("comparison notices changed slices and recognizes identical local numbers without certifying physical alignment",async t=>{
  const {api,passage,proof,note}=await fixture(t);
  const start=api.chooseCorrectedDeparture(passage.emptyProjectPassage(),note);
  const target=api.chooseCorrectedArrival(start,note,"p0002-giris");
  const incomplete=api.correctionPlacementReview(target,note,proof);
  assert.equal(incomplete.complete,false);
  assert.equal(incomplete.exit.relation,"different-room");
  assert.equal(incomplete.arrival.relation,"same-slice");
  assert.equal(incomplete.exit.coordinates,null);
  const entered={...target,exit:{...target.exit,name:"Yeni çıkış",x:"165",depth:"190"},
    arrival:{...target.arrival,name:"Yeni varış",x:"-172",depth:"191"}};
  const scoped=api.correctionPlacementReview(entered,note,proof);
  assert.equal(scoped.complete,true);
  assert.equal(scoped.sameActor,true);
  assert.equal(scoped.exit.sameNumbers,true);
  assert.equal(scoped.arrival.sameNumbers,false);
  assert.deepEqual(scoped.arrival.coordinates,[-172,191]);
  assert.equal(entered.portable,false);
  assert.equal(Object.hasOwn(scoped,"onay"),false);
  assert.equal(api.correctionPlacementReview({...entered,actor:"rol-2"},note,proof).complete,false);
});

test("an intentionally empty or half-located draft can pause, but cannot become a reviewed passage",async t=>{
  const {api,progress,passage,proof,note}=await fixture(t);
  const empty=passage.emptyProjectPassage();
  const savedEmpty=progress.writeRoleCorrectionProgress(empty,note,proof);
  assert.deepEqual(progress.readRoleCorrectionProgress(savedEmpty,note,proof),empty);
  const halfway={...empty,exit:{...empty.exit,package:"1",name:"Henüz yerleştirilmedi"}};
  const savedHalf=progress.writeRoleCorrectionProgress(halfway,note,proof);
  const restored=progress.readRoleCorrectionProgress(savedHalf,note,proof);
  assert.deepEqual(restored,halfway);
  assert.equal(api.correctionPlacementReview(restored,note,proof).complete,false);
  assert.throws(()=>passage.inspectProjectPassage(proof,note.workspace,{...restored,portable:true}),/mekân dilimi/u);
});
