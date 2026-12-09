import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "vite";
let server,exportLedgerDecor,validLedgerRouteStamp;
test.before(async()=>{
  server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  ({exportLedgerDecor,validLedgerRouteStamp}=await server.ssrLoadModule("/src/spatial/storyProjectLedgerDecor.ts"));
});
test.after(async()=>await server?.close());

const workspace="a".repeat(64), sha="e".repeat(64);
const slots=Object.freeze(Array.from({length:8},(_,i)=>Object.freeze({
  key:`1:yer-${i+1}:1`,paket:1,mekan:`yer-${i+1}`,gozlem:1,name:`Defter ${i+1}`,
  place:`Yer ${i+1}`,x:"0",depth:"145",
})));
const basis=Object.freeze({sha,workspace,version:7,slots});
const choice=(i,angle="55",finish="ceviz")=>({key:slots[i].key,angle,finish});

test("decor bytes bind exact route, original workspace and selected actual ordinal in selection order", async()=>{
  const result=await exportLedgerDecor(basis,[choice(5,"80","mese"),choice(2,"35","petrol")]);
  assert.equal(new TextDecoder().decode(result.bytes),JSON.stringify({surum:1,calisma_sha256:workspace,rota_sha256:sha,
    defterler:[{paket:1,mekan:"yer-6",gozlem:1,kapak_derece:80,kaplama:"mese"},
      {paket:1,mekan:"yer-3",gozlem:1,kapak_derece:35,kaplama:"petrol"}]})+"\n");
  assert.equal(createHash("sha256").update(result.bytes).digest("hex"),result.sha);
  assert.deepEqual(result.rows.map(row=>row.slot),[slots[5],slots[2]]);
});

test("bounded slots, angles and finishes cannot be broadened by text input or additional entries",async()=>{
  for(const rows of [[],[choice(0),choice(0)],slots.slice(0,7).map((_,i)=>choice(i)),
    [{key:"1:yabanci:1",angle:"55",finish:"mese"}],
    ...["34","81","35.0","5e1"," 55","55\n","５５"].map(angle=>[choice(0,angle)]),
    ...["siyah","__proto__","../petrol"].map(finish=>[choice(0,"55",finish)])])await assert.rejects(exportLedgerDecor(basis,rows));
  await assert.rejects(exportLedgerDecor({...basis,workspace:"b".repeat(63)},[choice(0)]));
  assert.equal(validLedgerRouteStamp(sha+" "),true);
  assert.equal(validLedgerRouteStamp(sha.toUpperCase()),false);
});

test("a change in approved route, finish or selected ordering changes the reviewed decor stamp",async()=>{
  const prior=await exportLedgerDecor(basis,[choice(0),choice(1)]);
  for(const [next,rows] of [[{...basis,sha:"c".repeat(64)},[choice(0),choice(1)]],
    [basis,[choice(0,"60"),choice(1)]],[basis,[choice(1),choice(0)]]]) {
    assert.notEqual((await exportLedgerDecor(next,rows)).sha,prior.sha);
  }
  assert.equal((await exportLedgerDecor(basis,[choice(0),choice(1)])).sha,prior.sha);
});
