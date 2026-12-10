import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createServer} from "vite";

const encode=data=>new TextEncoder().encode(JSON.stringify(data)).buffer;
const sha=raw=>createHash("sha256").update(new Uint8Array(raw)).digest("hex");
async function setup(t){
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const api=await vite.ssrLoadModule("/src/spatial/storyPortraitProduction.ts");
  const source=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
  const portraits=JSON.parse(await readFile(new URL("../../core/tests/fixtures/son-seferin-portreleri.json",import.meta.url)));
  const story=Uint8Array.from(source).buffer;
  const design={surum:2,portreler:portraits.portreler.map(row=>({...row,sac_dokusu:"duz",sac_ayrimi:"orta",sac_hacmi:105}))};
  const edition=encode(design);
  const select=(actor="jale",job="test-portre",opts={})=>api.makePortraitProductionSelection(
    opts.story??story,opts.edition??edition,opts.storySha??sha(story),opts.planSha??sha(edition),actor,job,opts.options);
  return {api,story,edition,select,design};
}
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
const mockFetch=(t,callback)=>{
  const prior=globalThis.fetch;
  globalThis.fetch=callback;
  t.after(()=>{globalThis.fetch=prior;});
};

test("selection freezes exact owner files and projects only one linked V2 portrait",async t=>{
  const {api,story,edition,select,design}=await setup(t);
  const output=await select();
  assert.ok(design.portreler.length>1);
  assert.deepEqual(Buffer.from(output.body.oyku,"base64"),Buffer.from(story));
  const part=Buffer.from(output.body.portre,"base64");
  assert.deepEqual(JSON.parse(part).portreler,design.portreler.filter(row=>row.karakter==="jale"));
  assert.equal(sha(part.buffer.slice(part.byteOffset,part.byteOffset+part.byteLength)),output.portraitSha);
  const room=JSON.parse(Buffer.from(story)).characters.find(row=>row.id==="jale").location;
  assert.equal(output.room,room);
  assert.ok(Object.isFrozen(output.body));
  assert.equal(api.validPortraitOutputName("aux"),false);
  assert.equal(api.validPortraitOutputName("c:\\paket"),false);
  await assert.rejects(select("not-in-story"),/seçili portre/u);
  await assert.rejects(select("jale","yes",{storySha:"a".repeat(64)}),/incelenmiş kaynak değişti/u);
  await assert.rejects(select("jale","yes",{planSha:"b".repeat(64)}),/incelenmiş kaynak değişti/u);
  await assert.rejects(select("jale","yes",{edition:new ArrayBuffer(30000)}),/Tam incelenmiş küçük/u);
  const pending=select("jale","test-portre");
  // A second local draft cannot mutate the bytes being hashed/encoded.
  new Uint8Array(story).fill(0);
  new Uint8Array(edition).fill(0);
  assert.deepEqual((await pending).body,output.body);
});

test("one reviewed portrait can be staged from a byte-bounded story of 33 roles and nine rooms",async t=>{
  const {select,story,design}=await setup(t);
  const original=JSON.parse(Buffer.from(story));
  const person=original.characters.find(row=>row.id==="jale");
  const room=original.locations.find(row=>row.id===person.location);
  const longer={...original,locations:[
    ...Array.from({length:8},(_,i)=>({...room,id:`durak-${i}`,label:`Durak ${i}`})),room,
  ],characters:[
    ...Array.from({length:32},(_,i)=>({...person,id:`oyuncu-${i}`,name:`Yolcu ${i}`,
      goal:`Durak kaydını incele: ${i}.`,location:`durak-${i%8}`})),person,
  ]};
  const source=encode(longer);
  const originalPortrait=design.portreler.find(row=>row.karakter==="jale");
  const edition=encode({surum:2,portreler:[originalPortrait,{...originalPortrait,karakter:"oyuncu-0"}]});
  const result=await select("jale","yalniz-jale",{story:source,storySha:sha(source),edition,planSha:sha(edition)});
  assert.equal(result.room,room.id);
  assert.deepEqual(Buffer.from(result.body.oyku,"base64"),Buffer.from(source));
  assert.deepEqual(JSON.parse(Buffer.from(result.body.portre,"base64")).portreler,[originalPortrait]);
  for(const duplicate of [
    {...longer,characters:[person,...longer.characters]},
    {...longer,locations:[room,...longer.locations]},
    {...longer,characters:longer.characters.map(row=>row.id==="jale"?{...row,location:"eksik"}:row)},
  ]){
    const changed=encode(duplicate);
    await assert.rejects(select("jale","yalniz-jale",{story:changed,storySha:sha(changed),edition,planSha:sha(edition)}));
  }
});


