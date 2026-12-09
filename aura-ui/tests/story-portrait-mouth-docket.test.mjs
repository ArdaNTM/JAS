import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { asFile, sha } from "./fixtures/portrait-sheet-files.mjs";
import { docketPng, pngChunk } from "./fixtures/portrait-docket-png.mjs";
const emit=value=>Buffer.from(JSON.stringify(value)+"\n");
const alive=()=>true;
const kind=["once-notr","sonra-notr","once-bicim","sonra-bicim"];
const colors=[[0,0,0],[255,0,0],[255,212,1],[0,212,1]];
const point=(x,y)=>(x>=9&&x<11||y>=9&&y<11)?[20,29,39]:colors[(x>=11?1:0)+(y>=11?2:0)];
const board=docketPng(point);
const act="ipek", expected=[25,33];
const rgb="1".repeat(64), mouth="2".repeat(64), pair="3".repeat(64);
const asset=(file=board)=>({dosya:"01-isaret.png",bayt:file.length,sha256:sha(file)});
const sameMetric=(code=0)=>({piksel:81,esik_ustu:code>=8?81:0,tepe:code,yuzdelik95:code,ortalama_q:code*1000});
const center=()=>({rgb:Object.fromEntries(kind.map((name,i)=>[name,colors[i]])),ham:255,notre_gore:510});
const blankReport=(png=board)=>({
  surum:1,profil:"ortak-kadraj-agiz-isaretleri-1",karakter:act,kaynak:{rgb_sha256:rgb,agiz_sha256:mouth,cift_sha256:pair},
  secim_dosya_sha256:"7".repeat(64),
  secim_icerik_sha256:sha(emit({surum:1,karakter:act,rgb_sha256:rgb,isaretler:[{bicim:"e",konu:"malzeme",konum:expected}]})),
  kare_genislik:224,kare_yukseklik:172,odak:[43,54,181,118],yari_cap:4,kanal_esigi:8,
  isaretler:[{bicim:"e",konu:"malzeme",konum:expected.slice(),kare_xy:[68,87],
    kare_izleri:Object.fromEntries(kind.map((name,i)=>[name,String(i+4).repeat(64)])),
    merkez:center(),cevre:{ham:sameMetric(255),notre_gore:sameMetric(510)},levha:asset(png)}],
});
async function boot(t){
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  const module=await vite.ssrLoadModule("/src/spatial/storyPortraitMouthDocket.ts");
  function inspect(value,pin,name=module.MOUTH_DOCKET_NAME,active=alive) {
    const bytes=Buffer.isBuffer(value)?value:emit(value);
    return module.inspectMouthDocket(asFile(name,bytes),pin??sha(bytes),active);
  }
  return {module,inspect};
}

test("portable exact receipt can be reviewed without original scope but still binds normalized categories, focus and source fingerprints",async t=>{
  const {inspect}=await boot(t);
  const trusted=await inspect(blankReport());
  assert.equal(trusted.actor,act);
  assert.deepEqual(trusted.origin,{rgb,mouth,pair});
  assert.deepEqual(trusted.cards[0].focus,[25,33]);
  assert.deepEqual(trusted.cards[0].frame,[68,87]);
  assert.equal(trusted.cards[0].center.relative,510);
  await assert.rejects(inspect(blankReport(),"0".repeat(64)),/kayıtlı izle eşleşmiyor/);
  await assert.rejects(inspect(blankReport(),undefined,"agiz-isaretleri.html"),/Yalnız/);
  await assert.rejects(inspect(blankReport(),undefined,undefined,()=>false),/kapatıldı/);
  for(const [mutate,message] of [
    [r=>r.karakter="İpek",/biçimi desteklenmiyor/],
    [r=>r.kaynak.cift_sha256=rgb,/birbirinden farklı/],
    [r=>r.isaretler[0].konum=[3,33],/tam kare konumu uyuşmuyor/],
    [r=>r.isaretler[0].kare_xy=[67,87],/tam kare konumu uyuşmuyor/],
    [r=>r.odak=[3,54,181,118],/sınır dışında/],
    [r=>r.isaretler[0].konu="metin",/konusu desteklenmiyor/],
    [r=>r.isaretler[0].konu="genel",/sabit seçim içeriği/],
    [r=>r.isaretler[0].levha.dosya="../01-isaret.png",/sabit işaret PNG/],
    [r=>r.isaretler[0].levha.bayt++,/sınır dışında/],
    [r=>r.isaretler[0].merkez.notre_gore--,/kendi RGB/],
    [r=>r.isaretler[0].cevre.ham.piksel--,/sınır dışında/],
    [r=>r.isaretler[0].cevre.ham.esik_ustu=4,/eşik sayısıyla/],
    [r=>r.isaretler[0].bicim="dinlen",/aynı kaynak kareyi/],
    [r=>{r.isaretler.push(structuredClone(r.isaretler[0]));r.isaretler[1].levha.dosya="02-isaret.png";},/yinelenemez/],
    [r=>r.izinsiz=true,/biçimi geçersiz/],
  ]) {
    const report=blankReport();mutate(report);
    await assert.rejects(inspect(report),message);
  }
  const bytes=emit(blankReport()).toString().replace('"surum":1','"surum":1,"surum":1');
  await assert.rejects(inspect(Buffer.from(bytes)),/yinelenen bir alan/);
});

