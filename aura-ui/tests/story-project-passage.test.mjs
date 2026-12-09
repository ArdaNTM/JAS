import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const renderer=Object.freeze({
  sourceSha:"a".repeat(64),indexSha:"b".repeat(64),people:4,rooms:3,repeats:1,
  batches:[
    {number:1,story:{locations:[{id:"avlu",label:"Ortak avlu"},{id:"depo",label:"Depo"}],characters:[
      {id:"ipek",location:"avlu",name:"İpek"},
      {id:"su",location:"depo",name:"Su"},
    ]}},
    {number:2,story:{locations:[{id:"avlu",label:"Ortak avlu"},{id:"teras",label:"Teras"}],characters:[
      {id:"berk",location:"avlu",name:"Berk"},{id:"deniz",location:"teras",name:"Deniz"},
    ]}},
  ],
});
const approved="c".repeat(64);
const example=Object.freeze({
  exit:{package:"1",room:"avlu",name:"Batı çıkışı",x:"165",depth:"190"},
  arrival:{package:"2",room:"avlu",name:"Doğu varışı",x:"-165",depth:"188"},
  actor:"ipek",portable:true,
});
const boot=async t=>{
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  const [routes,reopening,history]=await Promise.all([
    server.ssrLoadModule("/src/spatial/storyProjectPassage.ts"),
    server.ssrLoadModule("/src/spatial/storyProjectDiamondImport.ts"),
    server.ssrLoadModule("/src/spatial/storyProjectRevision.ts"),
  ]);
  return {...routes,...reopening,history};
};

test("only explicit owner delivery digest, exact source slice role, explicit portable grant and one edge seal",async t=>{
  const api=await boot(t);
  const review=api.inspectProjectPassage(renderer,approved,example);
  assert.deepEqual(review.plan,{
    surum:1,calisma_sha256:approved,oyuncu:{paket:1,kimlik:"ipek",tasima:true},
    baglantilar:[{kimlik:"paket-gecidi",cikis:{paket:1,mekan:"avlu",ad:"Batı çıkışı",x_cm:165,derinlik_cm:190},
      varis:{paket:2,mekan:"avlu",ad:"Doğu varışı",x_cm:-165,derinlik_cm:188}}],
  });
  assert.equal(review.sourceLabel,"Ortak avlu · Paket 1");
  assert.equal(review.destinationLabel,"Ortak avlu · Paket 2");
  const signed=await api.makePassageReceipt(review);
  assert.equal(signed.sha256,createHash("sha256").update(signed.byteView).digest("hex"));
  assert.equal(new TextDecoder().decode(signed.byteView),JSON.stringify(review.plan)+"\n");
  assert.equal((await api.makePassageReceipt(review)).sha256,signed.sha256);
  const other=api.inspectProjectPassage(renderer,"d".repeat(64),example);
  assert.notEqual((await api.makePassageReceipt(other)).sha256,signed.sha256);
  for(const bad of ["","c".repeat(63),"C".repeat(64),approved+"\n"]) {
    assert.throws(()=>api.inspectProjectPassage(renderer,bad,example),/Godot teslim izini/);
  }
  for(const actor of ["","su","berk",null,"İpek"]) {
    assert.throws(()=>api.inspectProjectPassage(renderer,approved,{...example,actor}),/Çıkış dilimindeki/);
  }
  assert.throws(()=>api.inspectProjectPassage(renderer,approved,{...example,portable:false}),/açıkça izin/);
  assert.throws(()=>api.inspectProjectPassage(renderer,approved,{...example,
    arrival:{...example.arrival,package:"1"}}),/ayrı üretim paketi/);
  assert.throws(()=>api.inspectProjectPassage(renderer,approved,{...example,
    arrival:{...example.arrival,room:"p0002-avlu"}}),/mekân dilimi seç/);
  assert.throws(()=>api.inspectProjectPassage(renderer,approved,{...example,
    arrival:{...example.arrival,package:"02"}}),/paket seç/);
});

test("no inferred defaults, case-equivalent names, path syntax or unbounded coordinates",async t=>{
  const api=await boot(t);
  assert.throws(()=>api.inspectProjectPassage(renderer,approved,api.emptyProjectPassage()),/Çıkış için bir paket seç/);
  for(const name of ["Doğu\nvarışı","/kapi","a.b/c","A\u202Eb","", "x".repeat(49),"A\u0000B"]) {
    assert.throws(()=>api.inspectProjectPassage(renderer,approved,{...example,
      arrival:{...example.arrival,name}}),/görünür karakter/);
  }
  assert.throws(()=>api.inspectProjectPassage(renderer,approved,{...example,
    arrival:{...example.arrival,name:"  BATI   ÇIKIŞI "}}),/birbirinden farklı/);
  for(const raw of ["", "0e1"," 0","+1","01","6.5","-199","199","Infinity","4\n"]) {
    assert.equal(api.integerWithin(raw,-198,198),undefined);
  }
  assert.equal(api.integerWithin("-198",-198,198),-198);
  assert.equal(api.integerWithin("198",-198,198),198);
  assert.equal(api.integerWithin("-0",-198,198),0);
  for(const depth of ["0","109","211","NaN"]) {
    assert.throws(()=>api.inspectProjectPassage(renderer,approved,{...example,arrival:{...example.arrival,depth}}),/santimetre|tam sayı/);
  }
});

