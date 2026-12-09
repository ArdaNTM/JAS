import {after,before,test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createServer} from "vite";

const encode=input=>Buffer.from(JSON.stringify(input)+"\n");
const sha=raw=>createHash("sha256").update(raw).digest("hex");
const pin=character=>character.repeat(64);
const file=(name,raw)=>new File([raw],name,{type:"application/json"});
const signal=()=>new AbortController().signal;
const manifest="aura-portre-isleri.json", story="oyku.json";
const sorted=(_,value)=>value&&typeof value==="object"&&!Array.isArray(value)?Object.fromEntries(
  Object.entries(value).sort(([a],[b])=>a<b?-1:b<a?1:0)):value;
const clone=structuredClone;
let vite, api, packets, project;

before(async()=>{
  vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  api=await vite.ssrLoadModule("/src/spatial/storyPortraitRosterProject.ts");
  const source=JSON.parse(await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url)));
  const styles=JSON.parse(await readFile(new URL("../../core/tests/fixtures/son-seferin-portreleri.json",import.meta.url))).portreler;
  packets=[["ilk-halka",25,0],["son-halka",5,25]].map(([name,n,start])=>{
    const cast=Array.from({length:n},(_,i)=>({...source.characters[i%source.characters.length],
      id:"rol-"+String(start+i+1).padStart(2,"0"),name:"Kurgu Karakteri "+String(start+i+1).padStart(2,"0"),
      location:source.locations[i%source.locations.length].id,goal:`Özgün öykü düğümü ${start+i+1} ile ilgili farklı hedef.`}));
    const full={...source,title:"İstasyon Öyküsü · "+name,characters:cast};
    const original=encode(full);
    const portraits=new Map();
    const rows=cast.map((actor,i)=>{
      const outfit=styles[i%styles.length],room=source.locations.find(place=>place.id===actor.location);
      const styled={...outfit,karakter:actor.id,sac_dokusu:"duz",sac_ayrimi:"orta",sac_hacmi:105};
      const raw=encode({surum:2,portreler:[styled]});
      portraits.set(actor.id,raw);
      return {karakter:actor.id,cikti_adi:actor.id+"-uretim",secenekler:i%2?["iris","kas"]:[],
        mekan:room.id,portre_dosyasi:`portre-${actor.id}.json`,portre_sha256:sha(raw),
        izdusus_sha256:sha(JSON.stringify({...full,characters:[actor],locations:[room]},sorted))};
    });
    const data={surum:1,profil:"yerel-portre-isleri-1",secim_sha256:pin("a"),oyku_sha256:sha(original),
      portreler_sha256:pin("b"),asama:"taslak",kaynak_taslak_sha256:null,teslim_secimi_sha256:null,isler:rows};
    return {name,data,original,portraits};
  });
  const sources=await Promise.all(packets.map(packet=>{
    const {book,pin,source}=files(packet);
    return api.stageProjectGroup(packet.name,book,pin,source,signal());
  }));
  project=await api.createProjectVolume(sources,signal());
});
after(async()=>vite?.close());

function files(packet,metadata=packet.data){
  const book=encode(metadata);
  return {book:file(manifest,book),pin:sha(book),source:file(story,packet.original)};
}
function reopen(replacement,options={}){
  const raw=options.bytes??encode(replacement);
  return api.inspectProjectVolume(options.file??file(api.PROJECT_FILE,raw),options.pin??sha(raw),options.signal??signal());
}
function launch(index,opts={}){
  const packet=packets[index],picked=files(packet);
  return api.openProjectGroup(opts.volume??project.volume,opts.group??packet.name,
    opts.manifest??picked.book,opts.story??picked.source,opts.remaining??null,opts.signal??signal());
}
function remainder(index,which=[0],change){
  const packet=packets[index],chosen=files(packet);
  const object={...clone(packet.data),asama:"kalan",kaynak_taslak_sha256:chosen.pin,teslim_secimi_sha256:pin("c"),
    isler:which.map(i=>clone(packet.data.isler.at(i)))};
  change?.(object);
  const child=files(packet,object);
  return {manifest:child.book,digest:child.pin};
}

