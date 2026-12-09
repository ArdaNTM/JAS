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
  const api=await local.ssrLoadModule("/src/spatial/storyRoleRouteAudit.ts");
  const sourceSha=stamp("0"),roleSha=stamp("1");
  const actors=[["rol-1","Nisan","atolye"],["rol-2","Duru","atolye"],["rol-3","Bora","giris"],["rol-4","Su","arsiv"]];
  const before={sha:stamp("a"),roleSha,locations:[
    {id:"atolye",kind:"workshop"},{id:"giris",kind:"entry"},{id:"arsiv",kind:"workshop"},
  ],characters:actors.map(([id,name,location])=>({id,name,location}))};
  const after={...before,sha:stamp("b"),
    characters:before.characters.map(actor=>actor.id==="rol-1"?{...actor,location:"giris"}:actor),
    locations:before.locations.map(room=>room.id==="giris"?{...room,kind:"roof"}:room),
  };
  const roles={roleSha,sourceSha,proposal:{roles:actors.map(([id,name])=>({kimlik:id,rol:name,amac:name+" görevi"}))}};
  const priorReceipt=stamp("c"),nextReceipt=stamp("d");
  const route={surum:6,calisma_sha256:priorReceipt,oyuncu:{paket:1,kimlik:"rol-1",tasima:true},baglantilar:[
    {kimlik:"ilk",cikis:{paket:1,mekan:"atolye",ad:"İlk eşik",x_cm:165,derinlik_cm:190},
     varis:{paket:2,mekan:"giris",ad:"Girişin eski eşiği",x_cm:-165,derinlik_cm:190}},
    {kimlik:"son",cikis:{paket:2,mekan:"giris",ad:"Girişin eski çıkışı",x_cm:165,derinlik_cm:190},
     varis:{paket:3,mekan:"arsiv",ad:"Arşiv eşiği",x_cm:-165,derinlik_cm:190}},
  ],ipuclari:[
    {paket:1,mekan:"atolye",gozlemler:[{ad:"Defter",karakter:"rol-2"}],karar:{hatirla:null}},
    {paket:2,mekan:"giris",gozlemler:[{ad:"Kayıt",karakter:"rol-3"}],karar:{hatirla:{paket:1,mekan:"atolye",yanitlar:["İlk","İkinci"]}}},
    {paket:3,mekan:"arsiv",gozlemler:[{ad:"Raf",karakter:null}],karar:{hatirla:null}},
  ]};
  const point=(place,oldLayout,newLayout,oldCast,newCast,scenes,findings)=>({...place,
    sahne:`p${String(place.paket).padStart(4,"0")}-${place.mekan}`,
    onceki_duzen:oldLayout,sonraki_duzen:newLayout,onceki_kadro:oldCast,sonraki_kadro:newCast,
    sonraki_ayni_mekan_dilimleri:scenes,bulgular:findings});
  const roof=place=>point(place,"entry","roof",["rol-3"],["rol-1","rol-3"],["p0002-giris"],
    ["duzen-degisti","kadro-degisti","sahne-dosyasi-degisti"]);
  const report={surum:1,profil:"yerel-rol-rota-etkisi-1",oyku_sha256:sourceSha,rol_sha256:roleSha,
    onceki:{kadro_sha256:before.sha,teslim_sha256:priorReceipt,dizin_sha256:stamp("2"),karakter_sayisi:4,sahne_sayisi:3},
    sonraki:{kadro_sha256:after.sha,teslim_sha256:nextReceipt,dizin_sha256:stamp("3"),karakter_sayisi:4,sahne_sayisi:3},
    rota_sha256:sha(encode(route)),rota_surumu:route.surum,
    oyuncu:{kimlik:"rol-1",onceki_sahne:"p0001-atolye",sonraki_sahne:"p0002-giris",ilk_dilimde:false,varista_yinelenir:true},
    gecitler:[
      {kimlik:"ilk",cikis:point(route.baglantilar[0].cikis,"workshop","workshop",["rol-1","rol-2"],null,
        ["p0004-atolye"],["dilim-yok"]),varis:roof(route.baglantilar[0].varis)},
      {kimlik:"son",cikis:roof(route.baglantilar[1].cikis),varis:point(route.baglantilar[1].varis,
        "workshop","workshop",["rol-4"],["rol-4"],["p0003-arsiv"],[])},
    ],
    gozlem_kisileri:[
      {sahne:"p0001-atolye",ad:"Defter",karakter:"rol-2",sonraki_sahne:"p0004-atolye",yerinde:false},
      {sahne:"p0002-giris",ad:"Kayıt",karakter:"rol-3",sonraki_sahne:"p0002-giris",yerinde:true},
    ],
    karar_dayanaklari:[{sahne:"p0002-giris",dayanak_sahne:"p0001-atolye",dayanak_var:false}],
  };
  const parse=(requested=report,old=route,captured=sha(encode(requested)))=>
    api.inspectRoleRouteAudit(encode(requested),encode(old),captured,before,after,roles);
  return {api,report,route,before,after,roles,parse};
}

