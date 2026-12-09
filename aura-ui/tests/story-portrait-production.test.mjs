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
    opts.story??story,opts.edition??edition,opts.storySha??sha(story),opts.planSha??sha(edition),actor,job);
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