test("exact review echo and reattached status use only same-origin local endpoints",async t=>{
  const {api,select}=await setup(t);
  const choice=await select();
  const expected={karakter:choice.actor,cikti_adi:choice.job,oyku_izi:choice.storySha,portre_izi:choice.portraitSha};
  const seen=[];
  let next={durum:"onay_bekliyor",mesaj:"",onay_kimligi:"fixture-id",inceleme:expected};
  mockFetch(t,async(path,args)=>{
    const wire=JSON.parse(args.body);
    seen.push([path,wire]);
    assert.equal(args.method,"POST");
    assert.equal(args.mode,"same-origin");
    assert.equal(args.redirect,"error");
    assert.equal(args.cache,"no-store");
    return response(next,path.endsWith("/incele")?202:200);
  });
  const signal=new AbortController().signal;
  const stage=await api.requestPortraitProductionReview(choice,signal);
  assert.equal(stage.approval,"fixture-id");
  assert.deepEqual(seen[0],["/api/creative/local-portrait/incele",choice.body]);
  next={durum:"onayli"};
  const reattach=api.attachPortraitReview(choice,stage.approval);
  assert.equal(await api.readPortraitProductionReview(reattach,signal),"onayli");
  assert.deepEqual(seen[1],["/api/creative/local-portrait/durum",{...choice.body,onay_kimligi:"fixture-id"}]);
  for(const unwanted of [{durum:"hazir"},{durum:"onayli",metadata:"surprise"}]){
    next=unwanted;
    await assert.rejects(api.readPortraitProductionReview(reattach,signal),/durumu doğrulanamadı/u);
  }
  next={durum:"onay_bekliyor",mesaj:"",onay_kimligi:"fixture-id",inceleme:{...expected,karakter:"else"}};
  await assert.rejects(api.requestPortraitProductionReview(choice,signal),/tam izleriyle eşleşmiyor/u);
  assert.throws(()=>api.attachPortraitReview(choice,"---"),/beklenen biçim/u);
});

test("production proof must bind exact actor, room, digests and complete portable names",async t=>{
  const {api,select}=await setup(t);
  const choice=await select();
  const review=api.attachPortraitReview(choice,"fixture-id");
  const selected=[`karakter-${choice.actor}.blend`,`karakter-${choice.actor}.glb`];
  const files=Object.fromEntries([...selected,`mekan-${choice.room}.blend`,`mekan-${choice.room}.glb`,"manifest.json"].map(name=>[name,"1".repeat(64)]));
  const makbuz={recipe:"portre-atolyesi-ten-mimik-v2",actor:choice.actor,job:choice.job,destination:"2".repeat(64),
    story_sha256:choice.storySha,portrait_sha256:choice.portraitSha,preview_sha256:"3".repeat(64),
    manifest_sha256:files["manifest.json"],files,portrait_files:selected};
  let next=response({durum:"hazir",mesaj:"",makbuz});
  mockFetch(t,async(path,args)=>{
    assert.equal(path,"/api/creative/local-portrait/uret");
    assert.deepEqual(JSON.parse(args.body),{...choice.body,onay_kimligi:"fixture-id"});
    return next;
  });
  const read=()=>api.runApprovedPortraitProduction(review,new AbortController().signal);
  assert.deepEqual(Object.fromEntries((await read()).files),files);
  for(const tamper of [
    {...makbuz,destination:"/user/private"},
    {...makbuz,portrait_sha256:"9".repeat(64)},
    {...makbuz,manifest_sha256:"0".repeat(64)},
    {...makbuz,files:{...files,"../baslangic.png":"1".repeat(64)}},
    {...makbuz,portrait_files:[...selected].reverse()},
  ]){
    next=response({durum:"hazir",mesaj:"",makbuz:tamper});
    await assert.rejects(read(),/dosyalarını içermiyor|onaylı seçimle eşleşmiyor/u);
  }
  next=response({durum:"hazir",mesaj:"x".repeat(13_000),makbuz});
  await assert.rejects(read(),/boyut sınırı/u);
});

