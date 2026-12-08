"use strict";
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {execFileSync}=require("node:child_process");
const {resolve}=require("node:path");
const test=require("node:test");
const m=require("./motion.js");
const core=resolve(__dirname,"../..");
const fixture=name=>readFileSync(resolve(core,"tests/fixtures",name),"utf8");
const cast=m.castFrom(fixture("son-seferin-isigi.json"));
const gesture=()=>m.parseJSON(fixture("ipek-selamlama-hareketi.json"));

test("UI clip and axis bounds exactly match the Python production schema",()=>{
  const script="import json,sys; sys.path.insert(0,sys.argv[1]); from story_motion_plan import RANGES,CLIPS; print(json.dumps([RANGES,CLIPS]))";
  const [ranges,clips]=JSON.parse(execFileSync(process.env.PYTHON||"python",["-B","-c",script,resolve(core,"scripts")]));
  assert.deepEqual(Object.fromEntries(Object.entries(m.JOINTS).map(([k,entry])=>[k,entry.slice(1)])),ranges);
  assert.deepEqual(m.CLIPS,clips);
});

test("Existing plan round-trips; linear insertion preserves sampled curve",()=>{
  const plan=gesture(), frames=plan.kareler, midpoint=m.insertion(frames,14), joint="ustKol.L";
  assert.equal(midpoint,14);
  assert.deepEqual(m.sample(frames,joint,midpoint),[7,-6.5,106.5]);
  const key={kare:midpoint,kemikler:Object.fromEntries(Object.keys(frames[0].kemikler).map(b=>[b,m.sample(frames,b,midpoint)]))};
  const revised=m.validate({...plan,kareler:[...frames.slice(0,2),key,...frames.slice(2)]},cast);
  const a=frames.map(f=>f.kare), b=revised.kareler.map(f=>f.kare);
  assert.deepEqual(a,[1,10,18,27,43]); assert.deepEqual(b,[1,10,14,18,27,43]);
  for(let t=1;t<=43;t+=.25) {
    for(const [index,n] of m.sample(frames,joint,t).entries()) assert.ok(Math.abs(n-m.sample(revised.kareler,joint,t)[index])<1e-10);
  }
  assert.equal(m.insertion([{kare:1},{kare:2},{kare:3}],2),null);
});

test("Missing motion, foreign targets, unknown fields, forbidden joints, limits and duplicate keys are denied",()=>{
  assert.throws(()=>m.validate(m.blank("ipek"),cast),/hareketli/);
  assert.throws(()=>m.parseJSON('{"klip":0,"\\u006blip":1}'),/birden fazla/);
  assert.throws(()=>m.castFrom('{"characters":[{"id":"id","name":"Oyuncu"},{"id":"id","name":"Öteki"}]}'),/yinelenen/);
  for(const [mutate,error] of [
    [p=>p.karakter="baska",/karakter/],
    [p=>p.klip="yok",/klip/],
    [p=>p.yol="a.blend",/klip/],
    [p=>p.kareler[0].kare=2,/artmalı/],
    [p=>p.kareler[2].kemikler.foo=[0,0,0],/eklemleri/],
    [p=>p.kareler[3].kemikler["ustKol.L"][2]=156,/sınır/],
    [p=>p.kareler.at(-1).kemikler.bas[0]=1,/nötr/],
  ]) { const plan=gesture(); mutate(plan); assert.throws(()=>m.validate(plan,cast),error); }
});
