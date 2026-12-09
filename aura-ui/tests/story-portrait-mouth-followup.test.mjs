import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { asFile, sha } from "./fixtures/portrait-sheet-files.mjs";

const trace=value=>value.repeat(64), emit=value=>Buffer.from(JSON.stringify(value)+"\n");
const origin=side=>({rgb:trace(side?"a":"b"),mouth:trace(side?"c":"d"),pair:trace(side?"e":"f")});
const frames=side=>["dinlen","a","e","m"].map((pose,i)=>({pose,before:trace(String(i)),after:trace(String(i+5))+Number(side)}));
const focus=[43,54,181,118],pixel=[25,33],full=[68,87], actor="ipek";
const sameBase=[2,0,0],oldPose=[255,0,0];
const card=(side,pose="e",location=pixel,topic="malzeme")=>({id:1,pose,topic,focus:location,
  frame:[focus[0]+location[0],focus[1]+location[1]],asset:{sha256:trace(side?"5":"6")}});
function side(current,{start=sameBase, pose="e",location=pixel,topic="malzeme"}={}) {
  const marker=card(current,pose,location,topic);
  function sample() {
    const proposed=current?[81,12,0]:[18,12,0];
    const proposedNeutral=current?[0,0,0]:[255,0,0];
    const shots={"once-notr":start,"once-bicim":oldPose,"sonra-notr":proposedNeutral,"sonra-bicim":proposed};
    const raw=Math.max(...proposed.map((value,i)=>Math.abs(value-oldPose[i])));
    const relative=Math.max(...proposed.map((value,i)=>Math.abs(value-oldPose[i]-(proposedNeutral[i]-start[i]))));
    return {shots,raw,relative};
  }
  return {docket:{manifestSha256:trace(current?"8":"9"),actor,focus,origin:origin(current),cards:[marker]},
    boards:[{card:marker,sample}],parent:{story:trace("7"),baseline:trace("0"),candidate:trace(current?"1":"2"),frames:frames(current)}};
}

async function setup(t) {
  const vite=await createServer({server:{middlewareMode:true,ws:false},appType:"custom"});
  t.after(()=>vite.close());
  return vite.ssrLoadModule("/src/spatial/storyPortraitMouthFollowup.ts");
}

test("follow-up uses the same fixed before pixels and separates movement towards baseline from direct revision difference",async t=>{
  const mod=await setup(t);
  const old=side(false), next=side(true);
  const result=mod.buildMouthFollowup(old,next);
  const [sample]=result.isaretler;
  assert.deepEqual(sample.kare_xy,full);
  assert.deepEqual(sample.ham.merkez,{onceki_uzaklik:237,yeni_uzaklik:174,fark:-63,iki_aday_farki:63});
  assert.deepEqual(sample.notre_gore.merkez,{onceki_uzaklik:490,yeni_uzaklik:172,fark:-318,iki_aday_farki:318});
  assert.deepEqual(sample.notre_gore.odaga_uzaklik_degisimi,
    {piksel:81,yaklasan:81,uzaklasan:0,esige_gore_ayni:0,ortalama_degisimi_q:-318000,en_az:-318,en_cok:-318});
  assert.deepEqual(sample.notre_gore.iki_aday_dogrudan,{piksel:81,esik_ustu:81,tepe:318,yuzdelik95:318,ortalama_q:318000});
  const reverse=mod.buildMouthFollowup(next,old).isaretler[0].notre_gore;
  assert.equal(reverse.merkez.iki_aday_farki,318);
  assert.equal(reverse.odaga_uzaklik_degisimi.uzaklasan,81);
  assert.throws(()=>mod.buildMouthFollowup(old,side(true,{start:[1,0,0]})),/başlangıç pikselleri farklı/);
  assert.throws(()=>mod.buildMouthFollowup(old,side(true,{topic:"golge"})),/aynı biçim, etiket/);
  assert.throws(()=>mod.buildMouthFollowup(old,side(true,{location:[26,33]})),/aynı işaret konumlarını/);
  assert.throws(()=>mod.buildMouthFollowup(old,{...next,docket:{...next.docket,actor:"baska"}}),/aynı karakter/);
  assert.throws(()=>mod.buildMouthFollowup(old,{...next,parent:{...next.parent,story:trace("2")}}),/aynı karakter/);
  assert.throws(()=>mod.buildMouthFollowup(old,{...next,parent:{...next.parent,candidate:old.parent.candidate}}),/iki ayrı aday/);
  assert.throws(()=>mod.buildMouthFollowup(old,{...next,parent:{...next.parent,frames:next.parent.frames.slice(1)}}),/başlangıç karelerini/);
  assert.throws(()=>mod.buildMouthFollowup(old,{...next,boards:[]}),/PNG’si yeniden sayılmalı/);
});

test("exact native follow-up pin still requires every local independently measured source and field",async t=>{
  const mod=await setup(t);
  const proof=mod.buildMouthFollowup(side(false),side(true));
  const read=(doc,pin,name=mod.MOUTH_FOLLOWUP_NAME,active=()=>true)=>{
    const bytes=emit(doc);
    return mod.inspectMouthFollowupReport(asFile(name,bytes),pin??sha(bytes),proof,active);
  };
  assert.equal(await read(proof),sha(emit(proof)));
  await assert.rejects(read(proof,trace("a")),/tam izi/);
  await assert.rejects(read(proof,undefined,"agiz-izlem.html"),/Yalnız/);
  await assert.rejects(read(proof,undefined,undefined,()=>false),/kapatıldı/);
  for(const mutate of [
    doc=>doc.isaretler[0].ham.merkez.fark++,
    doc=>doc.isaretler[0].notre_gore.odaga_uzaklik_degisimi.en_az--,
    doc=>doc.isaretler[0].notre_gore.iki_aday_dogrudan.yuzdelik95--,
    doc=>doc.isaretler[0].onceki_levha_sha256=trace("c"),
    doc=>doc.onceki.aday_glb_sha256=trace("c"),
    doc=>doc.izinsiz=true,
  ]) {
    const doc=structuredClone(proof);mutate(doc);
    await assert.rejects(read(doc),/yeniden hesaplanan sonuçlarla/);
  }
  const reordered=Object.fromEntries(Object.entries(proof).reverse());
  assert.equal(await read(reordered),sha(emit(reordered)));
});