test("changing either placement retires approval and changing slices clears inapplicable draft fields",async t=>{
  const api=await boot(t);
  let move=api.editPassage(example,{side:"exit",field:"x",value:"167"});
  assert.equal(move.portable,false);
  assert.equal(move.actor,"ipek");
  assert.equal(move.arrival,example.arrival);
  assert.equal(move.exit.x,"167");
  move=api.editPassage(example,{side:"arrival",field:"room",value:"teras"});
  assert.equal(move.portable,false);
  assert.equal(move.arrival.package,"2");
  assert.equal(move.arrival.x,"");
  assert.equal(move.arrival.name,"");
  assert.equal(move.actor,"ipek");
  move=api.editPassage(example,{side:"exit",field:"room",value:"depo"});
  assert.equal(move.actor,"");
  assert.equal(move.exit.name,"");
  assert.equal(move.exit.depth,"");
  assert.deepEqual(api.passageActors(renderer,move.exit).map(x=>x.id),["su"]);
  move=api.editPassage(example,{side:"exit",field:"package",value:"2"});
  assert.equal(move.actor,"");
  assert.equal(move.arrival.package,"");
  assert.equal(move.exit.room,"");
  assert.equal(move.portable,false);
  assert.equal(api.editPassage(example,{side:"exit",field:"x",value:"165"}),example);
});

const routeProject = {
  ...renderer,
  batches:[
    ...renderer.batches,
    {number:3,story:{locations:[{id:"avlu",label:"Ortak avlu"},{id:"meydan",label:"Meydan"}],
      characters:[{id:"ali",location:"avlu",name:"Ali"},{id:"inci",location:"meydan",name:"İnci"}]}},
  ],
};
const routeEdge2={
  exit:{package:"2",room:"avlu",name:"Ara avlu çıkışı",x:"-105",depth:"188"},
  arrival:{package:"3",room:"avlu",name:"Son avluya giriş",x:"165",depth:"180"},
};
const routeExample={edges:[{exit:example.exit,arrival:example.arrival},routeEdge2],actor:"ipek",portable:true};

function editedRoute(index, side, edit) {
  return {...routeExample,edges:routeExample.edges.map((edge,slot)=>
    slot===index?{...edge,[side]:{...edge[side],...edit}}:edge)};
}

test("V2 preserves canonical V1 and emits exact portable native JSON after explicit two-edge review",async t=>{
  const api=await boot(t);
  const review=api.inspectProjectRoute(routeProject,approved,routeExample);
  const v1=api.inspectProjectPassage(routeProject,approved,example);
  assert.deepEqual(Object.keys(review.plan),Object.keys(v1.plan));
  assert.deepEqual(review.plan,{
    surum:2,calisma_sha256:approved,oyuncu:{paket:1,kimlik:"ipek",tasima:true},
    baglantilar:[
      {...v1.plan.baglantilar[0],kimlik:"rota-gecidi-1"},
      {kimlik:"rota-gecidi-2",cikis:{paket:2,mekan:"avlu",ad:"Ara avlu çıkışı",x_cm:-105,derinlik_cm:188},
        varis:{paket:3,mekan:"avlu",ad:"Son avluya giriş",x_cm:165,derinlik_cm:180}},
    ],
  });
  assert.deepEqual(review.edges,[
    {sourceLabel:"Ortak avlu · Paket 1",destinationLabel:"Ortak avlu · Paket 2"},
    {sourceLabel:"Ortak avlu · Paket 2",destinationLabel:"Ortak avlu · Paket 3",stagingDistance:60},
  ]);
  assert.equal(review.actorLabel,"İpek");
  assert.equal(v1.plan.surum,1);
  assert.equal(v1.plan.baglantilar[0].kimlik,"paket-gecidi");
  const receipt=await api.makeRouteReceipt(review);
  assert.equal(new TextDecoder().decode(receipt.byteView),JSON.stringify(review.plan)+"\n");
  assert.equal(receipt.sha256,createHash("sha256").update(receipt.byteView).digest("hex"));
  assert.equal((await api.makeRouteReceipt(review)).sha256,receipt.sha256);
  const changed=api.inspectProjectRoute(routeProject,approved,editedRoute(1,"arrival",{name:"Son avluya dönüş"}));
  assert.notEqual((await api.makeRouteReceipt(changed)).sha256,receipt.sha256);
  assert.notEqual((await api.makeRouteReceipt(api.inspectProjectRoute(routeProject,"d".repeat(64),routeExample))).sha256,receipt.sha256);
  await assert.rejects(api.makeRouteReceipt({...review,plan:{...review.plan,padding:"x".repeat(8192)}}),/8 KiB/);
});

