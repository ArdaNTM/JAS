import {after,before,test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createServer} from "vite";

const encode=value=>Buffer.from(JSON.stringify(value)+"\n");
const sha=raw=>createHash("sha256").update(raw).digest("hex");
const pin=character=>character.repeat(64);
const file=(name,raw)=>new File([raw],name,{type:"application/json"});
const signal=()=>new AbortController().signal;
const sourceName="oyku.json", rosterName="aura-portre-isleri.json";
const sorted=(_,value)=>value&&typeof value==="object"&&!Array.isArray(value)?Object.fromEntries(
  Object.entries(value).sort(([a],[b])=>a<b?-1:b<a?1:0)):value;
const clone=structuredClone;
let vite, api, producer, rawStory, portraitByName, manifest;

before(async()=>{
  vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  [api,producer]=await Promise.all([
    vite.ssrLoadModule("/src/spatial/storyPortraitRoster.ts"),
    vite.ssrLoadModule("/src/spatial/storyPortraitProduction.ts"),
  ]);
  rawStory=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
  const portraits=JSON.parse(await readFile(new URL("../../core/tests/fixtures/son-seferin-portreleri.json",import.meta.url)));
  const story=JSON.parse(rawStory);
  portraitByName=new Map(portraits.portreler.map(row=>[row.karakter,encode({
    surum:2,portreler:[{...row,sac_dokusu:"duz",sac_ayrimi:"orta",sac_hacmi:105}],
  })]));
  const jobs=[["jale","kontrol-jale",["iris","kas"]],["ipek","kontrol-ipek",[]]];
  manifest={surum:1,profil:"yerel-portre-isleri-1",secim_sha256:pin("a"),oyku_sha256:sha(rawStory),
    portreler_sha256:pin("b"),asama:"taslak",kaynak_taslak_sha256:null,teslim_secimi_sha256:null,
    isler:jobs.map(([id,job,options])=>{
      const actor=story.characters.find(row=>row.id===id);
      const room=story.locations.find(row=>row.id===actor.location);
      return {karakter:id,cikti_adi:job,secenekler:options,mekan:room.id,portre_dosyasi:`portre-${id}.json`,
        portre_sha256:sha(portraitByName.get(id)),
        izdusus_sha256:sha(JSON.stringify({...story,characters:[actor],locations:[room]},sorted))};
    })};
});
after(async()=>vite?.close());

function load(row=manifest,args={}){
  const raw=args.bytes??encode(row);
  return api.inspectRoster(args.document??file(rosterName,raw),args.pin??sha(raw),
    args.story??file(sourceName,rawStory),args.signal??signal());
}
const chosen=(actor="jale",raw=portraitByName.get(actor),name=`portre-${actor}.json`)=>file(name,raw);
function syntheticReport(roster,patch={}){
  return {surum:1,profil:"yerel-portre-isleri-durum-1",taslak_sha256:roster.digest,teslim_secimi_sha256:pin("f"),
    kapsam:"yerel_makbuz_ve_dosyalar_onay_durumu_degildir",isler:roster.roles.map(({actor,job,options},i)=>({
      karakter:actor,cikti_adi:job,secenekler:options,durum:i===0?"dosyalar_eslesti":"teslim_secilmedi",
      ...(i===0?{makbuz_sha256:pin("c"),bildirim_sha256:pin("d"),dosya_adedi:5}:{}),
    })),...patch};
}
const loadReport=(value,roster,args={})=>{
  const raw=args.bytes??encode(value);
  return api.inspectRosterReport(args.file??file("teslim.json",raw),args.pin??sha(raw),roster,args.signal??signal());
};