test("25 + 5 indexed roles stay ordered and exact without any transport or role data outside the manually opened package",async t=>{
  const transport=t.mock.method(globalThis,"fetch",()=>assert.fail("local project shouldn't send anything"));
  const bytes=Buffer.from(await project.download().arrayBuffer());
  const volume=await reopen(project.volume.document,{bytes});
  assert.equal(volume.roleCount,30);
  assert.equal(volume.digest,sha(bytes));
  assert.deepEqual(volume,project.volume);
  assert.ok(Object.isFrozen(volume.document.paketler));
  assert.ok(Object.isFrozen(volume.document.paketler[0].roller));
  const order=volume.document.paketler.flatMap(item=>item.roller.map(role=>role.karakter));
  assert.deepEqual(order,Array.from({length:30},(_,i)=>"rol-"+String(i+1).padStart(2,"0")));
  assert.ok(!bytes.includes("onay"));
  assert.ok(!bytes.includes("oyku_base64"));
  assert.ok(!bytes.includes("https://"));
  assert.ok(!bytes.includes("portre_dosyasi"));
  assert.ok(!bytes.includes("İstasyon Öyküsü"));
  for(const [i,index] of [0,1].entries()){
    const pack=packets[index],wanted=pack.data.isler.at(i===0?0:-1);
    const current=await launch(index,{volume});
    assert.equal(current.originalCount,pack.data.isler.length);
    assert.equal(current.openedCount,pack.data.isler.length);
    assert.equal(current.origin,"ilk");
    const single=await current.verified.prepare(wanted.karakter,file(wanted.portre_dosyasi,pack.portraits.get(wanted.karakter)),signal());
    const body=single.body;
    assert.equal(single.expectedPreview,wanted.izdusus_sha256);
    assert.equal(body.oyku,pack.original.toString("base64"));
    assert.deepEqual(JSON.parse(Buffer.from(body.portre,"base64")).portreler.map(role=>role.karakter),[wanted.karakter]);
    assert.deepEqual(body.secenekler,wanted.secenekler);
    assert.equal(body.cikti_adi,wanted.cikti_adi);
    assert.deepEqual(Object.keys(body),["oyku","oyku_izi","portre","portre_izi","karakter","cikti_adi","secenekler"]);
    assert.equal(current.verified.roster.roles.some(row=>row.actor===packets[1-index].data.isler[0].karakter),false);
  }
  assert.equal(transport.mock.callCount(),0);
});

test("reopening an exact remainder keeps role IDs/output/options and discards no other packages' plans or grants",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("remaining roster shouldn't trigger transport"));
  const a=await launch(0,{remaining:remainder(0,[9,15,24])});
  assert.equal(a.origin,"kalan");
  assert.equal(a.originalCount,25);
  assert.equal(a.openedCount,3);
  assert.deepEqual(a.verified.roster.roles.map(x=>x.actor),["rol-10","rol-16","rol-25"]);
  assert.deepEqual((await launch(1)).verified.roster.roles.map(x=>x.actor),["rol-26","rol-27","rol-28","rol-29","rol-30"]);
  await assert.rejects(a.verified.prepare("rol-01",file("portre-rol-01.json",packets[0].portraits.get("rol-01")),signal()),/bu iş sırasında/u);
  const b=await a.verified.prepare("rol-25",file("portre-rol-25.json",packets[0].portraits.get("rol-25")),signal());
  assert.equal(b.body.oyku_izi,project.volume.document.paketler[0].oyku_sha256);
  assert.ok(!JSON.stringify(b).includes("onay_kimligi"));
  assert.equal(fetch.mock.callCount(),0);
});

const invalidVolume=[
  ["unknown root field",x=>x.root="C:/work",/tanınmayan alan/u],
  ["format profile change",x=>x.profil="başka-bir-format",/desteklenmiyor/u],
  ["version upgrade claim",x=>x.surum=2,/desteklenmiyor/u],
  ["empty groups",x=>x.paketler=[],/1–16/u],
  ["group count beyond budget",x=>x.paketler=Array(17).fill(x.paketler[0]),/1–16/u],
  ["extra path to import",x=>x.paketler[0].dizin="../other",/tanınmayan alan/u],
  ["not a normalized portable name",x=>x.paketler[0].paket="unexpected\n",/kısa adı geçersiz/u],
  ["not a portable DOS name",x=>x.paketler[0].paket="con",/kısa adı geçersiz/u],
  ["reused package name",x=>x.paketler[1].paket=x.paketler[0].paket,/izi yinelenemez/u],
  ["reused manifest stamp",x=>x.paketler[1].is_sirasi_sha256=x.paketler[0].is_sirasi_sha256,/izi yinelenemez/u],
  ["not a checksum",x=>x.paketler[1].is_sirasi_sha256="ABC",/onaltılık/u],
  ["no roles",x=>x.paketler[1].roller=[],/1–25/u],
  ["oversized role list",x=>x.paketler[1].roller=Array(26).fill(x.paketler[1].roller[0]),/1–25/u],
  ["same actor ID across groups",x=>x.paketler[1].roller[0].karakter=x.paketler[0].roller[1].karakter,/kalıcı rol kimliği/u],
  ["same output destination across groups",x=>x.paketler[1].roller[0].cikti_adi=x.paketler[0].roller[1].cikti_adi,/aynı çıktı adını/u],
  ["opaque launch flag",x=>x.paketler[1].roller[0].auto=true,/tanınmayan alan/u],
  ["opaque approval ID",x=>x.paketler[1].roller[0].onay="redacted",/tanınmayan alan/u],
  ["opaque body content",x=>x.paketler[1].roller[0].portre="dGVzdA==",/tanınmayan alan/u],
  ["remote location",x=>x.paketler[1].roller[0].mekan="https://invalid.invalid",/kısa adı geçersiz/u],
  ["edge whitespace options",x=>x.paketler[1].roller[0].secenekler=["iris "],/tanınmıyor/u],
  ["duplicate options",x=>x.paketler[1].roller[0].secenekler=["iris","iris"],/yinelenmiş/u],
  ["legacy null options",x=>x.paketler[1].roller[0].secenekler=null,/ayrıntıları geçersiz/u],
  ["mismatched type",x=>x.paketler[0].roller[0].izdusus_sha256=123,/onaltılık/u],
];
for(const [what,edit,error] of invalidVolume)test("volume rejects "+what,async()=>{
  const edited=clone(project.volume.document);
  edit(edited);
  await assert.rejects(reopen(edited),error);
});