test("an interrupted or unavailable local transport gives a Turkish warning and never claims production",async t=>{
  const {api,select}=await setup(t);
  const review=api.attachPortraitReview(await select(),"fixture-id");
  mockFetch(t,async(_path,args)=>{
    assert.equal(args.redirect,"error");
    throw new TypeError("Private transport details must not reach the status panel");
  });
  const control=new AbortController();
  await assert.rejects(api.runApprovedPortraitProduction(review,control.signal),/Yerel AURA üreticisine bağlantı kurulamadı/u);
  control.abort();
  await assert.rejects(api.readPortraitProductionReview(review,control.signal),/yerel istek bırakıldı/u);
});

test("receipt recovery is an explicit readback on the reviewed request, never a new production",async t=>{
  const {api,select}=await setup(t);
  const choice=await select();
  const review=api.attachPortraitReview(choice,"spent-fixture");
  const names=[`karakter-${choice.actor}.blend`,`karakter-${choice.actor}.glb`];
  const files=Object.fromEntries([...names,`mekan-${choice.room}.blend`,`mekan-${choice.room}.glb`,"manifest.json"].map(name=>[name,"1".repeat(64)]));
  const makbuz={recipe:"portre-atolyesi-ten-mimik-v2",actor:choice.actor,job:choice.job,destination:"2".repeat(64),
    story_sha256:choice.storySha,portrait_sha256:choice.portraitSha,preview_sha256:"3".repeat(64),
    manifest_sha256:files["manifest.json"],files,portrait_files:names};
  const calls=[];
  let next=response({durum:"hazir",mesaj:"",makbuz});
  mockFetch(t,async(path,args)=>{
    assert.equal(path,"/api/creative/local-portrait/makbuz");
    assert.equal(args.method,"POST");
    assert.equal(args.mode,"same-origin");
    assert.equal(args.redirect,"error");
    assert.equal(args.cache,"no-store");
    const received=JSON.parse(args.body);
    assert.deepEqual(received,{...choice.body,onay_kimligi:review.approval});
    calls.push(path);
    return next;
  });
  const read=()=>api.readCompletedPortraitProduction(review,new AbortController().signal);
  assert.deepEqual(Object.fromEntries((await read()).files),files);
  next=response({durum:"hazir",mesaj:"",makbuz:{...makbuz,job:"different-job"}});
  await assert.rejects(read(),/onaylı seçimle eşleşmiyor/u);
  for(const unavailable of [404,409]){
    next=response({},unavailable);
    await assert.rejects(read(),/doğrulanmış bir yerel makbuz yok. Yeni bir üretim başlatılmadı./u);
  }
  assert.equal(calls.length,4);
});