test("strict fixed PNG decodes only native stored RGB bytes and rejects metadata, alternative layout, filters, gutters and checksum alterations",async t=>{
  const {module}=await boot(t);
  const input=file=>Uint8Array.from(file).buffer;
  const valid=module.readCanonicalMouthDocketPng(input(board));
  for(const xy of [[0,0],[8,8],[4,4]]) {
    assert.equal(valid(...xy).raw,255);
    assert.equal(valid(...xy).relative,510);
    assert.deepEqual(valid(...xy).shots["once-bicim"],[255,212,1]);
  }
  for(const xy of [[-1,4],[9,0],[0,9],[.1,3],[NaN,3]]) assert.equal(valid(...xy),null);
  const crc=Buffer.from(board);crc[crc.length-1]^=1;
  const checksum=Buffer.from(board);checksum[checksum.length-17]^=1;
  const signature=Buffer.from(board);signature[0]=0;
  for(const bad of [
    docketPng(point,{rgb:6}),docketPng(point,{side:19}),docketPng(point,{filter:1}),
    docketPng(point,{extra:[pngChunk("tEXt",Buffer.from("NUL\0metadata"))]}),crc,checksum,signature,
    docketPng((x,y)=>x===9&&y===0?[0,0,0]:point(x,y)),
    Buffer.concat([board,Buffer.from("ignored tail")]),
  ])assert.throws(()=>module.readCanonicalMouthDocketPng(input(bad)),/kanonik RGB PNG/);
});

test("a separately repinned bogus PNG cannot pass independent center and 81-pixel recount or inactive read",async t=>{
  const {module,inspect}=await boot(t);
  const receipt=await inspect(blankReport());
  const verified=await module.inspectMouthDocketCard(asFile("01-isaret.png",board),receipt.cards[0],alive);
  assert.equal(verified.blob.size,1288);
  assert.equal(verified.sample(4,4).relative,510);
  const forged=docketPng((x,y)=>x===11+4&&y===11+4?[200,212,1]:point(x,y));
  const altered=await inspect(blankReport(forged));
  await assert.rejects(module.inspectMouthDocketCard(asFile("01-isaret.png",forged),altered.cards[0],alive),/merkez ve çevre/);
  await assert.rejects(module.inspectMouthDocketCard(asFile("01-isaret.png",board),altered.cards[0],alive),/tam izi/);
  await assert.rejects(module.inspectMouthDocketCard(asFile("01-isaret.png",board),receipt.cards[0],()=>false),/kapatıldı/);
  const known={name:"01-isaret.png",size:board.length,arrayBuffer:()=>{throw Error("picker read");}};
  const unknown={...known,name:"agiz-isaretleri.html"};
  assert.equal(module.selectMouthDocketCards(receipt,[unknown,known]).ignored,1);
  assert.equal(module.selectMouthDocketCards(receipt,[unknown]).missing.length,1);
  assert.throws(()=>module.selectMouthDocketCards(receipt,[known,known]),/birden çok/);
  assert.throws(()=>module.selectMouthDocketCards(receipt,Array(13).fill(unknown)),/en fazla 12/);
});