test("index exact pin, canonical bytes and file budget fail closed, including transformed duplicate JSON keys",async()=>{
  const document=project.volume.document, raw=encode(document);
  const bogus=Buffer.from('{"surum":1,'+raw.toString().slice(1));
  const escaped=Buffer.from('{"s\\u0075rum":1,'+raw.toString().slice(1));
  await assert.rejects(reopen(document,{pin:pin("0")}),/beklenen SHA-256/u);
  await assert.rejects(reopen(document,{bytes:Buffer.from(JSON.stringify(document,null,2))}),/özgün dosya biçiminde değil/u);
  await assert.rejects(reopen(document,{bytes:escaped}),/yinelenen/u);
  await assert.rejects(reopen(document,{bytes:bogus}),/yinelenen/u);
  await assert.rejects(reopen(document,{bytes:Buffer.from([255])}),/UTF-8/u);
  const wrongName={name:"evil-index.html",size:5,arrayBuffer:()=>assert.fail("unexpected file read")};
  await assert.rejects(reopen(document,{file:wrongName}),/yerel bir JSON/u);
  const alias=await reopen(document,{file:file("istasyon-cildi-ikinci (1).json",raw)});
  assert.equal(alias.digest,project.volume.digest);
  const huge={name:api.PROJECT_FILE,size:184_001,arrayBuffer:()=>assert.fail("oversized file read")};
  await assert.rejects(reopen(document,{file:huge}),/boyut sınırını/u);
});

test("repinning altered index choices, actor projection or source does not open a different original package",async()=>{
  for(const edit of [
    x=>x.paketler[0].roller[0].secenekler=["kas"],
    x=>x.paketler[0].roller[0].izdusus_sha256=pin("c"),
    x=>x.paketler[0].roller[0].portre_sha256=pin("d"),
    x=>x.paketler[0].roller[0].cikti_adi="başka".replace("ş","s"),
    x=>x.paketler[0].roller=[...x.paketler[0].roller].reverse(),
    x=>x.paketler[0].oyku_sha256=pin("e"),
  ]){
    const changed=clone(project.volume.document);
    edit(changed);
    const attested=await reopen(changed);
    await assert.rejects(launch(0,{volume:attested}),/rollerle birebir eşleşmiyor/u);
  }
  const both=files(packets[1]);
  await assert.rejects(launch(0,{manifest:both.book,story:both.source}),/beklenen izle/u);
  await assert.rejects(launch(0,{story:both.source}),/öykü dosyası .* eşleşmedi/iu);
  const never={name:manifest,size:2,arrayBuffer:()=>assert.fail("unknown package should not be read")};
  await assert.rejects(launch(0,{group:"olmayan-grup",manifest:never}),/açık proje cildindeki/u);
});

