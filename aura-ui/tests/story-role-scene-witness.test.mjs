import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "vite";

const encode=data=>new TextEncoder().encode(JSON.stringify(data)+"\n").buffer;
const sha=bytes=>createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
const full=sign=>sign.repeat(64);

async function fixture(t,size=30) {
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const api=await vite.ssrLoadModule("/src/spatial/storyRoleAdoption.ts");
  const witness=await vite.ssrLoadModule("/src/spatial/storyRoleSceneWitness.ts");
  const sourceSha=full("a"), premise="İki saatin kaydı farklı.";
  const roles=Array.from({length:size},(_,i)=>({kimlik:"rol-"+(i+1),rol:"Görev "+(i+1),amac:"Amaç "+(i+1),gerekce:"Gerekçe "+(i+1)}));
  const reference=await api.prepareRoleReference(encode({
    surum:1,kaynak_sha256:sourceSha,onerilen_sayi:size,gerekce:"Her görevli farklı kaydı okur.",roller:roles,
  }),sourceSha,premise,size);
  const old=await api.inspectRoleStory(encode({surum:1,title:"İki saat",premise,locations:[
    {id:"atolye",label:"Atölye",kind:"workshop",hook:"İlk saat durdu."},
    {id:"giris",label:"Saat girişi",kind:"entry",hook:"İkinci saat durdu."},
  ],characters:roles.map(({kimlik,rol,amac},i)=>({
    id:kimlik,name:"Kişi "+(i+1),role:rol,goal:amac,location:i===size-1?"giris":"atolye",
    height:1.6,shoulders:.22,arms:.32,palette:"mavi",prop:"tabletlite",
  }))}),reference);
  const draft=api.beginRoleCastSceneEdit(old);
  draft.actors["rol-1"]={name:"Gece gözlemcisi",location:"giris"};
  draft.rooms.giris={label:"Saat çatısı",kind:"roof",hook:"Saat yeniden çalıştı."};
  const revised=await api.inspectRoleCastSceneEdit(old,reference,draft);
  const details=(source,role,batch,cast,baseHash)=>{
    const actor=source.characters.find(actor=>actor.id===role.kimlik);
    const room=source.locations.find(room=>room.id===actor.location);
    return {ad:actor.name,mekan:room.id,mekan_adi:room.label,duzen:room.kind,paket:batch,
      sahne:`p${String(batch).padStart(4,"0")}-${room.id}`,kadro:cast,
      sahne_sha256:full(baseHash),karakter_sha256:full("c"),kemik_sayisi:16,klipler:["Adım","Bekleme"],ag_sayisi:7};
  };
  const last=roles.at(-1),first=roles[0];
  const baselineCast=roles.slice(0,25).map(role=>role.kimlik);
  const proof={
    surum:1,profil:"yerel-rol-sahne-tanigi-1",oyku_sha256:sourceSha,rol_sha256:reference.roleSha,
    onceki:{kadro_sha256:old.sha,teslim_sha256:full("d"),dizin_sha256:full("a"),karakter_sayisi:size,sahne_sayisi:3},
    sonraki:{kadro_sha256:revised.sha,teslim_sha256:full("e"),dizin_sha256:full("b"),karakter_sayisi:size,sahne_sayisi:3},
    karakterler:[
      {kimlik:first.kimlik,rol:first.rol,amac:first.amac,onceki:details(old,first,1,baselineCast,"d"),
        sonraki:details(revised,first,1,[first.kimlik],"e")},
      {kimlik:last.kimlik,rol:last.rol,amac:last.amac,onceki:details(old,last,2,[last.kimlik],"d"),
        sonraki:details(revised,last,2,[last.kimlik],"e")},
    ],
  };
  const read=(raw=encode(proof),expected=sha(raw))=>witness.inspectRoleSceneWitness(raw,expected,old,revised,reference);
  return {api,witness,old,revised,draft,reference,proof,read};
}

test("source-aware native witness preserves stable role order but compares exact prior/revised packing",async t=>{
  const {proof,read}=await fixture(t,37);
  const checked=await read();
  assert.equal(checked.digest,sha(encode(proof)));
  assert.equal(checked.before.receiptSha,full("d"));
  assert.equal(checked.after.receiptSha,full("e"));
  const [changed,last]=checked.people;
  assert.equal(changed.id,"rol-1");
  assert.equal(changed.before.room,"atolye");
  assert.equal(changed.before.cast.length,25);
  assert.equal(changed.after.room,"giris");
  assert.equal(changed.after.scene,"p0001-giris");
  assert.equal(changed.after.layout,"roof");
  assert.deepEqual(changed.after.cast,["rol-1"]);
  assert.deepEqual(changed.after.clips,["Adım","Bekleme"]);
  assert.equal(last.id,"rol-37");
  assert.equal(last.before.scene,last.after.scene);
  assert.notEqual(last.before.packedSceneSha,last.after.packedSceneSha);
  for(const key of ["onay","files","bytes","sourcePath","url"]) assert.equal(Object.hasOwn(checked,key),false);
});