test("owner-selected exported copies are measured locally and partial selection cannot pass the full package",async t=>{
  const {api}=await setup(t);
  const a=new File(["actual character mesh"],"karakter-jale.glb");
  const b=new File(["actual manifest"],"manifest.json");
  const c=new File(["actual environment source"],"mekan-oda.blend");
  const expected=new Map(await Promise.all([a,b,c].map(async file=>[file.name,sha(await file.arrayBuffer())])));
  const proof={files:expected};
  mockFetch(t,async()=>assert.fail("local copy verifier must not fetch"));
  const signal=new AbortController().signal;
  assert.deepEqual(await api.compareSelectedPortraitCopies(proof,[c,a,b],signal),[
    {name:a.name,state:"aynı"},{name:b.name,state:"aynı"},{name:c.name,state:"aynı"},
  ]);
  assert.deepEqual(await api.compareSelectedPortraitCopies(proof,[new File(["wrong manifest"],b.name),a],signal),[
    {name:a.name,state:"aynı"},{name:b.name,state:"farklı"},{name:c.name,state:"seçilmedi"},
  ]);
});

test("copy comparison accumulates per exact live receipt, replaces chosen rows and drops previous receipt results",async t=>{
  const {api}=await setup(t);
  const a="karakter-jale.glb", b="manifest.json";
  const proof={files:new Map([[a,"1".repeat(64)],[b,"2".repeat(64)]])};
  const report=(first,second)=>[{name:a,state:first},{name:b,state:second}];
  const merge=(prior,first,second)=>api.mergePortraitCopySnapshot(proof,prior,report(first,second));
  const initial=merge(null,"aynı","seçilmedi");
  const together=merge(initial,"seçilmedi","aynı");
  assert.deepEqual(together.rows,report("aynı","aynı"));
  assert.deepEqual(merge(together,"farklı","seçilmedi").rows,report("farklı","aynı"));
  assert.deepEqual(merge(null,"seçilmedi","aynı").rows,report("seçilmedi","aynı"));
  assert.deepEqual(api.mergePortraitCopySnapshot({...proof},together,report("seçilmedi","aynı")).rows,
    report("seçilmedi","aynı"),"even the same file list cannot inherit another live receipt");
});

test("unknown, duplicate, empty, oversized and over-total selections do not open even valid preceding files",async t=>{
  const {api}=await setup(t);
  const names=["karakter-1.glb","karakter-1.blend","mekan-1.glb","mekan-1.blend","manifest.json"];
  const proof={files:new Map(names.map(name=>[name,"1".repeat(64)]))};
  const signal=new AbortController().signal;
  let reads=0;
  const file=(name,size=4)=>({name,size,arrayBuffer:async()=>{reads++;return new ArrayBuffer(size);}});
  const valid=file(names[0]);
  for (const [copies,message] of [
    [[],/birini veya birkaçını/u],
    [[valid,file("different.glb")],/birer kez seç/u],
    [[valid,file(valid.name)],/birer kez seç/u],
    [[valid,file(names[1],0)],/boş veya/u],
    [[valid,file(names[4],64001)],/boş veya/u],
    [[valid,file(names[1],48000001)],/boş veya/u],
    [[file(names[0],48000000),file(names[1],48000000),file(names[2],24000001)],/birlikte boyut/u],
  ]) {
    await assert.rejects(api.compareSelectedPortraitCopies(proof,copies,signal),message);
  }
  assert.equal(reads,0);
});

test("copy hashes stop after a newer or cleared file selection, and file read errors stay in Turkish",async t=>{
  const {api}=await setup(t);
  const proof={files:new Map([["manifest.json","1".repeat(64)],["karakter-jale.glb","2".repeat(64)]])};
  let unlock;
  const first=new Promise(resolve=>{unlock=resolve;});
  let otherReads=0;
  const abort=new AbortController();
  const choice=api.compareSelectedPortraitCopies(proof,[
    {name:"manifest.json",size:4,arrayBuffer:()=>first},
    {name:"karakter-jale.glb",size:4,arrayBuffer:async()=>{otherReads++;return new ArrayBuffer(4);}},
  ],abort.signal);
  abort.abort();
  unlock(new ArrayBuffer(4));
  await assert.rejects(choice,/seçimi bırakıldı/u);
  assert.equal(otherReads,0);
  await assert.rejects(api.compareSelectedPortraitCopies(proof,[
    {name:"manifest.json",size:4,arrayBuffer:async()=>{throw new Error("/private/path denied");}},
  ],new AbortController().signal),/^Error: Seçilen yerel dosya okunamadı\.$/u);
  await assert.rejects(api.compareSelectedPortraitCopies(proof,[
    {name:"manifest.json",size:4,arrayBuffer:async()=>new ArrayBuffer(3)},
  ],new AbortController().signal),/okuma sırasında değişti/u);
});