const invalidRemainder=[
  ["wrong original parent",d=>d.kaynak_taslak_sha256=pin("f"),/ilk iş sırasından gelmiyor/u],
  ["sibling project bypass",d=>{d.kaynak_taslak_sha256=files(packets[1]).pin;},/ilk iş sırasından gelmiyor/u],
  ["changed options",d=>d.isler[0].secenekler=["yuz"],/aynı rolleri/u],
  ["changed output",d=>d.isler[0].cikti_adi="yeni-cikti",/aynı rolleri/u],
  ["changed portrait bytes",d=>d.isler[0].portre_sha256=pin("f"),/aynı rolleri/u],
  ["allegedly completed",d=>d.tamamlandi=true,/tanınmayan alan/u],
  ["approval ID",d=>d.isler[0].onay_kimligi="yetki",/tanınmayan alan/u],
  ["changed ordering",d=>d.isler.reverse(),/aynı rolleri/u],
  ["missing selection digest",d=>d.teslim_secimi_sha256=null,/onaltılık/u],
];
for(const [what,edit,error] of invalidRemainder)test("resume refuses "+what,async()=>{
  await assert.rejects(launch(0,{remaining:remainder(0,[1,24],edit)}),error);
});

test("one package cannot present another package’s valid exact remainder; draft creation refuses a remainder as origin",async()=>{
  await assert.rejects(launch(0,{remaining:remainder(1,[0,4])}),/Öykü dosyası .* eşleşmedi/u);
  const patch=remainder(0,[1]);
  const {source}=files(packets[0]);
  await assert.rejects(api.stageProjectGroup("plan",patch.manifest,patch.digest,source,signal()),/Yeni cilt için ilk iş sırasını/u);
});

test("a new volume can be built beyond the first; package bounds do not alter any stored role order",async()=>{
  const input=[];
  for(let i=1;i<=16;i++){
    const roles=packets[0].data.isler.map((role,n)=>({
      actor:`p${i}-r${n}`,name:"Doe "+n,room:role.mekan,job:`p${i}-r${n}-output`,
      portrait:role.portre_sha256,projection:role.izdusus_sha256,options:role.secenekler,filename:"not-stored.json",
    }));
    input.push({id:`paket-${i}`,roster:{kind:"taslak",digest:sha("manifest-"+i),storyDigest:sha("story-"+i),roles}});
  }
  const book=await api.createProjectVolume(input,signal());
  assert.equal(book.volume.roleCount,400);
  const verified=await reopen(book.volume.document);
  assert.equal(verified.roleCount,400);
  const next=await api.createProjectVolume([{...input[0],id:"sonraki-paket"}],signal());
  assert.equal(next.volume.roleCount,25);
  assert.notEqual(next.volume.digest,book.volume.digest);
  await assert.rejects(api.createProjectVolume([...input,input[0]],signal()),/1–16/u);
});

test("closing before verification completes prevents opening/staging arbitrary sibling files",async()=>{
  const controller=new AbortController();
  const data=encode(project.volume.document);
  const local={
    name:api.PROJECT_FILE,size:data.length,arrayBuffer:async()=>{
      controller.abort();
      return Uint8Array.from(data).buffer;
    },
  };
  await assert.rejects(reopen(project.volume.document,{file:local,signal:controller.signal}),/bırakıldı/u);
  const cancelPackage=new AbortController(), pending=launch(0,{signal:cancelPackage.signal});
  cancelPackage.abort();
  await assert.rejects(pending,/bırakıldı/u);
  const pick=files(packets[0]);
  const stage=api.stageProjectGroup("kitap",pick.book,pick.pin,pick.source,signal());
  const owner=new AbortController();
  const out=await api.createProjectVolume([await stage],owner.signal);
  owner.abort();
  assert.throws(()=>out.download(),/bırakıldı/u);
});

test("cross-package role lookup retains exact IDs, filters from the local index and never moves or opens roles",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("search must stay local"));
  const v=project.volume;
  const found=api.findProjectRoles(v,"  ＲＯＬ-３０  ");
  assert.equal(found.length,1);
  assert.equal(found[0].packageId,"son-halka");
  assert.equal(found[0].role.karakter,"rol-30");
  assert.equal(found[0].order,5);
  assert.deepEqual(api.findProjectRoles(v,"ilk-halka kas").map(hit=>hit.role.karakter),
    Array.from({length:12},(_,i)=>"rol-"+String(2*(i+1)).padStart(2,"0")));
  assert.deepEqual(api.findProjectRoles(v,"son-halka rol-01"),[]);
  assert.deepEqual(api.findProjectRoles(v,"son-halka ayrıntılı İRİS").map(hit=>hit.role.karakter),["rol-27","rol-29"]);
  assert.deepEqual(api.findProjectRoles(v,"["),[]);
  assert.deepEqual(api.findProjectRoles(v,"a".repeat(65)),[]);
  assert.deepEqual(api.findProjectRoles(v,"a b c d e f g"),[]);
  assert.ok(Object.isFrozen(found));
  assert.equal(v.document.paketler[1].roller[0].karakter,"rol-26");
  assert.equal(fetch.mock.callCount(),0);
});
