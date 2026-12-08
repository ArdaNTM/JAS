import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const fixture=name=>new URL("../../core/tests/fixtures/"+name,import.meta.url);
const bytesOf=text=>new TextEncoder().encode(text).buffer;
const sha=data=>createHash("sha256").update(new Uint8Array(data)).digest("hex");

test("portrait v1 review and explicit v2 migration match the strict Blender input contract",async t=>{
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  const api=await server.ssrLoadModule("/src/spatial/storyPortraitDraft.ts");
  const {readCostumeStory}=await server.ssrLoadModule("/src/spatial/storyCostumeDraft.ts");
  const storyBytes=bytesOf(await readFile(fixture("son-seferin-isigi.json"),"utf8"));
  const story=readCostumeStory(storyBytes);
  const old=api.decodePortraitPlan(bytesOf(await readFile(fixture("son-seferin-portreleri.json"),"utf8")),story);
  assert.equal(old.surum,1);
  assert.ok(old.portreler.every(row=>!("sac_dokusu" in row)));
  const upgraded=api.migratePortraits(old);
  const unaltered=upgraded.portreler.map(({sac_dokusu,sac_ayrimi,sac_hacmi,...rest})=>{
    assert.deepEqual({sac_dokusu,sac_ayrimi,sac_hacmi},api.START_HAIR);
    return rest;
  });
  assert.deepEqual(unaltered,old.portreler);
  const draft=api.decodePortraitPlan(bytesOf(await readFile(fixture("son-seferin-sac-isciligi.json"),"utf8")),story);
  assert.equal(draft.surum,2);
  assert.deepEqual(draft.portreler.map(row=>api.LOCK_COUNTS[row.sac_dokusu]),[48,32,40]);
  const receipt=await api.makePortraitReceipt(draft,story,storyBytes);
  assert.equal(receipt.storySha,sha(storyBytes));
  assert.equal(receipt.planSha,sha(receipt.bytes.buffer));
  assert.deepEqual(api.decodePortraitPlan(receipt.bytes.buffer,story),draft);
  assert.equal(receipt.irisOptions,"");
  const detailed=await api.makePortraitReceipt(draft,story,storyBytes,["jale","ipek"]);
  assert.equal(detailed.irisOptions,"--ayrintili-iris ipek --ayrintili-iris jale");
  assert.equal(detailed.storySha,receipt.storySha);
  assert.equal(detailed.planSha,receipt.planSha);
  assert.deepEqual(detailed.bytes,receipt.bytes);
  assert.deepEqual(api.eligibleDetailedIrisActors(old,["ipek"]),[]);
  assert.equal(receipt.gazeOptions,"");
  assert.equal(receipt.browOptions,"");
  const legacyBrow=await api.makePortraitReceipt(old,story,storyBytes,[],[],["jale"]);
  assert.equal(legacyBrow.browOptions,"--kas-mimigi jale");
  assert.equal(JSON.parse(new TextDecoder().decode(legacyBrow.bytes)).surum,1);
  const browAndEyes=await api.makePortraitReceipt(draft,story,storyBytes,["ipek"],["jale"],["jale","ipek"]);
  assert.equal(browAndEyes.browOptions,"--kas-mimigi ipek --kas-mimigi jale");
  assert.equal(browAndEyes.gazeOptions,"--bakis jale");
  assert.equal(browAndEyes.irisOptions,"--ayrintili-iris ipek");
  assert.equal(browAndEyes.planSha,receipt.planSha);
  assert.deepEqual(browAndEyes.bytes,receipt.bytes);
  const legacyGaze=await api.makePortraitReceipt(old,story,storyBytes,[],["jale"]);
  assert.equal(legacyGaze.irisOptions,"");
  assert.equal(legacyGaze.gazeOptions,"--bakis jale");
  assert.equal(JSON.parse(new TextDecoder().decode(legacyGaze.bytes)).surum,1);
  const production=await api.makePortraitReceipt(draft,story,storyBytes,["ipek"],["jale","ipek"]);
  assert.equal(production.irisOptions,"--ayrintili-iris ipek");
  assert.equal(production.gazeOptions,"--bakis ipek --bakis jale");
  assert.equal(production.storySha,receipt.storySha);
  assert.equal(production.planSha,receipt.planSha);
  assert.deepEqual(production.bytes,receipt.bytes);
  for (const bad of [["ipek","ipek"],["bilinmeyen"],["--ayar"],["ipek\n"],["ipek; echo x"]]) {
    await assert.rejects(api.makePortraitReceipt(draft,story,storyBytes,bad),/düzenlenmiş, farklı Sürüm 2 portreleri/);
    await assert.rejects(api.makePortraitReceipt(draft,story,storyBytes,[],bad),/öyküde düzenlenmiş farklı portreler/);
    await assert.rejects(api.makePortraitReceipt(draft,story,storyBytes,[],[],bad),/öyküde düzenlenmiş farklı portreler/);
  }

  const corrupt=[
    [x=>x.surum=1,/sürümündeki/],
    [x=>x.portreler.push(x.portreler[0]),/farklı bir karakter/],
    [x=>x.portreler[0].karakter="bilinmeyen",/farklı bir karakter/],
    [x=>x.portreler[0].sac_dokusu="constructor",/dokusu/],
    [x=>x.portreler[0].sac_hacmi="105",/hacim/],
    [x=>x.portreler[0].sac_hacmi=100,/hacim/],
    [x=>x.portreler[0].iris_rengi="#FFFFFF",/daha koyu/],
    [x=>x.portreler[0].iris_rengi="#314cAA",/büyük harfli/],
    [x=>x.portreler[0].uri="file:///not-part-of-plan",/sürümündeki/],
    [x=>delete x.portreler[0].sac_ayrimi,/sürümündeki/],
  ];
  for(const [mutate,hint] of corrupt){
    const changed=structuredClone(draft);
    mutate(changed);
    assert.throws(()=>api.validatePortraitPlan(changed,story),hint);
  }
  assert.throws(()=>api.decodePortraitPlan(bytesOf('{"surum":2,"\\u0073urum":2}'),story),/yinelenen/);
  assert.throws(()=>api.decodePortraitPlan(new Uint8Array([0xC0,0xAF]).buffer,story),/UTF-8/);
  assert.throws(()=>api.decodePortraitPlan(new ArrayBuffer(api.PORTRAIT_LIMIT+1),story),/boyut/);
});