test("wrong exact witness hash, stale study, swapped original/revision, and mismatched immutable roles reject",async t=>{
  const {proof,read}=await fixture(t);
  await assert.rejects(read(encode(proof),full("f")),/seçilen dosyayla eşleşmiyor/u);
  for(const change of [
    value=>value.onceki.kadro_sha256=value.sonraki.kadro_sha256,
    value=>value.sonraki.karakter_sayisi--,
    value=>value.rol_sha256=full("f"),
    value=>value.oyku_sha256=full("b"),
    value=>value.sonraki.teslim_sha256=value.onceki.teslim_sha256,
    value=>value.karakterler[0].rol="Sahte görev",
    value=>value.karakterler[1].amac="Farklı amaç",
    value=>value.karakterler[1].kimlik=value.karakterler[0].kimlik,
    value=>value.karakterler.push({...value.karakterler[0],kimlik:"rol-99"}),
  ]) {
    const bad=structuredClone(proof);
    change(bad);
    await assert.rejects(read(encode(bad)),/farklı|eşleşmiyor|ait değil|ayrı Godot|yinelenen/u);
  }
});

test("witness fails closed for altered native scene identities, geometry kinds, roster or rig claims",async t=>{
  const {proof,read,witness}=await fixture(t);
  const edits=[
    actor=>actor.sahne="p0002-giris",
    actor=>actor.ad="Aynı olmayan kişi",
    actor=>actor.kadro=["rol-2"],
    actor=>actor.kadro=["rol-1","rol-1"],
    actor=>actor.duzen="entry",
    actor=>actor.mekan="atolye",
    actor=>actor.paket=0,
    actor=>actor.ag_sayisi=0,
    actor=>actor.kemik_sayisi=100,
    actor=>actor.klipler=["Bekleme","Selamlama"],
    actor=>actor.sahne_sha256="bozuk",
    actor=>actor.externalPath="yerel-dosya",
  ];
  for(const change of edits) {
    const bad=structuredClone(proof);
    change(bad.karakterler[0].sonraki);
    await assert.rejects(read(encode(bad)),/farklı|yerleştiriyor|tekrar|dışında|bulunmuyor|geçersiz|beklenmeyen/u);
  }
  await assert.rejects(read(new ArrayBuffer(witness.ROLE_SCENE_WITNESS_BYTES+1)),/sınır/u);
  const duplicate=JSON.stringify(proof).replace('"surum":1','"surum":1,"surum":1');
  await assert.rejects(read(new TextEncoder().encode(duplicate).buffer),/yinelen|tekrar/u);
});

test("review hash binds a copied witness and padded input is rendered as exact native-compatible source",async t=>{
  const {api,old,reference,draft,proof,read}=await fixture(t);
  const bytes=encode(proof);
  const readPending=read(bytes);
  new Uint8Array(bytes).fill(0);
  assert.equal((await readPending).people[0].id,"rol-1");

  draft.actors["rol-1"]={name:"  Nisan Gecegözcüsü  ",location:"giris"};
  draft.rooms.giris={label:"  Saat çatısı  ",kind:"roof",hook:"  Zilin sesini dinlerler.  "};
  const revised=await api.inspectRoleCastSceneEdit(old,reference,draft);
  const canonical=JSON.parse(new TextDecoder().decode(revised.bytes));
  assert.equal(revised.sha,sha(revised.bytes));
  assert.equal(canonical.characters[0].name,"Nisan Gecegözcüsü");
  assert.equal(canonical.locations[1].label,"Saat çatısı");
  assert.equal(canonical.locations[1].hook,"Zilin sesini dinlerler.");
  assert.equal(canonical.characters.length,30);
});

test("many independent native witness files extend one exact delivery pair without mixing roles or claims",async t=>{
  const {witness,proof,reference,read}=await fixture(t,37);
  const initially=await read();
  const extra=structuredClone(proof);
  const next=extra.karakterler[0];
  Object.assign(next,{kimlik:"rol-2",rol:"Görev 2",amac:"Amaç 2"});
  next.onceki.ad="Kişi 2";
  next.sonraki={...next.onceki,sahne_sha256:full("f"),kadro:["rol-2","rol-3"]};
  extra.karakterler=[next];
  const separately=await read(encode(extra));
  const result=witness.combineRoleSceneWitnesses([initially,separately],reference);
  assert.deepEqual(result.people.map(row=>row.id),["rol-1","rol-2","rol-37"]);
  assert.deepEqual(result.parts.map(part=>part.people),[["rol-1","rol-37"],["rol-2"]]);
  assert.deepEqual(witness.combineRoleSceneWitnesses([initially],reference).people.map(row=>row.id),["rol-1","rol-37"]);
  assert.equal(witness.combineRoleSceneWitnesses([],reference),null);
  assert.throws(()=>witness.combineRoleSceneWitnesses([initially,separately,separately],reference),/zaten karşılaştırmaya/u);
  const pairMismatch=structuredClone(extra);
  pairMismatch.sonraki.teslim_sha256=full("1");
  const validOtherPair=await read(encode(pairMismatch));
  assert.throws(()=>witness.combineRoleSceneWitnesses([initially,validOtherPair],reference),/aynı iki Godot teslimine ait değil/u);
  const duplicate=structuredClone(proof);
  duplicate.karakterler=[duplicate.karakterler[1]];
  const separateButSameActor=await read(encode(duplicate));
  assert.throws(()=>witness.combineRoleSceneWitnesses([initially,separateButSameActor],reference),/başka bir tanık/u);
});
