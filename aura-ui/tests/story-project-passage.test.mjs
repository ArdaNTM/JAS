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
  return server.ssrLoadModule("/src/spatial/storyProjectPassage.ts");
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