test("authored options seed only the selected person; explicit empty and omitted legacy remain distinct immutable requests",async t=>{
  const {api,select}=await setup(t);
  const roster={irisActors:["ipek"],gazeActors:["jale"],browActors:["jale","ipek"],
    lidActors:["ipek"],faceActors:["jale"]};
  assert.deepEqual(api.authoringPortraitOptions("jale",roster),["bakis","kas","yuz"]);
  assert.deepEqual(api.authoringPortraitOptions("ipek",roster),["iris","kas","goz-acikligi"]);
  assert.deepEqual(api.authoringPortraitOptions("arda",roster),[]);
  assert.equal(Object.isFrozen(api.authoringPortraitOptions("jale",roster)),true);
  assert.deepEqual(api.PORTRAIT_PRODUCTION_OPTIONS,["iris","bakis","kas","goz-acikligi","yuz"]);

  const legacy=await select(),empty=await select("jale","test-portre",{options:[]});
  assert.equal(Object.hasOwn(legacy,"options"),false);
  assert.equal(Object.hasOwn(legacy.body,"secenekler"),false);
  assert.notDeepEqual(legacy.body,empty.body);
  assert.deepEqual(empty.body,{...legacy.body,secenekler:[]});
  assert.deepEqual(empty.options,[]);

  const draft=["kas","yuz"];
  const pending=select("jale","test-portre",{options:draft});
  draft.splice(0,draft.length,"iris");
  const explicit=await pending;
  assert.deepEqual(explicit.body,{...legacy.body,secenekler:["kas","yuz"]});
  assert.deepEqual(explicit.options,["kas","yuz"]);
  assert.ok(Object.isFrozen(explicit.options)&&Object.isFrozen(explicit.body.secenekler));
  // Original story and selected portrait remain byte-identical; only the option mode is different.
  assert.equal(explicit.storySha,legacy.storySha);
  assert.equal(explicit.portraitSha,legacy.portraitSha);
  assert.equal(JSON.parse(Buffer.from(explicit.body.portre,"base64")).portreler[0].karakter,"jale");
  for(const options of [
    ["gaze"],["YUZ"],["goz-açıklığı"],["kas","kas"],["yuz","kas"],Array(6).fill("kas"),
    [""],[null],[false],[{}],new Array(1),"kas",{},null,
  ])await assert.rejects(select("jale","test-portre",{options}),/Üretim ayrıntıları/u);
});

