import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "vite";

const encode=data=>new TextEncoder().encode(JSON.stringify(data)+"\n").buffer;
const sha=raw=>createHash("sha256").update(new Uint8Array(raw)).digest("hex");
const stamp=letter=>letter.repeat(64);
const start=[1,"bakim"],east=[2,"atolye"],west=[2,"iskele"],join=[1,"cati"];
const oldPoint=(place,name,x)=>({packet:place[0],room:place[1],name,x,depth:190});
const scene=(packageNo,room,name,x,z)=>({package:String(packageNo),room,name,x:String(x),depth:String(z)});
const person={id:"rol-1",name:"Nisan",role:"Saatçi",location:"cati"};

function fixtureData() {
  const edges=[
    {id:"eski-bir",departure:oldPoint(start,"Bakım çıkışı",165),arrival:oldPoint(east,"Atölye varışı",-169)},
    {id:"eski-iki",departure:oldPoint(start,"Bakım kapısı",-165),arrival:oldPoint(west,"İskele varışı",169)},
    {id:"eski-uc",departure:oldPoint(east,"Atölye dönüşü",165),arrival:oldPoint(join,"Ortak çatı",-169)},
    {id:"eski-dort",departure:oldPoint(west,"İskele dönüşü",-165),arrival:oldPoint(join,"Eski ortak kapı",165)},
  ];
  const stops=[start,east,west,join].map(([paket,mekan],i)=>({
    paket,mekan,gozlemler:[{ad:`Eski defter ${i+1}`,metin:"Eski ortak defteri izle.",x_cm:0,
      derinlik_cm:145,karakter:null,tur:"defter"}],
    karar:{soru:"Hangi eski ayrım?",secenekler:["Saatin sesi","Mavi işaret"],sonuclar:["İlk kayıt.","İkinci kayıt."],
      hatirla:i===0?null:{paket:1,mekan:"bakim",yanitlar:["İlk eski kayıt.", "İkinci eski kayıt."]}},
  }));
  return {edges,stops};
}

async function fixture(t) {
  const local=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>local.close());
  const mod=path=>local.ssrLoadModule("/src/spatial/"+path+".ts");
  const [api,passage,routeImport,progress]=await Promise.all([
    mod("storyRoleDiamondCorrection"),mod("storyProjectPassage"),mod("storyProjectDiamondImport"),mod("storyRoleDiamondProgress"),
  ]);
  const {edges,stops}=fixtureData();
  const old=stamp("1"),workspace=stamp("2"),source=stamp("3"),index=stamp("4");
  const proof={sourceSha:source,indexSha:index,batches:[
    {number:1,story:{locations:[{id:"bakim",label:"Bakım"},{id:"cati",label:"Çatı"}],characters:[person]}},
    {number:2,story:{locations:[{id:"atolye",label:"Atölye"},{id:"iskele",label:"İskele"}],characters:[]}},
  ]};
  const audit={version:7,edges,priorDiamond:stops,digest:stamp("a"),routeSha:stamp("b"),
    before:{receipt:old},after:{receipt:workspace,source,index},player:{id:person.id,newScene:"p0001-cati"}};
  const note=await api.makeDiamondCorrection(audit,source);
  const data=JSON.parse(new TextDecoder().decode(note.bytes));
  const read=(doc=data,current=workspace,checked=proof)=>{
    const bytes=encode(doc);return api.readDiamondCorrection(bytes,sha(bytes),checked,current);
  };
  return {proof,api,passage,routeImport,progress,audit,edges,stops,old,workspace,source,note,data,read};
}

test("V7 note pins reviewed branch order, old material and new source but exposes no action authority",async t=>{
  const {api,audit,workspace,proof,source,note,read,data,stops}=await fixture(t);
  const result=await read();
  assert.equal(sha(note.bytes.buffer),note.digest);
  assert.deepEqual(result.stops,stops);
  assert.deepEqual(result.edges.map(edge=>edge.kimlik),["eski-bir","eski-iki","eski-uc","eski-dort"]);
  assert.deepEqual(result.actor.place,{paket:1,mekan:"cati",label:"Çatı"});
  for(const key of ["baglantilar","ipuclari","yol","calisma_sha256","tasima","onay","kayit"])assert.equal(Object.hasOwn(data,key),false);
  for(const version of [1,2,3,4,5,6])await assert.rejects(api.makeDiamondCorrection({...audit,version},source),/kesin Sürüm 7/u);
  await assert.rejects(api.readDiamondCorrection(note.bytes.buffer,stamp("f"),proof,workspace),/kesin izle/u);
});

