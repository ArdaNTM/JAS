import {after,before,test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createServer} from "vite";

const encode=data=>Buffer.from(JSON.stringify(data)+"\n");
const sha=raw=>createHash("sha256").update(raw).digest("hex");
const file=(name,raw)=>new File([raw],name,{type:"application/json"});
const signal=()=>new AbortController().signal;
const name="aura-portre-isleri.json", storyName="oyku.json", html="portre-isleri.html";
const fromBytes=bytes=>new Uint8Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
let vite, author, store, inspector, rawStory, rawPortraits, loosePortraits, original;

before(async()=>{
  vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  [author,store,inspector]=await Promise.all([
    vite.ssrLoadModule("/src/spatial/storyPortraitRosterAuthoring.ts"),
    vite.ssrLoadModule("/src/spatial/storyPortraitRosterArchive.ts"),
    vite.ssrLoadModule("/src/spatial/storyPortraitRoster.ts"),
  ]);
  rawStory=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
  loosePortraits=JSON.parse(await readFile(new URL("../../core/tests/fixtures/son-seferin-portreleri.json",import.meta.url)));
  original={surum:2,portreler:loosePortraits.portreler.map(row=>({...row,sac_dokusu:"duz",sac_ayrimi:"orta",sac_hacmi:105}))};
  rawPortraits=encode(original);
});
after(async()=>vite?.close());

const initialRows=()=>[
  {actor:"ipek",job:"ipek-dosya",options:["bakis"]},
  {actor:"jale",job:"jale-dosya",options:["iris","kas","yuz"]},
];
const openAuthor=(story=rawStory,portre=rawPortraits,chosenSignal=signal())=>
  author.inspectRosterAuthoring(file("yerel-oykum.json",story),file("benim-portrelerim.json",portre),chosenSignal);