test("opening and staging review packets is entirely file-local; only one exact role enters the old Gateway contract",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("preparation cannot fetch"));
  const verified=await load();
  const {roster}=verified;
  assert.equal(roster.storyDigest,sha(rawStory));
  assert.equal(roster.digest,sha(encode(manifest)));
  assert.equal(roster.kind,"taslak");
  assert.deepEqual(roster.roles.map(x=>x.actor),["jale","ipek"]);
  assert.deepEqual(roster.roles.map(x=>x.options),[["iris","kas"],[]],"basic must not fall through to legacy full");
  for(const [index,role] of roster.roles.entries()){
    const output=await verified.prepare(role.actor,chosen(role.actor),signal());
    const row=manifest.isler[index];
    assert.deepEqual(Object.keys(output.body).sort(),[
      "cikti_adi","karakter","oyku","oyku_izi","portre","portre_izi","secenekler",
    ]);
    assert.equal(output.body.karakter,row.karakter);
    assert.equal(output.body.cikti_adi,row.cikti_adi);
    assert.equal(output.room,row.mekan);
    assert.equal(output.expectedPreview,row.izdusus_sha256);
    assert.equal(output.portraitSha,row.portre_sha256);
    assert.deepEqual(output.body.secenekler,row.secenekler);
    assert.deepEqual(Buffer.from(output.body.oyku,"base64"),rawStory);
    assert.deepEqual(Buffer.from(output.body.portre,"base64"),portraitByName.get(role.actor));
    assert.deepEqual(JSON.parse(Buffer.from(output.body.portre,"base64")).portreler.map(x=>x.karakter),[role.actor]);
    assert.ok(Object.isFrozen(output));
    assert.ok(Object.isFrozen(output.body));
    assert.ok(Object.isFrozen(output.options));
    assert.ok(Object.isFrozen(role.options));
    assert.throws(()=>role.options.push("yuz"),TypeError);
  }
  assert.ok(Object.isFrozen(roster.roles));
  assert.equal(fetch.mock.callCount(),0);
});

test("supports a portable remaining subset without inventing delivered/approved roles",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("remaining draft cannot fetch"));
  const raw=clone(manifest);
  raw.asama="kalan";
  raw.kaynak_taslak_sha256=sha(encode(manifest));
  raw.teslim_secimi_sha256=pin("c");
  raw.isler=raw.isler.slice(1);
  const resumed=await load(raw);
  assert.equal(resumed.roster.kind,"kalan");
  assert.equal(resumed.roster.original,sha(encode(manifest)));
  assert.deepEqual(resumed.roster.roles.map(x=>x.actor),["ipek"]);
  await assert.rejects(resumed.prepare("jale",chosen(),signal()),/Yalnız bu iş/u);
  const a=await resumed.prepare("ipek",chosen("ipek"),signal());
  const b=await (await load()).prepare("ipek",chosen("ipek"),signal());
  assert.deepEqual(a.body,b.body);
  assert.ok(!JSON.stringify(resumed.roster).includes(manifest.isler[0].portre_sha256));
  assert.equal(fetch.mock.callCount(),0);
});

const malformedCases=[
  ["not a roster version",r=>r.surum="1",/sürümü/u],
  ["unknown profile",r=>r.profil="başka",/sürümü/u],
  ["imported decision state",r=>r.asama="onayli",/sürümü/u],
  ["attached grant at root",r=>r.onay_kimligi="a-valid-looking-grant",/tanınmayan alan/u],
  ["attached grant at role",r=>r.isler[0].onay="a-valid-looking-grant",/tanınmayan alan/u],
  ["unknown source field",r=>delete r.portreler_sha256,/tanınmayan alan/u],
  ["bad source digest format",r=>r.secim_sha256="A".repeat(64),/onaltılık/u],
  ["initial carrying a claimed original",r=>r.kaynak_taslak_sha256=pin("e"),/birbirine karışmış/u],
  ["remaining missing policy pin",r=>{r.asama="kalan";r.kaynak_taslak_sha256=pin("e");},/onaltılık/u],
  ["empty list",r=>r.isler=[],/1–25/u],
  ["no way to cut pasted list silently",r=>r.isler=Array(26).fill(r.isler[0]),/1–25/u],
  ["duplicate actors",r=>r.isler[1]={...r.isler[0],cikti_adi:"other"},/yinelenemez/u],
  ["duplicate output",r=>r.isler[1].cikti_adi=r.isler[0].cikti_adi,/yinelenemez/u],
  ["Windows reserved output",r=>r.isler[0].cikti_adi="com1",/kısa adı geçersiz/u],
  ["path output",r=>r.isler[0].cikti_adi="../ev",/kısa adı geçersiz/u],
  ["device-style output",r=>r.isler[0].cikti_adi="C:ev",/kısa adı geçersiz/u],
  ["trailing newline output",r=>r.isler[0].cikti_adi="leaf\n",/kısa adı geçersiz/u],
  ["unknown role",r=>r.isler[0].karakter="kayip",/tam öyküyle eşleşmedi/u],
  ["wrong room",r=>r.isler[0].mekan="farkli",/tam öyküyle eşleşmedi/u],
  ["refer to sibling actor file",r=>r.isler[0].portre_dosyasi=r.isler[1].portre_dosyasi,/özgün portre dosyasını/u],
  ["refer to remote source",r=>r.isler[0].portre_dosyasi="https://example.test/portre-jale.json",/özgün portre dosyasını/u],
  ["refer to external path",r=>r.isler[0].portre_dosyasi="../portre-jale.json",/özgün portre dosyasını/u],
  ["duplicate option",r=>r.isler[0].secenekler=["iris","iris"],/yinelenmiş/u],
  ["noncanonical order",r=>r.isler[0].secenekler=["kas","iris"],/sırasız/u],
  ["legacy missing explicit selection",r=>r.isler[0].secenekler=null,/ayrıntıları geçersiz/u],
  ["unreviewed authority-like option",r=>r.isler[0].secenekler=["uret"],/tanınmıyor/u],
  ["wrong actor projection",r=>r.isler[0].izdusus_sha256=r.isler[1].izdusus_sha256,/öykü görünümü .* eşleşmedi/u],
];
for(const [title,mutate,error] of malformedCases)test("roster refuses "+title,async()=>{
  const edited=clone(manifest);
  mutate(edited);
  await assert.rejects(load(edited),error);
});