test("explicit review rejects unknown, missing, different or reordered echoes even with matching source hashes",async t=>{
  const {api,select}=await setup(t);
  const choice=await select("jale","test-portre",{options:["iris","kas","yuz"]});
  const signal=new AbortController().signal;
  const echo={karakter:choice.actor,cikti_adi:choice.job,oyku_izi:choice.storySha,portre_izi:choice.portraitSha};
  let status={durum:"onay_bekliyor",mesaj:"",onay_kimligi:"fixture-id",inceleme:{...echo,secenekler:["iris","kas","yuz"]}};
  const calls=[];
  mockFetch(t,async(path,args)=>{
    const wire=JSON.parse(args.body);
    calls.push({path,wire});
    assert.equal(args.mode,"same-origin");
    assert.equal(args.cache,"no-store");
    return response(status,path.endsWith("/incele")?202:200);
  });
  const review=await api.requestPortraitProductionReview(choice,signal);
  assert.equal(review.approval,"fixture-id");
  assert.deepEqual(calls[0],{path:"/api/creative/local-portrait/incele",wire:choice.body});
  for(const options of [null,[],["iris","yuz"],["kas","iris","yuz"],["iris","kas","yuz","arbitrary"],["iris","kas","kas"]]){
    status={...status,inceleme:{...echo,secenekler:options}};
    await assert.rejects(api.requestPortraitProductionReview(choice,signal),/tam izleriyle eşleşmiyor/u);
  }
  status={...status,inceleme:echo};
  await assert.rejects(api.requestPortraitProductionReview(choice,signal),/tam seçimi/u);
  const legacy=await select();
  status={...status,inceleme:{...echo,secenekler:[]}};
  await assert.rejects(api.requestPortraitProductionReview(legacy,signal),/tam seçimi/u);
  const empty=await select("jale","test-portre",{options:[]});
  assert.equal((await api.requestPortraitProductionReview(empty,signal)).approval,"fixture-id");
  status={durum:"kullanildi"};
  assert.equal(await api.readPortraitProductionReview(review,signal),"kullanildi");
  assert.deepEqual(calls.at(-1),{path:"/api/creative/local-portrait/durum",wire:{...choice.body,onay_kimligi:"fixture-id"}});
});

test("both production and read-only recovery require the identical explicit option list in the request and receipt",async t=>{
  const {api,select}=await setup(t);
  const choice=await select("jale","test-portre",{options:["kas","yuz"]});
  const empty=await select("jale","test-portre",{options:[]});
  const legacy=await select();
  const names=[`karakter-${choice.actor}.blend`,`karakter-${choice.actor}.glb`];
  const files=Object.fromEntries([...names,`mekan-${choice.room}.blend`,`mekan-${choice.room}.glb`,"manifest.json"]
    .map(name=>[name,"1".repeat(64)]));
  const makbuz={recipe:"portre-atolyesi-ten-mimik-v2",actor:choice.actor,job:choice.job,destination:"2".repeat(64),
    story_sha256:choice.storySha,portrait_sha256:choice.portraitSha,preview_sha256:"3".repeat(64),
    manifest_sha256:files["manifest.json"],files,portrait_files:names};
  let current={...makbuz,options:choice.options};
  let requested=[];
  mockFetch(t,async(path,args)=>{
    requested.push({path,wire:JSON.parse(args.body)});
    return response({durum:"hazir",mesaj:"",makbuz:current});
  });
  const signal=new AbortController().signal;
  const read=(selection=choice)=>api.readCompletedPortraitProduction(api.attachPortraitReview(selection,"fixture-id"),signal);
  const write=(selection=choice)=>api.runApprovedPortraitProduction(api.attachPortraitReview(selection,"fixture-id"),signal);
  for(const options of [[],["kas"],["yuz","kas"],["kas","kas"],null,["kas","yuz",false]]){
    current={...makbuz,options};
    await assert.rejects(read(),/onaylı seçimle eşleşmiyor/u);
    await assert.rejects(write(),/onaylı seçimle eşleşmiyor/u);
  }
  current=makbuz;
  await assert.rejects(read(),/beklenen biçimde değil/u);
  await assert.rejects(write(empty),/beklenen biçimde değil/u);
  assert.equal(Object.hasOwn(await read(legacy),"options"),false);
  current={...makbuz,options:[]};
  assert.deepEqual((await write(empty)).options,[]);
  await assert.rejects(read(legacy),/beklenen biçimde değil/u);

  requested=[];
  current={...makbuz,options:["kas","yuz"]};
  assert.deepEqual((await read()).options,["kas","yuz"]);
  assert.deepEqual((await write()).options,["kas","yuz"]);
  assert.deepEqual(requested,["makbuz","uret"].map(path=>({path:"/api/creative/local-portrait/"+path,
    wire:{...choice.body,onay_kimligi:"fixture-id"}})));
});