test("V6 local read keeps missing, changed and stable endpoints and exact recalled scenes distinct",async t=>{
  const {parse,report}=await fixture(t);
  const loaded=await parse();
  assert.equal(loaded.digest,sha(encode(report)));
  assert.equal(loaded.edges[0].departure.scene,"p0001-atolye");
  assert.deepEqual(loaded.edges[0].departure.sources,["p0004-atolye"]);
  assert.equal(loaded.edges[0].departure.newPeople,null);
  assert.deepEqual(loaded.edges[0].arrival.findings,["duzen-degisti","kadro-degisti","sahne-dosyasi-degisti"]);
  assert.deepEqual(loaded.edges[1].arrival.findings,[]);
  assert.equal(loaded.player.newScene,"p0002-giris");
  assert.equal(loaded.player.inArrival,true);
  assert.deepEqual(loaded.observations.map(row=>[row.id,row.stayed]),[["rol-2",false],["rol-3",true]]);
  assert.equal(loaded.recalls[0].exists,false);
  assert.equal(Object.hasOwn(loaded,"onay"),false);
  assert.equal(Object.hasOwn(loaded,"otomatikRota"),false);
});

test("reject exact report/route/delivery binding failure rather than reopen another draft",async t=>{
  const {parse,report,route}=await fixture(t);
  await assert.rejects(parse(report,route,stamp("f")),/rapor izi seçilen dosyayla/u);
  const foreign=structuredClone(route);
  foreign.baglantilar[0].cikis.ad="Başka eşik";
  await assert.rejects(parse(report,foreign),/önceki rota dosyası/u);
  const forged=structuredClone(report);
  forged.rota_sha256=sha(encode(foreign));
  await assert.rejects(parse(forged,foreign),/kesin işaret ve konumuyla/u);
  forged.rota_sha256=sha(encode(route));
  forged.onceki.teslim_sha256=stamp("9");
  await assert.rejects(parse(forged),/orijinal Godot teslimine/u);
  forged.onceki.kadro_sha256=stamp("d");
  await assert.rejects(parse(forged),/açık kadro kaynağına/u);
});

test("reject forged route continuity, stale NPC placement and invented visible options",async t=>{
  const {parse,report}=await fixture(t);
  const candidates=[
    data=>data.gecitler[0].cikis.sonraki_ayni_mekan_dilimleri=["p0007-giris"],
    data=>data.gecitler[0].cikis.sonraki_ayni_mekan_dilimleri=["p0000-atolye"],
    data=>data.gecitler[0].cikis.sonraki_kadro=["rol-2"],
    data=>data.gecitler[0].varis.sonraki_kadro=["rol-2","rol-3"],
    data=>data.gecitler[0].varis.bulgular=["duzen-degisti"],
    data=>data.oyuncu.varista_yinelenir=false,
    data=>data.gozlem_kisileri[0].yerinde=true,
    data=>data.karar_dayanaklari[0].dayanak_var=true,
    data=>data.gozlem_kisileri.length=1,
    data=>data.gecitler.reverse(),
  ];
  for(const mutate of candidates) {
    const invalid=structuredClone(report);
    mutate(invalid);
    await assert.rejects(parse(invalid),/karıştırıyor|geçersiz|tutarsız|bulamadı|uyuşmuyor|yanlış|değiştirdi|sınırı|sırası/u);
  }
});