test("matches the Python projection of whole-height decimal versus integer without misreading escaped story strings",async()=>{
  for(const number of ["2.0","2","2e0","2.00000"]){
    const row=clone(manifest);
    const story=JSON.parse(rawStory);
    const actor=story.characters.find(part=>part.id==="jale"), place=story.locations.find(x=>x.id===actor.location);
    actor.height=2;
    story.premise='O bir "height":2.5 metni görüyor; kapı açılmıyor.';
    const nativeKind=number==="2"?"2":"2.0";
    row.isler=row.isler.slice(0,1);
    row.isler[0].izdusus_sha256=sha(JSON.stringify({...story,characters:[actor],locations:[place]},sorted)
      .replace('"height":2,','"height":'+nativeKind+','));
    const bytes=Buffer.from(JSON.stringify(story).replace('"height":2,','"\\u0068eight":'+number+','));
    row.oyku_sha256=sha(bytes);
    assert.equal((await load(row,{story:file(sourceName,bytes)})).roster.roles[0].projection,row.isler[0].izdusus_sha256);
  }
});

test("digest mismatches stop before reading story, report or another portrait",async()=>{
  const never={name:sourceName,size:9,arrayBuffer:()=>assert.fail("story should not be read")};
  await assert.rejects(load(manifest,{pin:pin("0"),story:never}),/İş sırası dosyası beklenen izle/u);
  await assert.rejects(load(manifest,{pin:"  "+sha(encode(manifest)),story:never}),/onaltılık/u);
  await assert.rejects(load(manifest,{document:file("portre-isleri.html",encode(manifest)),story:never}),/özgün adıyla/u);
  await assert.rejects(load(manifest,{story:file(sourceName,Buffer.concat([rawStory,Buffer.from(" ")]))}),/tam iziyle/u);
  await assert.rejects(load(manifest,{story:file("web-oyku.json",rawStory)}),/özgün adıyla/u);
  const {prepare}=await load();
  const wrongName={name:"portre-ipek.json",size:9,arrayBuffer:()=>assert.fail("other role should not be read")};
  await assert.rejects(prepare("jale",wrongName,signal()),/özgün adıyla/u);
  await assert.rejects(prepare("jale",chosen("ipek",portraitByName.get("ipek"),"portre-jale.json"),signal()),
    /incelenmiş kaynak değişti|seçili portre üretilebilir/u);
  await assert.rejects(prepare("jale",chosen("jale",Buffer.alloc(16_385)),signal()),/boyut sınırını/u);
});