// Independent reader: checks every fixed header and validates canonical
// CRC32 with a bit-at-a-time algorithm, not the writer lookup table.
function archiveMap(buffer){
  const files=new Map(), headers=new Map();
  const end=buffer.length-22;
  const u32=index=>buffer.readUInt32LE(index),u16=index=>buffer.readUInt16LE(index);
  assert.equal(u32(end),0x06054b50);
  for(const at of [4,6,20])assert.equal(u16(end+at),0);
  const count=u16(end+10);
  assert.equal(count,u16(end+8));
  let local=0, directory=u32(end+16);
  const start=directory;
  assert.equal(directory+u32(end+12),end);
  for(let i=0;i<count;i++){
    assert.equal(u32(local),0x04034b50);
    assert.equal(u32(directory),0x02014b50);
    assert.equal(u32(directory+42),local);
    for(const [a,b] of [[4,6],[6,8],[8,10],[10,12],[12,14],[26,28],[28,30]])
      assert.equal(u16(local+a),u16(directory+b));
    assert.equal(u16(local+4),20);
    assert.equal(u16(local+6),0);
    assert.equal(u16(local+8),0);
    assert.equal(u16(local+10),0);
    assert.equal(u16(local+12),0x21);
    assert.equal(u16(local+28),0);
    assert.equal(u16(directory+32),0);
    assert.equal(u16(directory+34),0);
    assert.equal(u16(directory+36),0);
    assert.equal(u32(directory+38),0);
    const filenameSize=u16(local+26), size=u32(local+18);
    const leaf=buffer.subarray(local+30,local+30+filenameSize).toString("ascii");
    assert.equal(buffer.subarray(directory+46,directory+46+filenameSize).toString("ascii"),leaf);
    const payload=buffer.subarray(local+30+filenameSize,local+30+filenameSize+size);
    assert.equal(u32(local+22),size);
    assert.equal(u32(directory+20),size);
    assert.equal(u32(directory+24),size);
    let crc=0xffffffff;
    for(const byte of payload){
      crc^=byte;
      for(let bits=0;bits<8;bits++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    const computed=(crc^0xffffffff)>>>0;
    assert.equal(u32(local+14),computed);
    assert.equal(u32(directory+16),computed);
    assert.ok(!files.has(leaf),"portable output cannot alias a duplicate path");
    files.set(leaf,payload);headers.set(leaf,{offset:local,length:size});
    local+=30+filenameSize+size;
    directory+=46+filenameSize;
  }
  assert.equal(local,start);
  assert.equal(directory,end);
  return {files,headers};
}

test("owner-selected sources remain exact; distinct reordered roles generate canonical interoperable local sources without invoking an endpoint",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("local authoring attempted network"));
  const checked=await openAuthor();
  assert.equal(checked.catalog.storyDigest,sha(rawStory));
  assert.equal(checked.catalog.portraitDigest,sha(rawPortraits));
  assert.equal(checked.catalog.actors.length,JSON.parse(rawStory).characters.length);
  assert.ok(Object.isFrozen(checked.catalog.actors));
  for(const row of checked.catalog.actors)assert.ok(Object.isFrozen(row));
  assert.deepEqual(author.defaultRosterChoice(checked.catalog.actors.find(x=>x.id==="jale")),
    {actor:"jale",job:"jale-portre",options:[]});
  const draft=await checked.compile(initialRows(),signal());
  const selection=draft.selectionFile(), zip=draft.archiveFile();
  assert.equal(selection.type,"application/json");
  assert.equal(zip.type,"application/zip");
  const rawSelection=Buffer.from(await selection.arrayBuffer()), rawZip=Buffer.from(await zip.arrayBuffer());
  assert.equal(sha(rawSelection),draft.selectionDigest);
  assert.deepEqual(JSON.parse(rawSelection),{surum:1,oyku_sha256:sha(rawStory),
    portreler_sha256:sha(rawPortraits),isler:initialRows().map(({actor,job,options})=>({
      karakter:actor,cikti_adi:job,secenekler:options,
    }))});
  assert.equal(rawSelection.at(-1),10);
  const {files}=archiveMap(rawZip);
  assert.deepEqual([...files.keys()],[name,storyName,html,"portre-ipek.json","portre-jale.json"]);
  assert.deepEqual(files.get(storyName),rawStory);
  assert.equal(sha(files.get(name)),draft.manifestDigest);
  assert.deepEqual(JSON.parse(files.get(name)),draft.manifest);
  assert.equal(draft.manifest.secim_sha256,draft.selectionDigest);
  assert.equal(draft.manifest.kaynak_taslak_sha256,null);
  assert.equal(draft.manifest.teslim_secimi_sha256,null);
  assert.match(files.get(html).toString(),/default-src 'none'/u);
  assert.ok(!files.get(html).includes("<script"));
  const fromLocal=await draft.open(signal()),both=await inspector.inspectRoster(file(name,files.get(name)),
    draft.manifestDigest,file(storyName,files.get(storyName)),signal());
  for(const [index,row] of draft.manifest.isler.entries()){
    const raw=files.get(row.portre_dosyasi);
    assert.equal(sha(raw),row.portre_sha256);
    assert.equal(JSON.parse(raw).portreler.length,1);
    assert.equal(JSON.parse(raw).portreler[0].karakter,initialRows()[index].actor);
    const source=fromLocal.portrait(row.karakter);
    assert.deepEqual(Buffer.from(await source.arrayBuffer()),raw);
    const a=await fromLocal.verified.prepare(row.karakter,source,signal());
    const b=await both.prepare(row.karakter,file(row.portre_dosyasi,raw),signal());
    assert.deepEqual(a,b);
    assert.equal(a.expectedPreview,row.izdusus_sha256);
    assert.equal(a.body.portre,raw.toString("base64"));
    assert.deepEqual(a.body.secenekler,row.secenekler);
    assert.deepEqual(Object.keys(a.body).sort(),["cikti_adi","karakter","oyku","oyku_izi","portre","portre_izi","secenekler"]);
  }
  assert.throws(()=>fromLocal.portrait("duru"),/Yalnız iş sırasında/u);
  assert.throws(()=>fromLocal.portrait("../portre-jale.json"),/Yalnız iş sırasında/u);
  assert.equal(fetch.mock.callCount(),0);
});