test("V2 rejects nonconsecutive variants, loops, repeated endpoint labels, invalid bounds and duplicate resident actors",async t=>{
  const api=await boot(t);
  function rejects(draft,reason,proof=routeProject){assert.throws(()=>api.inspectProjectRoute(proof,approved,draft),reason);}
  rejects(editedRoute(1,"exit",{room:"teras"}),/aynı paket ve mekân/);
  rejects(editedRoute(1,"exit",{package:"1"}),/aynı paket ve mekân/); // identical original room ID ≠ same variant
  rejects(editedRoute(1,"arrival",{package:"1",room:"avlu"}),/geri dönemez/);
  rejects(editedRoute(1,"arrival",{package:"2",room:"teras"}),/iki ayrı/);
  rejects(editedRoute(1,"exit",{x:"-106"}),/en az 60 cm/);
  rejects(editedRoute(1,"exit",{x:"198",depth:"211"}),/tam sayı/);
  rejects(editedRoute(1,"exit",{name:"BATI ÇIKIŞI"}),/benzersiz/);
  rejects(editedRoute(1,"exit",{name:"DOĞU VARIŞI"}),/benzersiz/);
  for(const name of ["", "x".repeat(65), "Ön\nArka","A\u202EB"]) {
    rejects(editedRoute(1,"arrival",{name}),/1–64 görünür/);
  }
  assert.equal(api.inspectProjectRoute(routeProject,approved,editedRoute(1,"arrival",{name:"a".repeat(64)})).plan.baglantilar[1].varis.ad.length,64);
  rejects({...routeExample,edges:routeExample.edges.slice(0,1)},/2–6/);
  rejects({...routeExample,edges:Array.from({length:7},()=>routeEdge2)},/2–6/);
  rejects({...routeExample,actor:"ali"},/İlk çıkış/);
  rejects({...routeExample,portable:false},/açıkça izin/);
  const duplicate={...routeProject,batches:routeProject.batches.map(batch=>batch.number===3
    ? {...batch,story:{...batch.story,characters:[...batch.story.characters,{id:"ipek",location:"avlu",name:"İpek"}]}}
    : batch)};
  rejects(routeExample,/zaten bulunuyor/,duplicate);
  assert.throws(()=>api.inspectProjectRoute(routeProject,"",routeExample),/Godot teslim izini/);
});

test("V2 draft edits and length changes invalidate grants without reusing downstream placements",async t=>{
  const api=await boot(t);
  const blank=api.emptyProjectRoute();
  assert.ok(blank.edges.every(edge=>Object.values(edge.exit).every(part=>part==="")&&Object.values(edge.arrival).every(part=>part==="")));
  assert.equal(blank.edges.length,2);
  assert.notEqual(blank.edges[0].exit,blank.edges[1].exit);
  assert.equal(blank.portable,false);
  assert.equal(api.changeRouteLength(blank,"remove-last"),blank);
  assert.equal(api.editRouteEdge(routeExample,1,{side:"exit",field:"name",value:"Ara avlu çıkışı"}),routeExample);
  assert.equal(api.editRouteEdge(routeExample,9,{side:"exit",field:"name",value:"Geçersiz"}),routeExample);
  let resized=routeExample;
  for(let size=3;size<=6;size++){
    resized=api.changeRouteLength({...resized,portable:true},"append");
    assert.equal(resized.edges.length,size);
    assert.deepEqual(resized.edges.at(-1),blank.edges[0]);
    assert.equal(resized.portable,false);
  }
  assert.equal(api.changeRouteLength(resized,"append"),resized);
  assert.equal(api.changeRouteLength({...resized,portable:true},"remove-last").portable,false);
  const altered=api.editRouteEdge(routeExample,0,{side:"arrival",field:"room",value:"teras"});
  assert.equal(altered.portable,false);
  assert.equal(altered.actor,"ipek");
  assert.equal(altered.edges[0].arrival.name,"");
  assert.equal(altered.edges[0].arrival.depth,"");
  assert.equal(altered.edges[1],routeExample.edges[1],"no silent subsequent reconnect or overwrite");
  assert.throws(()=>api.inspectProjectRoute(routeProject,approved,altered),/adı 1–64/);
  const moved=api.editRouteEdge(routeExample,0,{side:"exit",field:"room",value:"depo"});
  assert.equal(moved.actor,"");
  assert.equal(moved.portable,false);
  assert.equal(api.pickRouteActor(routeExample,"ipek"),routeExample);
  assert.equal(api.pickRouteActor(routeExample,"su").portable,false);
});

test("authored six-step chain can traverse different rooms without revisiting any exact variant",async t=>{
  const api=await boot(t);
  const proof={...renderer,batches:[1,2].map(number=>({
    number,story:{
      locations:["a","b","c","d"].map(id=>({id,label:"Aynı görünen oda"})),
      characters:number===1?[{id:"ipek",location:"a",name:"İpek"}]:[],
    },
  }))};
  const stops=[[1,"a"],[2,"a"],[1,"b"],[2,"b"],[1,"c"],[2,"c"],[1,"d"]];
  const edges=stops.slice(0,6).map(([out,from],index)=>({
    exit:{package:String(out),room:from,name:`Çıkış ${index+1}`,x:"-125",depth:"180"},
    arrival:{package:String(stops[index+1][0]),room:stops[index+1][1],name:`Varış ${index+1}`,x:"125",depth:"180"},
  }));
  const review=api.inspectProjectRoute(proof,approved,{actor:"ipek",edges,portable:true});
  assert.equal(review.plan.baglantilar.length,6);
  assert.equal(review.plan.baglantilar[5].varis.mekan,"d");
  assert.deepEqual(review.edges.slice(1).map(edge=>edge.stagingDistance),[250,250,250,250,250]);
  assert.ok((await api.makeRouteReceipt(review)).byteView.byteLength<=8192);
});