test("manifest accepts exact bounded UTF-8 only; verifies duplicate keys even if their hash matches",async()=>{
  const raw=encode(manifest);
  const bad=[
    [Buffer.alloc(0),/boyut/u],
    [Buffer.alloc(70_001),/boyut/u],
    [Buffer.from([255]),/UTF-8/u],
    [Buffer.from('{"surum":1,'+raw.toString().slice(1)),/yinelenen bir alan/u],
    [Buffer.from('{"s\\u0075rum":1,'+raw.toString().slice(1)),/yinelenen bir alan/u],
    [Buffer.from(raw.toString().replace('"secenekler":["iris","kas"]','"secenekler":["iris","kas"],"secenekler":[]')),/yinelenen bir alan/u],
  ];
  for(const [bytes,reason] of bad)await assert.rejects(load(manifest,{bytes}),reason);
  for(const size of [NaN,Infinity,-1,1.5,70_001]){
    const document={name:rosterName,size,arrayBuffer:()=>assert.fail("oversized manifest opened")};
    await assert.rejects(load(manifest,{document}),/boyut/u);
  }
});

test("the selected portrait must be byte-for-byte its canonical single projection, not merely an independently pinned larger file",async()=>{
  const copied=clone(manifest);
  const a=JSON.parse(portraitByName.get("jale")), b=JSON.parse(portraitByName.get("ipek"));
  const combined=encode({surum:2,portreler:[...a.portreler,...b.portreler]});
  copied.isler[0].portre_sha256=sha(combined);
  const {prepare}=await load(copied);
  await assert.rejects(prepare("jale",chosen("jale",combined),signal()),/tek karakter portresi değil/u);
  const styled=Buffer.from(JSON.stringify(a,null,2));
  copied.isler[0].portre_sha256=sha(styled);
  await assert.rejects((await load(copied)).prepare("jale",chosen("jale",styled),signal()),/tek karakter portresi değil/u);
});

test("local cancellation wins after deferred file read and when a verified roster is displaced",async()=>{
  const raw=encode(manifest), approval=sha(raw);
  const controller=new AbortController();
  const canceled={name:rosterName,size:raw.length,arrayBuffer:async()=>{
    controller.abort();
    return Uint8Array.from(raw).buffer;
  }};
  await assert.rejects(load(manifest,{document:canceled,pin:approval,signal:controller.signal}),/bırakıldı/u);
  const active=new AbortController(), verified=await load(manifest,{signal:active.signal});
  active.abort();
  const never={name:"portre-jale.json",size:9,arrayBuffer:()=>assert.fail("closed roster persisted access")};
  await assert.rejects(verified.prepare("jale",never,signal()),/bırakıldı/u);
  const picked=new AbortController();
  picked.abort();
  await assert.rejects((await load()).prepare("jale",never,picked.signal),/bırakıldı/u);
});

test("exact native report shows independently chosen receipts but neither a live status nor an authorization",async t=>{
  const called=t.mock.method(globalThis,"fetch",()=>assert.fail("report would request live authority"));
  const {roster}=await load();
  const data=syntheticReport(roster);
  const report=await loadReport(data,roster);
  assert.equal(report.digest,sha(encode(data)));
  assert.equal(report.receiptSelection,pin("f"));
  assert.deepEqual(report.roles,[{
    actor:"jale",state:"dosyalar_eslesti",receipt:pin("c"),manifest:pin("d"),files:5,
  },{actor:"ipek",state:"teslim_secilmedi"}]);
  assert.ok(Object.isFrozen(report.roles));
  assert.equal(called.mock.callCount(),0);
  const raw=Buffer.from(JSON.stringify(data));
  await assert.rejects(loadReport(data,roster,{bytes:raw,pin:sha(encode(data))}),/beklenen izle/u);
});

const reportCases=[
  ["wrong roster pin",(r)=>r.taslak_sha256=pin("e"),/açık iş sırasına/u],
  ["added source",(r)=>r.external_url="https://example.invalid",/tanınmayan alan/u],
  ["missing role",(r)=>r.isler.pop(),/açık iş sırasına/u],
  ["role swapped",(r)=>r.isler.reverse(),/farklı karakter/u],
  ["claimed approval",(r)=>r.isler[1].durum="onayli",/dosya sayısı veya durumu/u],
  ["hidden token",(r)=>r.isler[0].token="valid-looking",/tanınmayan alan/u],
  ["missing proof file",(r)=>r.isler[0].dosya_adedi=4,/dosya sayısı/u],
  ["strings masquerading file count",(r)=>r.isler[0].dosya_adedi="5",/dosya sayısı/u],
  ["altered options",(r)=>r.isler[0].secenekler=["iris"],/farklı karakter/u],
  ["altered output",(r)=>r.isler[0].cikti_adi="alternatif",/farklı karakter/u],
  ["wrong receipt digest",(r)=>r.isler[0].makbuz_sha256="F".repeat(64),/onaltılık/u],
  ["missing manifest checksum",(r)=>delete r.isler[0].bildirim_sha256,/tanınmayan alan/u],
  ["receipt on unselected role",(r)=>r.isler[1].makbuz_sha256=pin("e"),/tanınmayan alan/u],
];
for(const [title,mutate,error] of reportCases)test("receipt report refuses "+title,async()=>{
  const {roster}=await load();
  const data=syntheticReport(roster);
  mutate(data);
  await assert.rejects(loadReport(data,roster),error);
});