test("reject previous versions, wrong exact new proof, unknown identity and changed bytes concurrently",async t=>{
  const {api,old,workspace,proof,note,read,data}=await fixture(t);
  await assert.rejects(read(data,old),/kesin yeni teslimin/u);
  await assert.rejects(read(data,workspace,{...proof,indexSha:stamp("e")}),/kadro dizininde/u);
  await assert.rejects(read({...data,oyuncu:"olmayan"}),/kesin yeni başlangıç/u);
  await assert.rejects(read({...data,yeni_oyuncu_dilimi:"p0001-bakim"}),/kesin yeni başlangıç/u);
  const buffer=note.bytes.buffer.slice(0);
  const deferred=api.readDiamondCorrection(buffer,note.digest,proof,workspace);
  new Uint8Array(buffer).fill(0);
  assert.equal((await deferred).actor.id,"rol-1");
});

test("reject swapped departure/return roles, collapsed branch, and same-named endpoint before making any comparisons",async t=>{
  const {data,read}=await fixture(t);
  function altered(change) {const copy=structuredClone(data);change(copy.onceki_gecitler);return copy;}
  await assert.rejects(read(altered(parts=>[parts[1],parts[2]]=[parts[2],parts[1]])),/aynı birleşime/u);
  await assert.rejects(read(altered(parts=>parts[1].varis={...parts[0].varis})),/iki farklı daldan/u);
  await assert.rejects(read(altered(parts=>parts[3].varis.ad=parts[0].cikis.ad)),/eşik adları/u);
  await assert.rejects(read(altered(parts=>parts[3].varis.x_cm=-165)),/yerleri ayrı/u);
  await assert.rejects(read(altered(parts=>parts[0].kimlik=parts[1].kimlik)),/eşik adları/u);
});

test("root and both branch references maintain distinct labels and recall only the shared known source",async t=>{
  const {data,read}=await fixture(t);
  function changed(edit) {const copy=structuredClone(data);edit(copy.onceki_duraklar);return copy;}
  await assert.rejects(read(changed(stops=>stops[0].karar.secenekler=["İZ","iz"])),/iki farklı metin/u);
  await assert.rejects(read(changed(stops=>stops[3].karar.hatirla={paket:2,mekan:"atolye",yanitlar:["Bir","İki"]})),/iki dalın da/u);
  await assert.rejects(read(changed(stops=>stops[0].karar.hatirla={paket:1,mekan:"bakim",yanitlar:["Bir","İki"]})),/iki dalın da/u);
  await assert.rejects(read(changed(stops=>stops[2].gozlemler[0].karakter="rol-1")),/oyuncuya/u);
  await assert.rejects(read(changed(stops=>stops[2].gozlemler[0].tur="yok")),/nesnesi geçersiz/u);
  await assert.rejects(read(changed(stops=>stops[2].gozlemler[0].metin="Kaçış\n satırı")),/görünür düz metin/u);
  await assert.rejects(read(changed(stops=>stops[1].gozlemler[0].x_cm=-160)),/yanlış işarete/u);
  await assert.rejects(read(changed(stops=>[stops[1],stops[2]]=[stops[2],stops[1]])),/duraklar ayrım/u);
});

test("revised shared clue and two root decisions remain separate after exact new V7 draft reopens",async t=>{
  const {passage,proof,workspace,old,routeImport}=await fixture(t);
  const draft={actor:"rol-1",portable:true,edges:[
    {exit:scene(1,"cati","Çatı ilk çıkış",169,190),arrival:scene(2,"atolye","Atölye varışı",-168,187)},
    {exit:scene(1,"cati","Çatı ikinci çıkış",-168,190),arrival:scene(2,"iskele","İskele varışı",167,190)},
    {exit:scene(2,"atolye","Atölye dönüşü",167,191),arrival:scene(1,"bakim","Bakım ilk birleşim",-166,188)},
    {exit:scene(2,"iskele","İskele dönüşü",-167,191),arrival:scene(1,"bakim","Bakım ikinci birleşim",166,190)},
  ]};
  const rooms=["1:cati","2:atolye","2:iskele","1:bakim"];
  const observations=Object.fromEntries(rooms.map((key,i)=>[key,[{name:i===0?"Yenilenen ortak gözlem":`Yeni nesne ${i}`,
    clue:"Yeni kayıt ne diyor?",x:"0",depth:"145",resident:"",style:"defter"}]]));
  const branches=Object.fromEntries(rooms.map((key,i)=>[key,{
    question:"Sıradaki kayıt hangisi?",first:"İZ",second:"Saat",firstResult:"İlki",secondResult:"İkincisi",
    recall:i>0?"1:cati":"",firstRecall:i>0?"Çatıdaki izi hatırla.":"",secondRecall:i>0?"Çatıdaki saati hatırla.":"",
  }]));
  const inspect=(next=branches,observed=true,decided=true)=>passage.inspectProjectDiamond(proof,workspace,draft,observations,observed,next,decided);
  assert.throws(()=>inspect({...branches,"1:cati":{...branches["1:cati"],second:"iz"}}),/farklı/u);
  assert.throws(()=>inspect({...branches,"1:bakim":{...branches["1:bakim"],recall:"2:iskele"}}),/daha önceki/u);
  assert.throws(()=>inspect(branches,false),/açıkça onayla/u);
  assert.throws(()=>inspect(branches,true,false),/açıkça izin/u);
  const receipt=await passage.makeDiamondReceipt(inspect());
  assert.equal(receipt.sha256,sha(receipt.byteView.buffer));
  const result=routeImport.readProjectRouteDraft(receipt.byteView.buffer,proof,workspace,7);
  assert.equal(result.draft.portable,false);
  assert.deepEqual(result.branches,branches);
  assert.deepEqual(result.observations,observations);
  assert.throws(()=>routeImport.readProjectRouteDraft(receipt.byteView.buffer,proof,old,7),/açık Godot/u);
});