const observationRoute=editedRoute(1,"exit",{x:"171",depth:"191"});
const row=(name,style,x,resident="")=>({name,style,x,depth:"145",resident,clue:name+" için iki ölçümü incele."});
const scopedObservations={
  "1:avlu":[row("Defter","defter","-75"),row("İlk mercek","mercek","75")],
  "2:avlu":[row("Örnek taşlar","numune","-75","berk"),row("Orta defter","defter","0"),row("Optik çizgi","mercek","75")],
  "3:avlu":[row("Son numune","numune","0")],
};
const changeObs=(group,index,patch)=>Object.fromEntries(Object.entries(scopedObservations).map(([key,value])=>
  [key,key===group?value.map((item,slot)=>slot===index?{...item,...patch}:item):value]));

test("V4 independently approves exact room-specific ranked observations without altering old route formats",async t=>{
  const api=await boot(t);
  const review=api.inspectProjectObservations(routeProject,approved,observationRoute,scopedObservations,true);
  const earlier=api.inspectProjectRoute(routeProject,approved,observationRoute);
  assert.deepEqual(review.plan.baglantilar,earlier.plan.baglantilar);
  assert.deepEqual(review.plan.oyuncu,earlier.plan.oyuncu);
  assert.deepEqual(Object.keys(review.plan),["surum","calisma_sha256","oyuncu","baglantilar","ipuclari"]);
  assert.equal(earlier.plan.surum,2);
  assert.equal(review.plan.surum,4);
  assert.deepEqual(review.rooms.map(room=>room.key),["1:avlu","2:avlu","3:avlu"]);
  assert.deepEqual(review.plan.ipuclari.map(g=>g.gozlemler.length),[2,3,1]);
  assert.deepEqual(review.plan.ipuclari[1].gozlemler[0],{
    ad:"Örnek taşlar",metin:"Örnek taşlar için iki ölçümü incele.",
    x_cm:-75,derinlik_cm:145,karakter:"berk",tur:"numune",
  });
  assert.equal(review.plan.ipuclari[0].gozlemler[0].karakter,null);
  const sealed=await api.makeObservationReceipt(review);
  assert.equal(new TextDecoder().decode(sealed.byteView),JSON.stringify(review.plan)+"\n");
  assert.equal(sealed.sha256,createHash("sha256").update(sealed.byteView).digest("hex"));
  const reordered={...scopedObservations,"1:avlu":[...scopedObservations["1:avlu"]].reverse()};
  assert.notEqual((await api.makeObservationReceipt(api.inspectProjectObservations(
    routeProject,approved,observationRoute,reordered,true))).sha256,sealed.sha256);
});

test("V4 refuses wrong approval, references, protected shape or placement, and excessive payload",async t=>{
  const api=await boot(t);
  const inspect=(groups=scopedObservations,consent=true)=>api.inspectProjectObservations(
    routeProject,approved,observationRoute,groups,consent);
  assert.throws(()=>inspect(scopedObservations,false),/açıkça onayla/);
  assert.throws(()=>inspect({...scopedObservations,"3:avlu":[]}),/tek|1–3/);
  assert.throws(()=>inspect(changeObs("1:avlu",0,{resident:"ipek"})),/başka gerçek/);
  assert.throws(()=>inspect(changeObs("2:avlu",0,{resident:"su"})),/bu dilimdeki/);
  assert.throws(()=>inspect(changeObs("2:avlu",1,{style:"__proto__"})),/nesne türü/);
  assert.throws(()=>inspect(changeObs("2:avlu",1,{clue:"a\u202Eb"})),/görünür/);
  assert.throws(()=>inspect(changeObs("2:avlu",1,{clue:"ş".repeat(221)})),/1–220/);
  assert.throws(()=>inspect(changeObs("2:avlu",0,{x:"-86",depth:"188"})),/80 cm/);
  assert.doesNotThrow(()=>inspect(changeObs("2:avlu",0,{x:"-85",depth:"188"})));
  assert.throws(()=>inspect(changeObs("2:avlu",1,{x:"-6"})),/70 cm/);
  assert.doesNotThrow(()=>inspect(changeObs("2:avlu",1,{x:"-5"})));
  assert.throws(()=>inspect(changeObs("2:avlu",0,{depth:"211"})),/tam santimetre/);
  const valid=inspect();
  await assert.rejects(api.makeObservationReceipt({...valid,plan:{...valid.plan,padding:"a".repeat(24576)}}),/24 KiB/);
});