test("both Gateway generation and recovery reject a different projection on a persisted roster choice",async t=>{
  const verified=await load();
  const exact=await verified.prepare("jale",chosen(),signal());
  const review=producer.attachPortraitReview(exact,"fixture-id");
  const names=[`karakter-${exact.actor}.blend`,`karakter-${exact.actor}.glb`];
  const proof={actor:exact.actor,job:exact.job,recipe:"portre-atolyesi-ten-mimik-v2",destination:pin("a"),
    story_sha256:exact.storySha,portrait_sha256:exact.portraitSha,options:exact.options,preview_sha256:pin("f"),
    manifest_sha256:pin("c"),portrait_files:names,files:Object.fromEntries([
      ...names,`mekan-${exact.room}.blend`,`mekan-${exact.room}.glb`,"manifest.json",
    ].map(key=>[key,pin("c")]))};
  const trace=[];
  t.mock.method(globalThis,"fetch",async(path,options)=>{
    trace.push(path);
    assert.deepEqual(JSON.parse(options.body),{...exact.body,onay_kimligi:"fixture-id"});
    return new Response(JSON.stringify({durum:"hazir",mesaj:"",makbuz:proof}),{
      status:200,headers:{"Content-Type":"application/json"},
    });
  });
  const actions=[producer.runApprovedPortraitProduction,producer.readCompletedPortraitProduction];
  for(const action of actions)await assert.rejects(action(review,signal()),/eşleşmiyor/u);
  proof.preview_sha256=exact.expectedPreview;
  for(const action of actions)assert.equal((await action(review,signal())).preview,exact.expectedPreview);
  assert.deepEqual(trace.map(path=>path.split("/").at(-1)),["uret","makbuz","uret","makbuz"]);
});

test("twenty-five original roles all reopen in order, and the last exact authored role can stage independently",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("25 draft roles cannot trigger transport"));
  const story=JSON.parse(rawStory);
  const template=story.characters[0], portrait=JSON.parse(portraitByName.get("jale")).portreler[0];
  const base=clone(manifest);
  const selected=new Map();
  story.characters=Array.from({length:25},(_,i)=>({...template,id:`oyuncu-${i+1}`,name:`Özgün Oyuncu ${i+1}`,goal:`${i+1}. bağımsız öykü düğümünü çöz.`,location:story.locations[i%story.locations.length].id}));
  const entire=encode(story);
  base.oyku_sha256=sha(entire);
  base.isler=story.characters.map((actor,i)=>{
    const part=encode({surum:2,portreler:[{...portrait,karakter:actor.id}]});
    selected.set(actor.id,part);
    return {karakter:actor.id,cikti_adi:`output-${i+1}`,secenekler:i%2?["yuz"]:[],
      mekan:actor.location,portre_dosyasi:`portre-${actor.id}.json`,portre_sha256:sha(part),
      izdusus_sha256:sha(JSON.stringify({...story,characters:[actor],locations:story.locations.filter(x=>x.id===actor.location)},sorted))};
  });
  const result=await load(base,{story:file(sourceName,entire)});
  assert.deepEqual(result.roster.roles.map(x=>x.actor),story.characters.map(x=>x.id));
  const tail=base.isler.at(-1), actor=tail.karakter;
  const output=await result.prepare(actor,file(tail.portre_dosyasi,selected.get(actor)),signal());
  assert.equal(output.actor,actor);
  assert.deepEqual(output.options,[]);
  assert.equal(fetch.mock.callCount(),0);
});