test("export does not include full portrait source, assets, IDs of unstaged portrait files or any capability",async()=>{
  const ready=await openAuthor();
  const draft=await ready.compile([{actor:"ipek",job:"temel-portre",options:[]}],signal());
  const {files}=archiveMap(Buffer.from(await draft.archiveFile().arrayBuffer()));
  assert.deepEqual([...files.keys()],[name,storyName,html,"portre-ipek.json"]);
  assert.equal(files.get(storyName).includes("duru"),true,"complete original story is intentionally retained");
  const exposed=Buffer.concat([...files].filter(([leaf])=>leaf!==storyName).map(([,entry])=>entry));
  assert.equal(exposed.includes("portre-duru.json"),false);
  assert.equal(exposed.includes("onay_kimligi"),false);
  assert.equal(exposed.includes("http"),true,"offline HTML contains the http-equiv CSP attribute");
  assert.equal(exposed.includes("https://"),false);
  assert.deepEqual(draft.manifest.isler[0].secenekler,[]);
});

test("same sources and exact choices reproduce each byte, later editing never mutates archived work",async()=>{
  const ready=await openAuthor();
  const owner=initialRows();
  const request=ready.compile(owner,signal());
  owner[0].job="different";
  owner[0].options.push("kas");
  const first=await request;
  const standard=await ready.compile(initialRows(),signal());
  assert.equal(first.manifestDigest,standard.manifestDigest);
  assert.deepEqual(await first.selectionFile().arrayBuffer(),await standard.selectionFile().arrayBuffer());
  assert.deepEqual(await first.archiveFile().arrayBuffer(),await standard.archiveFile().arrayBuffer());
  assert.ok(Object.isFrozen(first.manifest.isler));
  assert.ok(Object.isFrozen(first.manifest.isler[0].secenekler));
  const next=await ready.compile(owner,signal());
  assert.notEqual(next.manifestDigest,first.manifestDigest);
  assert.notEqual(next.selectionDigest,first.selectionDigest);
  const reordered=await ready.compile(initialRows().reverse(),signal());
  assert.notEqual(reordered.manifestDigest,first.manifestDigest);
  assert.deepEqual(reordered.manifest.isler.map(x=>x.portre_sha256),[...first.manifest.isler].reverse().map(x=>x.portre_sha256));
  const current=await first.open(signal());
  assert.equal((await current.verified.prepare("ipek",current.portrait("ipek"),signal())).job,"ipek-dosya");
});

test("an original story actor without a V2 portrait stays visible but cannot be selected automatically or manually",async()=>{
  const partial={surum:2,portreler:original.portreler.filter(row=>row.karakter!=="duru")};
  const source=await openAuthor(rawStory,encode(partial));
  const missing=source.catalog.actors.find(x=>x.id==="duru");
  assert.ok(missing&&!missing.ready);
  assert.ok(missing.name&&missing.roomName&&missing.role);
  assert.throws(()=>author.defaultRosterChoice(missing),/Önce bu karakterin/u);
  await assert.rejects(source.compile([{actor:"duru",job:"not-ready",options:[]}],signal()),/portresi bulunan/u);
  const good=await source.compile(initialRows(),signal());
  assert.deepEqual(good.manifest.isler.map(x=>x.karakter),["ipek","jale"]);
});

