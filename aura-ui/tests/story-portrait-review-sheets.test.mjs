import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { asFile, makeSheet, paintPng, pngChunk, sha } from "./fixtures/portrait-sheet-files.mjs";

const source=await readFile(new URL("../../core/tests/fixtures/son-seferin-isigi.json",import.meta.url));
const story=Uint8Array.from(source).buffer;
const manifestName="aura-portre-inceleme.json";
const actor="ipek";
const {doc,files}=makeSheet(source,actor);
const named=(payload,name=manifestName)=>asFile(name,payload);
const fresh=()=>structuredClone(doc);
const boot=async t=>{
  const server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>server.close());
  return server.ssrLoadModule("/src/spatial/storyPortraitReviewSheets.ts");
};

test("six ordered native views are joined to exact story bytes, chosen actor and explicitly approved digest", async t=>{
  const api=await boot(t);
  const bytes=files.get(manifestName), picked=named(bytes);
  const approve=sha(bytes);
  const result=await api.inspectPortraitSheet(picked,approve,story,actor);
  assert.equal(result.views.length,6);
  assert.equal(result.contact.width,1008);
  assert.equal(result.storySha256,sha(source));
  assert.equal(result.manifestSha256,approve);
  assert.equal(result.glbSha256,doc.kaynak.glb_sha256);
  assert.deepEqual(result.views.map(x=>[x.id,x.fileName]),doc.kareler.map(x=>[x.kimlik,x.dosya]));
  for(const hash of ["", "0".repeat(64),approve.slice(1),approve.toUpperCase()]){
    await assert.rejects(api.inspectPortraitSheet(picked,hash,story,actor),/teslim izi/);
  }
  await assert.rejects(api.inspectPortraitSheet(picked,approve,story,"jale"),/seçili öykü ve karakterle/);
  await assert.rejects(api.inspectPortraitSheet(picked,approve,story,"yok"),/ait bir karakter seç/);
  const changed=Uint8Array.from(Buffer.concat([source,Buffer.from(" ")])).buffer;
  await assert.rejects(api.inspectPortraitSheet(picked,approve,changed,actor),/seçili öykü ve karakterle/);
  await assert.rejects(api.inspectPortraitSheet(named(bytes,"portre-inceleme.html"),approve,story,actor),/Yalnız aura-portre-inceleme/);
  const tooBig={name:manifestName,size:32_769,arrayBuffer:()=>assert.fail("oversized reads are forbidden")};
  await assert.rejects(api.inspectPortraitSheet(tooBig,approve,story,actor),/yerel sınırı/);
  const replaced={...picked,arrayBuffer:async()=>new ArrayBuffer(16)};
  await assert.rejects(api.inspectPortraitSheet(replaced,approve,story,actor),/okunurken/);
});

test("even a matching owner digest cannot approve unsafe records, paths, duplicates or resolution drift",async t=>{
  const api=await boot(t);
  const cases=[
    [x=>{x.betki=true;},/beklenmeyen/],
    [x=>{x.surum=2;},/desteklenmiyor/],
    [x=>{x.kaynak.yetki=true;},/beklenmeyen/],
    [x=>{x.kaynak.blend_sha256="X".repeat(64);},/geçersiz bir dosya izi/],
    [x=>{x.kareler[0].dosya="../01-on.png";},/Kare adı/],
    [x=>{x.kareler[0].genislik=16000;},/çözünürlüğü/],
    [x=>{x.kareler[0].bayt=8_000_001;},/boyutu/],
    [x=>{x.kareler[0].bayt=15;},/boyutu/],
    [x=>{x.kareler.pop();},/Altı sabit/],
    [x=>{[x.kareler[0],x.kareler[1]]=[x.kareler[1],x.kareler[0]];},/sırası/],
    [x=>{x.levha.dosya="https://invalid.example/";},/Kare adı/],
    [x=>{x.indeks.dosya="başka.html";},/Yerel dizin kaydı/],
  ];
  for (const [invalid,error] of cases){
    const mutated=fresh();
    invalid(mutated);
    const raw=Buffer.from(JSON.stringify(mutated));
    await assert.rejects(api.inspectPortraitSheet(named(raw),sha(raw),story,actor),error);
  }
  const repeated=Buffer.from(JSON.stringify(doc).replace('"surum":1','"surum":1,"\\u0073urum":1'));
  await assert.rejects(api.inspectPortraitSheet(named(repeated),sha(repeated),story,actor),/yinelenen/);
});

test("a chosen still PNG must match name, bounded packed format, dimensions and exact approved bytes",async t=>{
  const api=await boot(t);
  const manifest=files.get(manifestName);
  const proof=await api.inspectPortraitSheet(named(manifest),sha(manifest),story,actor);
  const view=proof.views[0], approved=files.get(view.fileName);
  const blob=await api.inspectPortraitSheetPng(named(approved,view.fileName),view);
  assert.equal(blob.type,"image/png");
  assert.equal(blob.size,approved.byteLength);
  await assert.rejects(api.inspectPortraitSheetPng(named(approved,"same-bytes-renamed.png"),view),/Yalnız 01-on.png/);
  const another=files.get(proof.views[1].fileName);
  await assert.rejects(api.inspectPortraitSheetPng(named(another,view.fileName),view),/boyutu|izi/);
  const edited=Buffer.from(approved);
  // Change a CRC octet while preserving the container header, resolution, and size.
  edited[edited.length-1]^=1;
  await assert.rejects(api.inspectPortraitSheetPng(named(edited,view.fileName),view),/izi onaylı kareyle/);
  for(const invalid of [
    paintPng(321,320,[1,2,3]),
    paintPng(320,320,[1,2,3],[pngChunk("acTL",Buffer.alloc(8))]),
    paintPng(320,320,[1,2,3],[pngChunk("sHEX") ,pngChunk("BADX")]),
    Buffer.concat([approved,Buffer.from("trailing")]),
    approved.subarray(0,-12),
  ]){
    const fabricated={...view,bytes:invalid.byteLength,sha256:sha(invalid)};
    await assert.rejects(api.inspectPortraitSheetPng(named(invalid,view.fileName),fabricated),/çözünürlükte geçerli bir durağan PNG/);
  }
  const contact=files.get(proof.contact.fileName);
  const wide=await api.inspectPortraitSheetPng(named(contact,proof.contact.fileName),proof.contact);
  assert.equal(wide.size,contact.byteLength);
});