test("V4 drafts never move to a similarly named room while unrelated verified slice work survives",async t=>{
  const api=await boot(t);
  const split=api.editRouteEdge(observationRoute,0,{side:"exit",field:"room",value:"depo"});
  assert.equal(api.observationRooms(routeProject,split)[0].key,"1:depo");
  const kept=api.pruneObservations(scopedObservations,routeProject,split);
  assert.deepEqual(Object.keys(kept),["2:avlu","3:avlu"]);
  assert.equal(kept["1:depo"],undefined);
  const broken=api.editRouteEdge(observationRoute,1,{side:"exit",field:"room",value:"teras"});
  assert.deepEqual(api.observationRooms(routeProject,broken),[]);
  assert.deepEqual(api.pruneObservations(scopedObservations,routeProject,broken),scopedObservations);
});

const decisionGroups=Object.fromEntries(["1:avlu","2:avlu","3:avlu"].map((key,i)=>[key,{
  question:`${i+1}. mekânda hangi dayanak var?`,first:"Yerel defter",second:"İncelenen numune",
  right:String(i%2),retry:"İlk işarete bakıp yeniden dene.",accept:"Yerel gözlem dayanağı doğruladı.",
}]));

test("V5 keeps V4 scene and gate receipts exact while sealing per-slice explicit decisions locally",async t=>{
  const api=await boot(t);
  const review=api.inspectProjectDecisions(routeProject,approved,observationRoute,scopedObservations,true,decisionGroups,true);
  const earlier=api.inspectProjectObservations(routeProject,approved,observationRoute,scopedObservations,true);
  assert.equal(earlier.plan.surum,4);
  assert.equal(review.plan.surum,5);
  assert.deepEqual(review.plan.baglantilar,earlier.plan.baglantilar);
  assert.deepEqual(review.plan.ipuclari.map(({karar:_,...row})=>row),earlier.plan.ipuclari);
  assert.deepEqual(review.plan.ipuclari.map(group=>group.karar.dogru),[0,1,0]);
  assert.deepEqual(Object.keys(review.plan.ipuclari[0].karar),["soru","secenekler","dogru","yanlis_yanit","dogru_yanit"]);
  const receipt=await api.makeDecisionReceipt(review);
  assert.equal(new TextDecoder().decode(receipt.byteView),JSON.stringify(review.plan)+"\n");
  assert.equal(receipt.sha256,createHash("sha256").update(receipt.byteView).digest("hex"));
  const changed=api.inspectProjectDecisions(routeProject,approved,observationRoute,scopedObservations,true,
    {...decisionGroups,"2:avlu":{...decisionGroups["2:avlu"],right:"0"}},true);
  assert.notEqual((await api.makeDecisionReceipt(changed)).sha256,receipt.sha256);
});

test("V5 refuses missing independent approval, implicit or duplicate choices, same replies, and oversized payload",async t=>{
  const api=await boot(t);
  const inspect=(groups=decisionGroups,consent=true,observations=true)=>api.inspectProjectDecisions(
    routeProject,approved,observationRoute,scopedObservations,observations,groups,consent);
  const changes=patch=>({...decisionGroups,"2:avlu":{...decisionGroups["2:avlu"],...patch}});
  assert.throws(()=>inspect(decisionGroups,false),/iki yanıtına yerel dosya/);
  assert.throws(()=>inspect(decisionGroups,true,false),/gözlemlerin.*onayla/);
  assert.throws(()=>inspect({...decisionGroups,"3:avlu":undefined}),/karar sorusu/);
  assert.throws(()=>inspect(changes({second:"YEREL DEFTER"})),/birbirinden farklı/);
  assert.throws(()=>inspect(changes({right:""})),/açıkça işaretle/);
  assert.throws(()=>inspect(changes({right:"2"})),/açıkça işaretle/);
  assert.throws(()=>inspect(changes({accept:decisionGroups["2:avlu"].retry})),/birbirinden farklı/);
  assert.throws(()=>inspect(changes({question:"x".repeat(141)})),/1–140/);
  assert.throws(()=>inspect(changes({first:"x".repeat(101)})),/1–100/);
  assert.throws(()=>inspect(changes({retry:"Bozuk\u202e"})),/görünür/);
  const exact=inspect();
  await assert.rejects(api.makeDecisionReceipt({...exact,plan:{...exact.plan,padding:"a".repeat(32768)}}),/32 KiB/);
});

const branchGroups=Object.fromEntries(["1:avlu","2:avlu","3:avlu"].map((key,i)=>[key,{
  question:`${i+1}. mekânda hangi yolu seçersin?`,first:"Yerel defter",second:"İncelenen numune",
  firstResult:"Yerel defter dayanak oluyor.",secondResult:"İncelenen numune dayanak oluyor.",
  recall:i===0?"":"1:avlu",firstRecall:"Önce defteri seçtin.",secondRecall:"Önce numuneyi seçtin.",
}]));

