import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "vite";
let server,api;
test.before(async()=>{
  server=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  api=await server.ssrLoadModule("/src/spatial/storyProjectLightingDecor.ts");
});
test.after(async()=>await server?.close());

const workspace="a".repeat(64), sha="e".repeat(64);
const slots=Object.freeze(Array.from({length:5},(_,i)=>Object.freeze({
  key:i===0?"1:yer-2:2":`1:yer-${i+1}:1`,paket:1,mekan:i===0?"yer-2":`yer-${i+1}`,
  gozlem:i===0?2:1,kind:"defter",name:`Defter ${i+1}`,place:`Yer ${i+1}`,x:"0",depth:"145",
})));
const basis=Object.freeze({sha,workspace,version:7,slots});
const change=(which,extra={})=>({...api.blankRoomLight(which),...extra});
const room=(index,...lights)=>({slot:slots[index].key,lights:lights.length?lights:[change(1)]});

test("exact supported light plan keeps the original workspace, route, slots and authored fixed position",async()=>{
  const result=await api.exportLightingDecor(basis,[room(0,change(1,{id:"arka",x:"-198",depth:"250",height:"245",range:"500",
    beforeColor:"#abcdef",beforePower:"12",afterColor:"#ffeedd",afterPower:"180"}))]);
  const native={surum:1,calisma_sha256:workspace,rota_sha256:sha,mekanlar:[{paket:1,mekan:"yer-2",gozlem:2,isiklar:[
    {id:"arka",x_cm:-198,derinlik_cm:250,yukseklik_cm:245,menzil_cm:500,once:{renk:"#abcdef",guc:12},sonra:{renk:"#ffeedd",guc:180}},
  ]}]};
  assert.equal(new TextDecoder().decode(result.bytes),JSON.stringify(native)+"\n");
  assert.equal(createHash("sha256").update(result.bytes).digest("hex"),result.sha);
});
test("no cosmetic no-op, bogus room, duplicate identity, crowded anchor or impossible extreme is accepted",async()=>{
  for(const input of [[],[room(0),room(1)],[room(0),room(2),room(3),room(4)],
    [{slot:"1:yabanci:1",lights:[change(1)]}],[room(0,change(1),change(1,{x:"100"}))],
    [room(0,change(1),change(2,{x:"-80"}))], [room(0,change(1),change(2),change(3))],
    ...[{id:"../arka"},{beforeColor:"#000000"},{beforeColor:"#FFFFEE"},{x:"-199"},{height:"220.1"},
      {depth:"109"},{range:"501"},{afterPower:"181"},{beforePower:"055"},
      {beforeColor:"#77a8ed",beforePower:"95"}].map(extra=>[room(0,change(1,extra))])]) {
    await assert.rejects(api.exportLightingDecor(basis,input));
  }
  const exact=[room(0,change(1,{x:"-20"}),change(2,{x:"40"}))];
  assert.equal((await api.exportLightingDecor(basis,exact)).rooms[0].lights.length,2);
});
test("editing phase, ordering, source or observation invalidates a prior light stamp",async()=>{
  const start=[room(0),room(2)];
  const old=await api.exportLightingDecor(basis,start);
  for(const [next,choices] of [[{...basis,sha:"c".repeat(64)},start],[basis,[...start].reverse()],[basis,[room(1),room(2)]],
    [basis,[room(0,change(1,{afterPower:"71"})),room(2)]]])assert.notEqual((await api.exportLightingDecor(next,choices)).sha,old.sha);
});