function nativeWire(selection){
  const who=`karakter-${selection.actor}`, where=`mekan-${selection.room}`;
  return {actor:selection.actor,job:selection.job,recipe:"portre-atolyesi-ten-mimik-v2",
    destination:pin("a"),story_sha256:selection.storySha,portrait_sha256:selection.portraitSha,
    options:selection.options,preview_sha256:selection.expectedPreview,manifest_sha256:pin("b"),
    portrait_files:[who+".blend",who+".glb"],files:Object.fromEntries([
      who+".blend",who+".glb",where+".blend",where+".glb","manifest.json",
    ].map((key,i)=>[key,pin(String(i===4?"b":i))]))};
}

test("receipt digest export binds actual canonical native bytes and explicitly selected roles in roster order",async t=>{
  let served;
  const transport=t.mock.method(globalThis,"fetch",async()=>new Response(JSON.stringify({
    durum:"hazir",mesaj:"",makbuz:served,
  }),{headers:{"Content-Type":"application/json"}}));
  const verified=await load();
  const pins=[];
  for(const actor of ["ipek","jale"]){
    const option=await verified.prepare(actor,chosen(actor),signal());
    const remote=producer.attachPortraitReview(option,"not-a-portable-key");
    served=nativeWire(option);
    const proof=await producer.readCompletedPortraitProduction(remote,signal());
    const native=JSON.stringify(served,sorted);
    assert.equal(proof.receiptDigest,sha(native));
    assert.notEqual(proof.receiptDigest,sha(native+"\n"));
    const stamp=api.pinRosterDelivery(verified.roster,option,proof);
    assert.equal(stamp.receipt,sha(native));
    assert.equal(stamp.manifest,served.manifest_sha256);
    for(const bad of [
      {...option,storySha:pin("e")},
      {...option,job:"alternate"},
      {...option,expectedPreview:pin("0")},
      {...option,room:"other-place"},
      {...option,portraitSha:pin("f")},
    ])assert.throws(()=>api.pinRosterDelivery(verified.roster,bad,proof),/eşleşmiyor/u);
    assert.throws(()=>api.pinRosterDelivery(verified.roster,option,{...proof,receiptDigest:undefined}),/onaltılık/u);
    assert.throws(()=>api.pinRosterDelivery(verified.roster,option,{...proof,options:["yuz"]}),/eşleşmiyor/u);
    pins.push(stamp);
  }
  const both=await api.makeRosterDeliveryLedger(verified.roster,pins,new Set(["ipek","jale"]),signal());
  const one=await api.makeRosterDeliveryLedger(verified.roster,pins,new Set(["ipek"]),signal());
  const decode=out=>JSON.parse(Buffer.from(out.bytes));
  assert.deepEqual(decode(both),{surum:1,taslak_sha256:verified.roster.digest,
    teslimler:[{karakter:"jale",makbuz_sha256:pins[1].receipt},{karakter:"ipek",makbuz_sha256:pins[0].receipt}]});
  assert.deepEqual(decode(one).teslimler,[{karakter:"ipek",makbuz_sha256:pins[0].receipt}]);
  assert.equal(both.digest,sha(both.bytes));
  assert.equal(one.digest,sha(one.bytes));
  assert.ok(!Buffer.from(both.bytes).includes("not-a-portable-key"));
  assert.equal(transport.mock.callCount(),2,"only the explicitly called receipt endpoint used transport");
  await assert.rejects(api.makeRosterDeliveryLedger(verified.roster,pins,new Set(),signal()),/En az bir/u);
  await assert.rejects(api.makeRosterDeliveryLedger(verified.roster,[pins[1]],new Set(["ipek"]),signal()),/oturumda doğrulanmış/u);
  await assert.rejects(api.makeRosterDeliveryLedger(verified.roster,[pins[1],pins[1]],new Set(["jale"]),signal()),/ayrı karakterlere/u);
  await assert.rejects(api.makeRosterDeliveryLedger(verified.roster,[{...pins[1],actor:"duru"}],new Set(["jale"]),signal()),/ayrı karakterlere/u);
  const canceled=new AbortController();
  const work=api.makeRosterDeliveryLedger(verified.roster,pins,new Set(["jale"]),canceled.signal);
  canceled.abort();
  await assert.rejects(work,/bırakıldı/u);
});