test("V6 branches are author-approved and remember the exact earlier packet variant without rerouting",async t=>{
  const api=await boot(t);
  const review=api.inspectProjectBranches(routeProject,approved,observationRoute,scopedObservations,true,branchGroups,true);
  const earlier=api.inspectProjectObservations(routeProject,approved,observationRoute,scopedObservations,true);
  assert.equal(review.plan.surum,6);
  assert.deepEqual(review.plan.baglantilar,earlier.plan.baglantilar);
  assert.deepEqual(review.plan.ipuclari.map(({karar:_,...row})=>row),earlier.plan.ipuclari);
  assert.equal(review.plan.ipuclari[0].karar.hatirla,null);
  assert.deepEqual(review.plan.ipuclari[1].karar.hatirla,{paket:1,mekan:"avlu",yanitlar:["Önce defteri seçtin.","Önce numuneyi seçtin."]});
  const sealed=await api.makeBranchReceipt(review);
  assert.equal(new TextDecoder().decode(sealed.byteView),JSON.stringify(review.plan)+"\n");
  assert.equal(sealed.sha256,createHash("sha256").update(sealed.byteView).digest("hex"));
  const changed=api.inspectProjectBranches(routeProject,approved,observationRoute,scopedObservations,true,
    {...branchGroups,"3:avlu":{...branchGroups["3:avlu"],recall:"2:avlu"}},true);
  assert.notEqual((await api.makeBranchReceipt(changed)).sha256,sealed.sha256);
});

test("V6 refuses missing independent approval, present/future variants and identical consequence pairs",async t=>{
  const api=await boot(t);
  const inspect=(groups=branchGroups,consent=true)=>api.inspectProjectBranches(
    routeProject,approved,observationRoute,scopedObservations,true,groups,consent);
  const changes=patch=>({...branchGroups,"2:avlu":{...branchGroups["2:avlu"],...patch}});
  assert.throws(()=>inspect(branchGroups,false),/geçmiş dayanağına.*açıkça izin/);
  assert.throws(()=>inspect(changes({recall:"2:avlu"})),/daha önceki tam onaylı/);
  assert.throws(()=>inspect(changes({recall:"3:avlu"})),/daha önceki tam onaylı/);
  assert.throws(()=>inspect(changes({recall:"1:depo"})),/daha önceki tam onaylı/);
  assert.throws(()=>inspect(changes({firstRecall:"ışık",secondRecall:"IŞIK"})),/birbirinden farklı/);
  assert.throws(()=>inspect(changes({secondResult:branchGroups["2:avlu"].firstResult})),/birbirinden farklı/);
  assert.throws(()=>inspect(changes({firstResult:"ş".repeat(221)})),/1–220/);
  const exact=inspect();
  await assert.rejects(api.makeBranchReceipt({...exact,plan:{...exact.plan,padding:"a".repeat(32768)}}),/32 KiB/);
});

const diamondPoint=(packageId,room,name,x)=>({package:String(packageId),room,name,x:String(x),depth:"190"});
const diamondDraft={...routeExample,edges:[
  {exit:diamondPoint(1,"avlu","Doğu çıkışı",165),arrival:diamondPoint(2,"avlu","Doğu varışı",-165)},
  {exit:diamondPoint(1,"avlu","Batı çıkışı",-165),arrival:diamondPoint(2,"teras","Batı varışı",165)},
  {exit:diamondPoint(2,"avlu","Doğu dönüşü",165),arrival:diamondPoint(3,"avlu","Doğu birleşimi",-165)},
  {exit:diamondPoint(2,"teras","Batı dönüşü",-165),arrival:diamondPoint(3,"avlu","Batı birleşimi",165)},
]};
const diamondObservations={...scopedObservations,"2:teras":[row("Batı numunesi","numune","0")]};
const diamondBranches={...branchGroups,"2:teras":{...branchGroups["2:avlu"]}};

test("V7 approves exactly two explicitly named portal paths to a common exact rejoin without guessing topology",async t=>{
  const api=await boot(t);
  const review=api.inspectProjectDiamond(routeProject,approved,diamondDraft,diamondObservations,true,diamondBranches,true);
  assert.equal(api.emptyProjectDiamond().edges.length,4);
  assert.equal(review.plan.surum,7);
  assert.deepEqual(review.plan.yol,{secimler:["ayrim-gecidi-1","ayrim-gecidi-2"],donusler:["ayrim-gecidi-3","ayrim-gecidi-4"]});
  assert.deepEqual(review.plan.baglantilar.map(link=>[link.cikis.mekan,link.varis.mekan]),
    [["avlu","avlu"],["avlu","teras"],["avlu","avlu"],["teras","avlu"]]);
  assert.deepEqual(review.rooms.map(room=>room.key),["1:avlu","2:avlu","2:teras","3:avlu"]);
  const sealed=await api.makeDiamondReceipt(review);
  assert.equal(new TextDecoder().decode(sealed.byteView),JSON.stringify(review.plan)+"\n");
  assert.equal(sealed.sha256,createHash("sha256").update(sealed.byteView).digest("hex"));
});