test("brow preview draws three distinct left/right mirrored shapes without touching the actual model",async t=>{
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  const {browSketchPath,BROW_EXPRESSIONS,PortraitBrowSketch}=await server.ssrLoadModule("/src/components/PortraitBrowSketch.tsx");
  const {createElement}=await import("react");
  const {renderToStaticMarkup}=await import("react-dom/server");
  const coords=path=>path.match(/\d+\.\d+/g).map(Number);
  for (const style of ["dogal","duz","kemerli"]) {
    const known=Object.keys(BROW_EXPRESSIONS);
    for(const side of ["left","right"]) {
      assert.equal(new Set(known.map(expression=>browSketchPath(style,side,expression))).size,3);
    }
    for (const expression of known) {
      const l=coords(browSketchPath(style,"left",expression)),r=coords(browSketchPath(style,"right",expression));
      assert.ok(l.length>12&&l.length===r.length&&l.length%2===0);
      for(let i=0;i<l.length;i+=2){
        assert.ok(Math.abs((l[i]+r[i])-160)<.001);
        assert.equal(l[i+1],r[i+1]);
      }
    }
    const n=coords(browSketchPath(style,"left","neutral"));
    const f=coords(browSketchPath(style,"left","furrow"));
    const a=coords(browSketchPath(style,"left","arch"));
    assert.ok(f[1]>n[1]+5,"furrow lowers inner end");
    assert.equal(f.at(-1),n.at(-1),"furrow leaves outward end");
    assert.ok(a[7]<n[7]-4,"arch raises middle");
    assert.notEqual(a.at(-1),n.at(-1));
  }
  const markup=renderToStaticMarkup(createElement(PortraitBrowSketch,{style:"kemerli",hair:"#392C29",iris:"#35686B"}));
  assert.match(markup,/bu bir çizimdir|Bu bir çizimdir/);
  assert.match(markup,/başlangıç pozu olarak yazılmaz/);
  assert.match(markup,/Ekranda sol kaş/);
  assert.match(markup,/Ekranda sağ kaş/);
  assert.doesNotMatch(markup,/href=| src=|download/);
});