test("comparison hashes copied bytes and exposes no producer even when input is edited concurrently",async t=>{
  const {api,report,route,before,after,roles}=await fixture(t);
  const raw=encode(report), routeBytes=encode(route);
  const pending=api.inspectRoleRouteAudit(raw,routeBytes,sha(raw),before,after,roles);
  new Uint8Array(raw).fill(0);
  new Uint8Array(routeBytes).fill(0);
  assert.equal((await pending).edges.length,2);
  const oversized=new ArrayBuffer(api.ROLE_ROUTE_AUDIT_BYTES+1);
  await assert.rejects(api.inspectRoleRouteAudit(oversized,encode(route),sha(oversized),before,after,roles),/sınır/u);
});

test("V7 compares explicit diamond identities rather than raw array order",async t=>{
  const {api,report,route,before,after,roles}=await fixture(t);
  const ownedRoom={id:"okuma",kind:"workshop"};
  for(const candidate of [before,after]) {
    candidate.locations.push(ownedRoom);
    candidate.characters.push({id:"rol-5",name:"Güneş",location:"okuma"});
  }
  report.onceki.karakter_sayisi=report.sonraki.karakter_sayisi=5;
  report.onceki.sahne_sayisi=report.sonraki.sahne_sayisi=4;
  route.surum=report.rota_surumu=7;
  const [first,second]=route.baglantilar;
  const [firstImpact,secondImpact]=report.gecitler;
  function change(point,extra){return {...point,...extra};}
  const splitB={kimlik:"diger-dal",cikis:change(first.cikis,{ad:"Batı çıkışı",x_cm:-165}),
    varis:change(second.varis,{paket:2,ad:"Batı arşivi varışı",x_cm:165})};
  const common=change(second.varis,{mekan:"okuma",ad:"Ortak okuma varışı"});
  const joinA={kimlik:"ilk-donus",cikis:second.cikis,varis:common};
  const joinB={kimlik:"diger-donus",cikis:change(splitB.varis,{ad:"Batı arşivi çıkışı",x_cm:-165}),
    varis:change(common,{ad:"Ortak okuma doğu varışı",x_cm:165})};
  route.yol={secimler:[first.kimlik,splitB.kimlik],donusler:[joinA.kimlik,joinB.kimlik]};
  route.baglantilar=[joinB,splitB,joinA,first];
  route.ipuclari.push({paket:3,mekan:"okuma",gozlemler:[{ad:"Ortak not",karakter:"rol-5"}],karar:{hatirla:null}});
  // The archive is the second branch, not the shared rejoin.
  route.ipuclari[2].paket=2;
  const archival=(point)=>change(secondImpact.varis,{...point,sahne:"p0002-arsiv",sonraki_ayni_mekan_dilimleri:["p0002-arsiv"]});
  const shared=(point)=>change(secondImpact.varis,{...point,sahne:"p0003-okuma",onceki_kadro:["rol-5"],
    sonraki_kadro:["rol-5"],sonraki_ayni_mekan_dilimleri:["p0003-okuma"]});
  report.gecitler=[firstImpact,
    {kimlik:splitB.kimlik,cikis:change(firstImpact.cikis,splitB.cikis),varis:archival(splitB.varis)},
    {kimlik:joinA.kimlik,cikis:secondImpact.cikis,varis:shared(joinA.varis)},
    {kimlik:joinB.kimlik,cikis:archival(joinB.cikis),varis:shared(joinB.varis)}];
  report.gozlem_kisileri.push({sahne:"p0003-okuma",ad:"Ortak not",karakter:"rol-5",sonraki_sahne:"p0003-okuma",yerinde:true});
  report.rota_sha256=sha(encode(route));
  const checked=await api.inspectRoleRouteAudit(encode(report),encode(route),sha(encode(report)),before,after,roles);
  assert.deepEqual(checked.edges.map(edge=>edge.id),["ilk","diger-dal","ilk-donus","diger-donus"]);
  assert.deepEqual(checked.edges.slice(-2).map(edge=>edge.arrival.x),[-165,165]);
  route.yol.donusler.reverse();
  report.rota_sha256=sha(encode(route));
  await assert.rejects(api.inspectRoleRouteAudit(encode(report),encode(route),sha(encode(report)),before,after,roles),/geçit sırası değişti/u);
});
