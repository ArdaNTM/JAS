import assert from "node:assert/strict";
import test from "node:test";
import { astralAppearanceReview } from "../src/components/astralAppearanceReviewState.ts";

const initial=Object.freeze({appearance:"astral",shape:"armor",motion:"flow"});
const staged=Object.freeze({appearance:"oled",shape:"horizon",motion:"focus"});
const neutral=Object.freeze({systemReduced:false,forcedColors:false,fixed:false});

test("formal appearance review derives a stable ordered change list without modifying either selection",()=>{
  const results=astralAppearanceReview(initial,staged,neutral);
  assert.deepEqual(results.changes.map(x=>[x.id,x.before,x.after,x.changed]),[
    ["surface","Astral","Gece",true],
    ["shape","Zırh","Ufuk",true],
    ["motion","Akış","Odak",true],
  ]);
  assert.equal(results.changeCount,3);
  assert.equal(results.active.requested,"Akış");
  assert.equal(results.staged.effective.id,"focus");
});

test("none of the environment gates can lose a different staged movement preference",()=>{
  for(const key of ["systemReduced","forcedColors","fixed"]){
    const results=astralAppearanceReview(initial,{...initial,motion:"focus"},{...neutral,[key]:true});
    assert.equal(results.changeCount,1);
    assert.deepEqual(results.changes.filter(x=>x.changed).map(x=>x.id),["motion"]);
    assert.equal(results.active.effective.id,"still");
    assert.equal(results.staged.effective.id,"still");
    assert.equal(results.staged.requested,"Odak");
    assert.equal(results.staged.effective.differs,true);
    assert.ok(results.staged.effective.reasons.length>0);
  }
});

test("with no staged edit only a physical policy fact changes, never the dirty state",()=>{
  for(const policy of [neutral,{systemReduced:true,forcedColors:true,fixed:true}]){
    const results=astralAppearanceReview(initial,initial,policy);
    assert.equal(results.changeCount,0);
    assert.deepEqual(results.active,results.staged);
  }
});