test("V7 refuses collapsed alternatives, overlap at split/rejoin and remembering the untraversed choice",async t=>{
  const api=await boot(t);
  const inspect=(draft=diamondDraft,branches=diamondBranches,allowed=true)=>
    api.inspectProjectDiamond(routeProject,approved,draft,diamondObservations,true,branches,allowed);
  const change=(i,end,patch)=>({...diamondDraft,edges:diamondDraft.edges.map((edge,j)=>j===i?{...edge,[end]:{...edge[end],...patch}}:edge)});
  assert.throws(()=>inspect(change(1,"arrival",{room:"avlu"})),/aynı ayrım.*iki farklı dal/);
  assert.throws(()=>inspect(change(3,"exit",{room:"avlu"})),/aynı ayrım.*iki farklı dal/);
  assert.throws(()=>inspect(change(1,"exit",{x:"106"})),/iki onaylı işaret en az 60 cm/);
  assert.throws(()=>inspect(change(3,"arrival",{x:"-150"})),/iki onaylı işaret en az 60 cm/);
  assert.throws(()=>inspect(change(1,"exit",{name:diamondDraft.edges[0].exit.name})),/sekiz işaret adı/);
  assert.throws(()=>inspect(diamondDraft,{...diamondBranches,"3:avlu":{...diamondBranches["3:avlu"],recall:"2:avlu"}}),/daha önceki tam onaylı/);
  assert.throws(()=>inspect(diamondDraft,diamondBranches,false),/açıkça izin/);
});

test("local V7 authoring restores exact text and endpoints but gives no imported approval",async t=>{
  const api=await boot(t);
  const old=api.inspectProjectDiamond(routeProject,approved,diamondDraft,diamondObservations,true,diamondBranches,true);
  const first=await api.makeDiamondReceipt(old);
  const read=api.readProjectDiamondDraft(first.byteView.buffer,routeProject,approved);
  assert.deepEqual(read.draft,{...diamondDraft,portable:false});
  assert.equal(read.observations["2:teras"][0].name,"Batı numunesi");
  assert.equal(read.branches["2:teras"].recall,"1:avlu");
  const onceAgain=api.inspectProjectDiamond(routeProject,approved,{...read.draft,portable:true},read.observations,true,read.branches,true);
  assert.equal((await api.makeDiamondReceipt(onceAgain)).sha256,first.sha256);
  const edited={...read.branches,"2:teras":{...read.branches["2:teras"],firstResult:"Yeni yerel taslak sonucu."}};
  const newReview=api.inspectProjectDiamond(routeProject,approved,{...read.draft,portable:true},read.observations,true,edited,true);
  assert.notEqual((await api.makeDiamondReceipt(newReview)).sha256,first.sha256);
});

test("reopening refuses mismatched delivery, invented mapping, identity, invisible text and malformed records",async t=>{
  const api=await boot(t);
  const old=api.inspectProjectDiamond(routeProject,approved,diamondDraft,diamondObservations,true,diamondBranches,true);
  const encode=data=>new TextEncoder().encode(JSON.stringify(data)).buffer;
  const read=(bytes,workspace=approved)=>api.readProjectDiamondDraft(bytes,routeProject,workspace);
  const altered=(edit)=>{
    const data=structuredClone(old.plan);
    edit(data);
    return encode(data);
  };
  assert.throws(()=>read(encode(old.plan),"e".repeat(64)),/açık Godot teslimine ait/);
  assert.throws(()=>read(altered(data=>data.surum=6)),/sürüm 7/);
  for(const changed of [
    data=>data.yol.secimler.reverse(),
    data=>data.oyuncu.paket=2,
    data=>data.oyuncu.tasima=false,
    data=>data.baglantilar[0].kimlik="baska-yol",
    data=>data.ipuclari.reverse(),
  ]) assert.throws(()=>read(altered(changed)),/kesin oyuncu ve geçit bağlantılarını/);
  assert.throws(()=>read(altered(data=>data.ipuclari[1].karar.soru+="\u202e")),/görünür/);
  assert.throws(()=>read(altered(data=>data.ipuclari[1].mekan=data.ipuclari[2].mekan)),/birden fazla/);
  assert.throws(()=>read(altered(data=>data.baglantilar[0].cikis.x_cm=1.5)),/tam sayı/);
  assert.throws(()=>read(altered(data=>data.ipuclari[0].karar.beklenmeyen=true)),/beklenmeyen alan/);
  assert.throws(()=>read(new ArrayBuffer(32769)),/sınır/);
});