const cases=[
  ["empty",()=>[],/1–25/u],
  ["too many",()=>Array.from({length:26},()=>initialRows()[0]),/1–25/u],
  ["unknown actor",rows=>[{...rows[0],actor:"remote-user"}],/portresi bulunan/u],
  ["actor repeated",rows=>[rows[0],{...rows[0],job:"yeni"}],/yinelenemez/u],
  ["output repeated",rows=>[rows[0],{...rows[1],job:rows[0].job}],/yinelenemez/u],
  ["not a leaf",rows=>[{...rows[0],job:"../outside"}],/çıktı kısa adı/u],
  ["URI destination",rows=>[{...rows[0],job:"http://x"}],/çıktı kısa adı/u],
  ["DOS device",rows=>[{...rows[0],job:"nul"}],/çıktı kısa adı/u],
  ["non-ASCII ID",rows=>[{...rows[0],job:"geçerli-değil"}],/çıktı kısa adı/u],
  ["opaque grant smuggling",rows=>[{...rows[0],approval:"grant"}],/yalnız karakter/u],
  ["unknown option",rows=>[{...rows[0],options:["gizli"]}],/tanınmıyor/u],
  ["repeat option",rows=>[{...rows[0],options:["iris","iris"]}],/yinelenmiş/u],
  ["options unsorted",rows=>[{...rows[0],options:["kas","iris"]}],/sırasız/u],
  ["not explicit",rows=>[{...rows[0],options:null}],/ayrıntıları geçersiz/u],
];
for(const [what,change,reason] of cases)test("author refuses "+what,async()=>{
  const checked=await openAuthor();
  await assert.rejects(checked.compile(change(initialRows()),signal()),reason);
});

test("conflicting short names warn both owning rows without discarding either role",async()=>{
  const {catalog}=await openAuthor();
  const rows=initialRows();
  rows[1].job=rows[0].job;
  const warnings=author.rosterChoiceWarnings(catalog,rows);
  assert.deepEqual([...warnings.keys()],["ipek","jale"]);
  assert.equal(warnings.get("ipek"),warnings.get("jale"));
  rows[1].job="yeni";
  assert.equal(author.rosterChoiceWarnings(catalog,rows).size,0);
});

test("the two selected sources must be bounded UTF-8 V2, with no silent JSON extensions or type coercion",async()=>{
  const wrong=[
    [Buffer.alloc(0),/boyut/u],
    [Buffer.alloc(16_385),/boyut/u],
    [Buffer.from([255]),/UTF-8/u],
    [Buffer.concat([Buffer.from([239,187,191]),rawPortraits]),/UTF-8 işareti olmadan/u],
    [encode(loosePortraits),/sürüm 2/u],
    [encode({...original,approval:"smuggled"}),/biçimine uymuyor/u],
    [Buffer.from(rawPortraits.toString().replace('"surum":2','"surum":2.0')),/tam sayı/u],
    [Buffer.from(rawPortraits.toString().replace('"sac_hacmi":105','"sac_hacmi":105e0')),/tam sayı/u],
    [Buffer.from(rawPortraits.toString().replace('"surum":2','"surum":1,"s\\u0075rum":2')),/yinelenen/u],
    [encode({...original,portreler:[original.portreler[0],original.portreler[0]]}),/farklı bir karakter/u],
    [encode({...original,portreler:[{...original.portreler[0],karakter:"olmayan"}]}),/farklı bir karakter/u],
  ];
  for(const [bytes,reason] of wrong)await assert.rejects(openAuthor(rawStory,bytes),reason);
  for(const [bytes,reason] of [
    [Buffer.alloc(32_769),/boyut/u],
    [Buffer.concat([Buffer.from([239,187,191]),rawStory]),/UTF-8 işareti olmadan/u],
    [Buffer.from('{"title":"fake",'+rawStory.toString().trimStart().slice(1)),/yinelenen/u],
  ]){
    const never={name:"not-read.json",size:5,arrayBuffer:()=>assert.fail("invalid story opened second source")};
    await assert.rejects(author.inspectRosterAuthoring(file("oyku",bytes),never,signal()),reason);
  }
  const both=file("either.json",rawStory);
  await assert.rejects(author.inspectRosterAuthoring(both,both,signal()),/iki ayrı dosya/u);
});

