import test from "node:test";
import assert from "node:assert/strict";
import {
  appearanceReviewIdentity,appearanceSignalGroups,appearanceSignalModes,appearanceSignalNeighbor,
  appearanceSignalMarks,toggleAppearanceSignalMark,appearanceSignalGroupSummary,
} from "../src/components/astralAppearanceSignalGuideState.ts";
import {astralSignals} from "../src/components/astralSignals.ts";

const current={appearance:"astral",shape:"armor",motion:"flow"};
const draft={appearance:"oled",shape:"horizon",motion:"focus"};
const policy={systemReduced:false,fixed:false,forcedColors:false};

test("the guide covers exactly the production signals in semantic groups",()=>{
  assert.equal(appearanceSignalModes.length,new Set(appearanceSignalModes).size);
  assert.deepEqual([...appearanceSignalModes].sort(),Object.keys(astralSignals).sort());
  assert.deepEqual(appearanceSignalGroups.map(x=>x.modes.length),[4,5,5]);
  assert.equal(appearanceSignalNeighbor("checking",-1),null);
  assert.equal(appearanceSignalNeighbor("error",1),null);
  assert.equal(appearanceSignalNeighbor("idle",1),"arming");
  assert.equal(appearanceSignalNeighbor("arming",-1),"idle");
});

test("marking is immutable and scoped to the current pair and accessibility policy",()=>{
  const base=appearanceReviewIdentity(current,draft,policy);
  const identities=[
    base,
    appearanceReviewIdentity(current,draft,{...policy,systemReduced:true}),
    appearanceReviewIdentity(current,draft,{...policy,forcedColors:true}),
    appearanceReviewIdentity(current,draft,{...policy,fixed:true}),
    appearanceReviewIdentity(current,{...draft,motion:"still"},policy),
    appearanceReviewIdentity(current,{...draft,shape:"armor"},policy),
    appearanceReviewIdentity(current,{...draft,appearance:"clear"},policy),
  ];
  assert.equal(new Set(identities).size,identities.length);
  const empty=new Map();
  const marked=toggleAppearanceSignalMark(empty,base,"wake");
  for(const identity of identities.slice(1))assert.equal(appearanceSignalMarks(marked,identity).size,0);
  assert.deepEqual([...appearanceSignalMarks(marked,base)],["wake"]);
  assert.equal(empty.size,0);
  const undone=toggleAppearanceSignalMark(marked,base,"wake");
  assert.equal(undone.size,0);
  assert.equal(marked.size,1);
});

test("coverage reports exactly the remaining states and no device or inference result",()=>{
  const summary=appearanceSignalGroupSummary(new Set(["wake","idle","responding"]));
  assert.deepEqual(summary.map(group=>[group.count,group.total]),[[1,4],[1,5],[1,5]]);
  assert.ok(!summary[1].remaining.includes(astralSignals.wake.label));
  assert.ok(summary[1].remaining.includes(astralSignals.arming.label));
  assert.ok(appearanceSignalGroupSummary(new Set(appearanceSignalModes)).every(group=>group.remaining.length===0));
});