test("every supported linear route reopens as an exact editable draft without transporting consent",async t=>{
  const api=await boot(t);
  const variants=[
    [2,api.makeRouteReceipt,(draft)=>api.inspectProjectRoute(routeProject,approved,draft)],
    [4,api.makeObservationReceipt,(draft,groups)=>api.inspectProjectObservations(routeProject,approved,draft,groups,true)],
    [5,api.makeDecisionReceipt,(draft,groups,decisions)=>api.inspectProjectDecisions(routeProject,approved,draft,groups,true,decisions,true)],
    [6,api.makeBranchReceipt,(draft,groups,_,branches)=>api.inspectProjectBranches(routeProject,approved,draft,groups,true,branches,true)],
  ];
  for (const [version,seal,inspect] of variants) {
    const original=inspect(observationRoute,scopedObservations,decisionGroups,branchGroups);
    const sealed=await seal(original);
    const read=api.readProjectRouteDraft(sealed.byteView.buffer,routeProject,approved,version);
    assert.deepEqual(read.draft,{...observationRoute,portable:false});
    assert.throws(()=>inspect(read.draft,read.observations,read.decisions,read.branches),/izin/u);
    const onceAgain=await seal(inspect({...read.draft,portable:true},read.observations,read.decisions,read.branches));
    assert.deepEqual(onceAgain.byteView,sealed.byteView);
    assert.equal(onceAgain.sha256,sealed.sha256);

    const change=(edit)=>{
      const copy=structuredClone(original.plan);
      edit(copy);
      return new TextEncoder().encode(JSON.stringify(copy)).buffer;
    };
    const readRaw=(bytes)=>api.readProjectRouteDraft(bytes,routeProject,approved,version);
    assert.throws(()=>readRaw(change(row=>row.calisma_sha256="b".repeat(64))),/açık Godot teslimine ait/);
    assert.throws(()=>readRaw(change(row=>row.surum=3)),/sürüm/);
    assert.throws(()=>readRaw(change(row=>row.oyuncu.tasima=false)),/kesin oyuncu/);
    assert.throws(()=>readRaw(change(row=>row.baglantilar[0].kimlik="baska-ad")),/kesin oyuncu/);
    assert.throws(()=>readRaw(new ArrayBuffer(api.PROJECT_ROUTE_IMPORT_BYTES[version]+1)),/sınır/);
    const text=JSON.stringify(original.plan).replace('"surum":','"surum":3,"surum":');
    assert.throws(()=>readRaw(new TextEncoder().encode(text).buffer),/yinelen|tekrar|benzersiz/i);
    if(version>=4) assert.throws(()=>readRaw(change(row=>row.ipuclari.reverse())),/kesin oyuncu/);
    if(version===5) assert.throws(()=>readRaw(change(row=>row.ipuclari[1].karar.dogru=2)),/dayanaklı seçeneği/u);
    if(version===6) assert.throws(()=>readRaw(change(row=>row.ipuclari[1].karar.hatirla.mekan="depo")),/onaylı/u);
  }
});

test("route revision restores full per-room authored data after a slice was discarded",async t=>{
  const api=await boot(t);
  const revision=api.history;
  const original=revision.projectRouteContent(observationRoute,scopedObservations,decisionGroups,branchGroups);
  const initial=revision.newStoryRouteHistory(original);
  const partial={...observationRoute,edges:observationRoute.edges.slice(0,1)};
  const edited=revision.projectRouteContent(partial,api.pruneObservations(scopedObservations,routeProject,partial),
    api.pruneObservations(decisionGroups,routeProject,partial),api.pruneObservations(branchGroups,routeProject,partial));
  const next=revision.recordStoryRouteRevision(initial,"Dilim kaldırıldı",edited);
  assert.equal(next.current.content.observations["3:avlu"],undefined);
  assert.equal(next.current.content.decisions["3:avlu"],undefined);
  assert.equal(next.current.content.branches["3:avlu"],undefined);
  const restored=revision.stepStoryRouteRevision(next,"back");
  assert.deepEqual(restored.current.content,original);
  assert.deepEqual(revision.stepStoryRouteRevision(restored,"forward"),next);
  const separate=revision.recordStoryRouteRevision(restored,"Yeni oyuncu",
    {...original,draft:{...original.draft,actor:"farkli"}});
  assert.equal(separate.future.length,0);
  assert.deepEqual(separate.current.content.observations,original.observations);
});

test("revision history is bounded, de-duplicates no-op edits and cannot retain approval or local path",async t=>{
  const api=await boot(t);
  const revision=api.history;
  const original=revision.projectRouteContent(diamondDraft,diamondObservations,{},diamondBranches);
  const maliciousLookingButBenign={...original,draft:{...original.draft,portable:true},
    receipt:{sha256:"e".repeat(64)},filename:"local-only.json"};
  const initial=revision.newStoryRouteHistory(maliciousLookingButBenign);
  assert.deepEqual(initial.current.content,original);
  assert.equal(revision.recordStoryRouteRevision(initial,"Sadece izin",maliciousLookingButBenign),initial);
  let timeline=initial;
  for(let i=1;i<=53;i++){
    timeline=revision.recordStoryRouteRevision(timeline,"Düzenleme "+i,
      {...maliciousLookingButBenign,draft:{...original.draft,actor:"kisi-"+i,portable:true}});
  }
  assert.equal(timeline.past.length,revision.PROJECT_REVISION_LIMIT);
  assert.equal(timeline.current.content.draft.actor,"kisi-53");
  assert.equal(Object.keys(timeline.current.content).join(","),"draft,observations,decisions,branches");
  assert.equal(Object.hasOwn(timeline.current.content.draft,"portable"),false);
  for(let i=0;i<revision.PROJECT_REVISION_LIMIT;i++)timeline=revision.stepStoryRouteRevision(timeline,"back");
  assert.equal(timeline.current.content.draft.actor,"kisi-13");
  assert.equal(revision.stepStoryRouteRevision(timeline,"back"),timeline);
  for(let i=0;i<revision.PROJECT_REVISION_LIMIT;i++)timeline=revision.stepStoryRouteRevision(timeline,"forward");
  assert.equal(timeline.current.content.draft.actor,"kisi-53");
  assert.equal(revision.stepStoryRouteRevision(timeline,"forward"),timeline);
});