test("unfinished V7 stores both branch words and separate room assignments but never resumes runtime authority",async t=>{
  const {passage,progress,proof,read}=await fixture(t);
  const note=await read();
  const draft={...passage.emptyProjectDiamond(),actor:"rol-1",portable:true};
  draft.edges[0]={exit:scene(1,"cati","Yeni ayrım",169,190),
    arrival:scene(2,"atolye","Yeni dal",-166,192)};
  draft.edges[1]={...draft.edges[1],exit:scene(1,"cati","İkinci ayrım",-168,192)};
  const groups={"1:cati":[{name:"Yeni ipucu",clue:"",resident:"",style:"",x:"0",depth:""}]};
  const decisions={"1:cati":{...passage.blankBranch(),first:"İlk seçenek",second:""},
    "2:atolye":{...passage.blankBranch(),recall:"1:cati",secondRecall:"Şimdilik yazılan ikinci anı."}};
  const bytes=progress.writeDiamondProgress(draft,groups,decisions,note,proof);
  const reopened=progress.readDiamondProgress(bytes,note,proof);
  assert.equal(reopened.draft.portable,false);
  assert.deepEqual(reopened.observations,groups);
  assert.deepEqual(reopened.branches,decisions);
  const decoded=JSON.parse(new TextDecoder().decode(bytes));
  for(const forbidden of ["yol","baglantilar","calisma_sha256","tasima","onay","karar_gecmisi","yerel_kayit"]) {
    assert.equal(Object.hasOwn(decoded,forbidden),false);
    assert.throws(()=>progress.readDiamondProgress(encode({...decoded,[forbidden]:true}),note,proof),/alanları/u);
  }
  assert.throws(()=>progress.readDiamondProgress(bytes,{...note,digest:stamp("e")},proof),/aynı kesin not/u);
  const bogus=structuredClone(decoded);
  bogus.taslak_duraklar[1].secim_taslagi.dayanak="2:iskele";
  assert.throws(()=>progress.readDiamondProgress(encode(bogus),note,proof),/seçili yeni ortak ayrımı/u);
  bogus.taslak_duraklar[1].secim_taslagi.dayanak="1:cati";
  bogus.taslak_duraklar[1].dilim="2:iskele";
  assert.throws(()=>progress.readDiamondProgress(encode(bogus),note,proof),/seçilmemiş dilimde/u);
});

test("an edited common root retires old recalled text without deleting either independently authored outcome",async t=>{
  const {passage,progress}=await fixture(t);
  const oldChoice={...passage.blankBranch(),first:"Birinci varış",second:"İkinci varış",
    firstResult:"İlkinin ayrı sonucu.",secondResult:"İkincinin ayrı sonucu.",recall:"1:bakim",
    firstRecall:"Eski ortak birinci seçim.",secondRecall:"Eski ortak ikinci seçim."};
  const source={"2:iskele":oldChoice};
  const draft=passage.emptyProjectDiamond();
  draft.edges[0]={...draft.edges[0],exit:scene(1,"cati","Yeni ortak ayrım",169,190)};
  const revised=progress.retireChangedDiamondAnchors(source,draft);
  assert.equal(revised.retired,1);
  assert.deepEqual(revised.branches["2:iskele"],{...oldChoice,recall:"",firstRecall:"",secondRecall:""});
  assert.equal(source["2:iskele"].recall,"1:bakim");
  const explicitNew={"2:iskele":{...oldChoice,recall:"1:cati"}};
  assert.deepEqual(progress.retireChangedDiamondAnchors(explicitNew,draft),{branches:explicitNew,retired:0});
});