test("local cancellation retires unfinished compilation, original files and a closed draft reader",async()=>{
  const owner=new AbortController(), editing=await openAuthor(rawStory,rawPortraits,owner.signal);
  const aborted=new AbortController();
  const pending=editing.compile(initialRows(),aborted.signal);
  aborted.abort();
  await assert.rejects(pending,/bırakıldı/u);
  const snapshot=new AbortController();
  const draft=await editing.compile(initialRows(),snapshot.signal);
  const view=new AbortController();
  const preview=await draft.open(view.signal);
  view.abort();
  assert.throws(()=>preview.portrait("jale"),/bırakıldı/u);
  const closing=draft.open(signal());
  snapshot.abort();
  await assert.rejects(closing,/bırakıldı/u);
  await assert.rejects(draft.open(signal()),/bırakıldı/u);
  assert.throws(()=>draft.archiveFile(),/bırakıldı/u);
  assert.throws(()=>draft.selectionFile(),/bırakıldı/u);
  owner.abort();
  await assert.rejects(editing.compile(initialRows(),signal()),/bırakıldı/u);
  const picked=new AbortController();
  const aborting={name:"source",size:rawStory.length,arrayBuffer:async()=>{
    picked.abort();
    return fromBytes(rawStory).buffer;
  }};
  await assert.rejects(author.inspectRosterAuthoring(aborting,file("not-opened",rawPortraits),picked.signal),/bırakıldı/u);
});

for(const count of [20,25])test("preserves "+count+" separate role selections with mixed recipes and every ordered exact source",async()=>{
  const story=JSON.parse(rawStory);
  const template=story.characters[0], paint=original.portreler[0];
  const roster=Array.from({length:count},(_,i)=>({...template,id:`actor-${i+1}`,name:`Özgün Oyuncu ${i+1}`,
    location:story.locations[i%story.locations.length].id,goal:`Öykü düğümü ${i+1} ile ilgili ayrı hedef.`}));
  const plans={surum:2,portreler:roster.map(row=>({...paint,karakter:row.id}))};
  const simpleStory=encode({...story,characters:roster});
  const owner=await openAuthor(simpleStory,encode(plans));
  assert.equal(owner.catalog.actors.length,count);
  const wanted=roster.toReversed().map((actor,i)=>({actor:actor.id,job:`portrait-${count-i}`,options:i%2?["kas","yuz"]:[]}));
  const packet=await owner.compile(wanted,signal());
  assert.deepEqual(packet.manifest.isler.map(x=>x.karakter),wanted.map(x=>x.actor));
  const {files}=archiveMap(Buffer.from(await packet.archiveFile().arrayBuffer()));
  assert.equal(files.size,count+3);
  assert.deepEqual(files.get(storyName),simpleStory);
  const viewed=await packet.open(signal());
  for(const item of wanted){
    const selection=await viewed.verified.prepare(item.actor,viewed.portrait(item.actor),signal());
    assert.deepEqual(selection.options,item.options);
    assert.equal(selection.job,item.job);
    assert.deepEqual(JSON.parse(Buffer.from(selection.body.portre,"base64")).portreler.map(x=>x.karakter),[item.actor]);
  }
});

test("deterministic ZIP writer rejects structural errors independently of the source authoring UI",async()=>{
  const bytes=new Uint8Array([0x31,0x32,0x33]);
  const leaves=[name,storyName,html,"portre-jale.json"];
  const files=leaves.map(leaf=>({name:leaf,bytes}));
  const good=store.writeRosterArchive(files);
  assert.equal(archiveMap(Buffer.from(good)).files.size,4);
  for(const attempt of [
    [],
    files.slice(0,3),
    [...files,{name:name,bytes}],
    [...files,{name:"../portre-ipek.json",bytes}],
    [...files,{name:"portre-ipek.json\n",bytes}],
    [...files,{name:"PORTRE-IPEK.JSON",bytes}],
    [...files,{name:"/tmp/portrait",bytes}],
    [...files,{name:"karakter-jale.blend",bytes}],
    [...files,{name:"portre-denklik.json",bytes:new Uint8Array(16_385)}],
    [...files.slice(0,3),{name:"portre-denklik.json",bytes:new Uint8Array()}],
    [...files.slice(1),{name:"portre-denklik.json",bytes}],
    [...files,...Array.from({length:25},(_,i)=>({name:`portre-other-${i}.json`,bytes}))],
    [...files.slice(0,3),...Array.from({length:25},(_,i)=>({name:`portre-other-${i}.json`,bytes:new Uint8Array(16_384)}))],
  ])assert.throws(()=>store.writeRosterArchive(attempt),/arşiv/u);
});
