import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";

const encode=text=>Uint8Array.from(Buffer.from(text)).buffer;
const h=c=>c.repeat(64);

function read(packet,module){
  return module.parsePortraitReopenFile(encode(JSON.stringify(packet)+"\n"));
}

test("a private one-actor reopen file preserves exact lineage but never embeds source or a file path",async t=>{
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const api=await vite.ssrLoadModule("/src/spatial/storyPortraitReopen.ts");
  const selection={actor:"jale",room:"istasyon",job:"jale-deneme",storySha:h("a"),portraitSha:h("b"),
    options:["iris","kas"],body:{oyku:"not-exported-source",portre:"not-exported-portrait"}};
  const review={approval:"review-local-123",selection};
  const proof={manifest:h("c"),preview:h("d"),files:new Map([["karakter-jale.blend",h("e")]]),options:["iris","kas"]};
  const bytes=api.makePortraitReopenFile(review,proof);
  const text=Buffer.from(bytes).toString();
  const packet=api.parsePortraitReopenFile(bytes.buffer);
  assert.deepEqual(Object.keys(packet),["surum","tur","karakter","mekan","cikti_adi","oyku_izi","portre_izi",
    "secenekler","inceleme_kimligi","bildirim_izi","onizleme_izi","yerel_makbuz_izi"]);
  assert.ok(Object.isFrozen(packet));
  assert.ok(Object.isFrozen(packet.secenekler));
  assert.ok(bytes.length<api.PORTRAIT_REOPEN_MAX);
  assert.doesNotMatch(text,/not-exported|karakter-jale\.blend|disk|secret|authorization/iu);

  await t.test("actual file API obeys exact name, separate abort and read limits",async()=>{
    const signal=new AbortController().signal;
    const reopen=file=>api.inspectPortraitReopenFile(file,signal);
    assert.deepEqual(await reopen(new File([bytes],api.PORTRAIT_REOPEN_FILE)),packet);
    await assert.rejects(reopen(new File([bytes],"wrong.json")),/geçerli/u);
    let readCalled=false;
    await assert.rejects(reopen({name:api.PORTRAIT_REOPEN_FILE,size:api.PORTRAIT_REOPEN_MAX+1,
      arrayBuffer:async()=>{readCalled=true;return bytes.buffer;}}),/geçerli/u);
    assert.equal(readCalled,false);
    await assert.rejects(reopen({name:api.PORTRAIT_REOPEN_FILE,size:bytes.length+1,
      arrayBuffer:async()=>bytes.buffer}),/okuma sırasında değişti/u);
    const cancelled=new AbortController();
    const deferred=Promise.withResolvers();
    const active=api.inspectPortraitReopenFile({name:api.PORTRAIT_REOPEN_FILE,size:bytes.length,
      arrayBuffer:()=>deferred.promise},cancelled.signal);
    cancelled.abort();deferred.resolve(bytes.buffer);
    await assert.rejects(active,/dosya seçimi bırakıldı/u);
  });

  await t.test("manual input, ambiguous JSON and unsafe identifiers cannot become a packet",()=>{
    for(const broken of [
      {...packet,surum:2},{...packet,tur:"makbuz"},{...packet,incelenen_oyku:"gizli içerik"},
      {...packet,karakter:"../jale"},{...packet,mekan:"oda\\koridor"},{...packet,cikti_adi:"com1"},
      {...packet,inceleme_kimligi:"///"},{...packet,inceleme_kimligi:"---"},{...packet,inceleme_kimligi:"id\n"},
      {...packet,oyku_izi:h("X")},{...packet,onizleme_izi:h("D")},{...packet,bildirim_izi:"123"},
      {...packet,yerel_makbuz_izi:{}},{...packet,secenekler:["kas","iris"]},
      {...packet,secenekler:["iris","iris"]},{...packet,secenekler:["unknown"]},{...packet,secenekler:0},
    ])assert.throws(()=>read(broken,api),/geçerli/u);
    for(const malformed of [
      "\uFEFF"+text,text+"\n",text.trimEnd(),text.replace('"surum":1','"surum":1,"surum":1'),
      text.replace('"cikti_adi":"jale-deneme"','"cikti_adi": "jale-deneme"'),
    ])assert.throws(()=>api.parsePortraitReopenFile(encode(malformed)),/geçerli/u);
    assert.throws(()=>api.parsePortraitReopenFile(Uint8Array.from([0xc3,0x28]).buffer),/geçerli/u);
  });

  await t.test("one actor, source bytes, exact room and output, canonical empty versus legacy",()=>{
    assert.equal(api.matchesPortraitReopenSelection(packet,selection),true);
    for(const drift of [{actor:"ipek"},{room:"durak"},{job:"another"},
      {storySha:h("f")},{portraitSha:h("f")},{options:["kas","iris"]},{options:undefined},{options:[]},
      {expectedPreview:h("e")}])
      assert.equal(api.matchesPortraitReopenSelection(packet,{...selection,...drift}),false);
    const legacy={...selection,options:undefined};
    const plainProof={...proof,options:undefined};
    const old=api.parsePortraitReopenFile(api.makePortraitReopenFile({...review,selection:legacy},plainProof).buffer);
    const empty={...selection,options:[]};
    const emptyProof={...proof,options:[]};
    const modern=api.parsePortraitReopenFile(api.makePortraitReopenFile({...review,selection:empty},emptyProof).buffer);
    assert.equal(old.secenekler,null);
    assert.deepEqual(modern.secenekler,[]);
    assert.equal(api.matchesPortraitReopenSelection(old,empty),false);
    assert.equal(api.matchesPortraitReopenSelection(modern,legacy),false);
  });

  await t.test("an exact online receipt must still match file, review pin and native preview",()=>{
    assert.equal(api.matchesPortraitReopenProof(packet,review,proof),true);
    assert.equal(api.matchesPortraitReopenProof(packet,{...review,approval:"other-review"},proof),false);
    for(const drift of [{manifest:h("f")},{preview:h("f")},{receiptDigest:h("f")},{options:[]}])
      assert.equal(api.matchesPortraitReopenProof(packet,review,{...proof,...drift}),false);
    const pinnedReview={...review,selection:{...selection,expectedPreview:h("d")}};
    const pinnedProof={...proof,receiptDigest:h("e")};
    const pinned=api.parsePortraitReopenFile(api.makePortraitReopenFile(pinnedReview,pinnedProof).buffer);
    assert.equal(api.matchesPortraitReopenProof(pinned,pinnedReview,pinnedProof),true);
    assert.equal(api.matchesPortraitReopenProof(pinned,pinnedReview,proof),false);
    assert.throws(()=>api.makePortraitReopenFile(pinnedReview,{...pinnedProof,preview:h("f")}),/geçerli/u);
    assert.throws(()=>api.makePortraitReopenFile(review,{...proof,options:undefined}),/geçerli/u);
  });
});

test("reopen export readiness means exactly one complete observation, not historical rows",async t=>{
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const {completePortraitCopyObservation}=await vite.ssrLoadModule("/src/spatial/storyPortraitProduction.ts");
  const files=new Map([["manifest.json",h("a")],["karakter-jale.blend",h("b")],["karakter-jale.glb",h("c")],
    ["mekan-istasyon.blend",h("d")],["mekan-istasyon.glb",h("e")]]);
  const proof={files};
  const rows=[...files.keys()].map(name=>({name,state:"aynı"}));
  assert.equal(completePortraitCopyObservation(proof,rows),true);
  assert.equal(completePortraitCopyObservation(proof,rows.slice(0,2)),false);
  assert.equal(completePortraitCopyObservation(proof,[...rows.slice(0,-1),rows[0]]),false);
  assert.equal(completePortraitCopyObservation(proof,[...rows.slice(0,-1),{name:"yabanci.glb",state:"aynı"}]),false);
  for(const state of ["seçilmedi","farklı"])
    assert.equal(completePortraitCopyObservation(proof,[...rows.slice(0,-1),{...rows.at(-1),state}]),false);
  assert.equal(completePortraitCopyObservation({files:new Map()},[]),false);
});
