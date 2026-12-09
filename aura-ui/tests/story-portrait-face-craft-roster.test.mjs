import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const encode=value=>new TextEncoder().encode(JSON.stringify(value)).buffer;
const sha=raw=>createHash("sha256").update(new Uint8Array(raw.buffer||raw)).digest("hex");
const setup=async t=>{
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  return server.ssrLoadModule("/src/spatial/storyPortraitDraft.ts");
};
const people=Array.from({length:25},(_,i)=>({id:`kisi-${i+1}`,name:`Kişi ${i+1}`,role:"Öykü görevi",location:i%2?"Çatı":"Avlu"}));
const story={title:"Özgün öykü",cast:people};
const origin=encode(story);

test("explicit V3 selection preserves true story and plan hashes, last actor and old receipts",async t=>{
  const port=await setup(t);
  const draft=port.fillMissingPortraits({surum:2,portreler:[]},story);
  const [first,middle,last]=["kisi-1","kisi-11","kisi-25"];
  const v1=await port.makePortraitReceipt(draft,story,origin,[],[first]);
  const v2=await port.makePortraitReceipt(draft,story,origin,[],[first],[],[last]);
  const v3=await port.makePortraitReceipt(draft,story,origin,[],[last],[],[],[last,middle,first]);
  assert.equal(v3.storySha,sha(origin));
  assert.equal(v3.planSha,sha(v3.bytes));
  assert.equal(v3.optionsSha,sha(v3.optionsBytes));
  assert.deepEqual(v3.bytes,v1.bytes);
  assert.deepEqual(v3.bytes,v2.bytes);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(v1.optionsBytes)),{
    surum:1,oyku_sha256:v1.storySha,portre_sha256:v1.planSha,ayrintili_iris:[],yatay_bakis:[first],kas_mimigi:[],
  });
  assert.deepEqual(JSON.parse(new TextDecoder().decode(v2.optionsBytes)),{
    surum:2,oyku_sha256:v2.storySha,portre_sha256:v2.planSha,ayrintili_iris:[],yatay_bakis:[first],kas_mimigi:[],goz_ifadesi:[last],
  });
  const expected={surum:3,oyku_sha256:v3.storySha,portre_sha256:v3.planSha,ayrintili_iris:[],yatay_bakis:[last],
    kas_mimigi:[],goz_ifadesi:[],yuz_isciligi:[first,middle,last]};
  assert.deepEqual(JSON.parse(new TextDecoder().decode(v3.optionsBytes)),expected);
  assert.deepEqual(v3.faceOptions,[first,middle,last]);
  const imported=port.decodePortraitOptionsDraft(v3.optionsBytes.buffer,draft,v3);
  assert.deepEqual(imported,{...port.decodePortraitOptionsDraft(v1.optionsBytes.buffer,draft,v1),
    gazeActors:[last],faceActors:[first,middle,last]});
  const reissued=await port.makePortraitReceipt(draft,story,origin,imported.irisActors,imported.gazeActors,imported.browActors,
    imported.lidActors,imported.faceActors);
  assert.equal(reissued.optionsSha,v3.optionsSha);
  for(const [old,faces,lids] of [[v1,[],[]],[v2,[],[last]]]){
    const older=port.decodePortraitOptionsDraft(old.optionsBytes.buffer,draft,old);
    assert.deepEqual(older.faceActors,faces);
    assert.deepEqual(older.lidActors,lids);
  }
  for(const invalid of [
    {...expected,surum:2}, {...expected,surum:3,yuz_isciligi:[]}, {...expected,yuz_isciligi:[last,last]},
    {...expected,yuz_isciligi:["olmayan"]}, {...expected,yuz_isciligi:[33]}, {...expected,yuz_isciligi:"kisi-25"},
    {...expected,portre_sha256:"f".repeat(64)}, {...expected,oyku_sha256:"a".repeat(64)},
    {...expected,goz_ifadesi:undefined}, {...expected,kaynak:"disari"},
  ]) assert.throws(()=>port.decodePortraitOptionsDraft(encode(invalid),draft,v3));
  assert.throws(()=>port.decodePortraitOptionsDraft(new ArrayBuffer(port.PORTRAIT_OPTIONS_LIMIT+1),draft,v3),/boyut|sınır/);
  const duplicate=new TextEncoder().encode(JSON.stringify(expected).replace('"surum":3','"surum":3,"\\u0073urum":3'));
  assert.throws(()=>port.decodePortraitOptionsDraft(duplicate.buffer,draft,v3),/yinelenen/);
});

test("not a role-wide permission: removed IDs, old portrait versions, and foreign story bytes invalidate scope",async t=>{
  const port=await setup(t);
  const draft=port.fillMissingPortraits({surum:2,portreler:[]},story);
  const selected=["kisi-1","kisi-18","kisi-25"];
  const only=await port.makePortraitReceipt(draft,story,origin,[],[],[],[],selected);
  assert.ok(only.optionsSha);
  assert.deepEqual(port.eligibleFaceCraftActors(draft,selected),selected);
  const old=port.fillMissingPortraits({surum:1,portreler:[]},story);
  assert.deepEqual(port.eligibleFaceCraftActors(old,selected),[]);
  await assert.rejects(port.makePortraitReceipt(old,story,origin,[],[],[],[],selected),/Sürüm 2/);
  assert.throws(()=>port.decodePortraitOptionsDraft(only.optionsBytes.buffer,old,only),/Sürüm 2/);
  const smaller={...draft,portreler:draft.portreler.filter(row=>row.karakter!=="kisi-18")};
  assert.deepEqual(port.eligibleFaceCraftActors(smaller,selected),["kisi-1","kisi-25"]);
  assert.throws(()=>port.decodePortraitOptionsDraft(only.optionsBytes.buffer,smaller,only),/farklı Sürüm 2/);
  await assert.rejects(port.makePortraitReceipt(smaller,story,origin,[],[],[],[],selected),/farklı Sürüm 2/);
  const changedStory=encode({...story,title:"Ayrı öykü"});
  const mismatch=await port.makePortraitReceipt(draft,story,changedStory,[],[],[],[],selected);
  assert.notEqual(mismatch.optionsSha,only.optionsSha);
  assert.throws(()=>port.decodePortraitOptionsDraft(only.optionsBytes.buffer,draft,mismatch),/incelenen portre planına ait değil/);
});

test("the native handoff can name all 25 independently selected valid ids without expanding them by default",async t=>{
  const port=await setup(t);
  const draft=port.fillMissingPortraits({surum:2,portreler:[]},story);
  assert.equal((await port.makePortraitReceipt(draft,story,origin)).optionsBytes,null);
  const ids=people.map(person=>person.id);
  const scope=await port.makePortraitReceipt(draft,story,origin,ids,ids,ids,ids,ids);
  const opts=port.decodePortraitOptionsDraft(scope.optionsBytes.buffer,draft,scope);
  assert.deepEqual(Object.values(opts),Array.from({length:5},()=>ids));
  assert.ok(scope.optionsBytes.length<port.PORTRAIT_OPTIONS_LIMIT);
});
