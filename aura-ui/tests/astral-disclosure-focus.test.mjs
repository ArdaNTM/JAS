import test from "node:test";
import assert from "node:assert/strict";
import { astralFocusOutsideAxis, restoreAstralDisclosureFocus } from "../src/components/astralDisclosureFocus.ts";

test("partly or fully clipped triggers move, while small rounding and wide readable centers do not",()=>{
  const a={start:0,length:165.95};
  assert.equal(astralFocusOutsideAxis(211.22,376,a),true);
  assert.equal(astralFocusOutsideAxis(17,148.95,a),false);
  assert.equal(astralFocusOutsideAxis(0,166.25,a),false);
  assert.equal(astralFocusOutsideAxis(120,180,a),true);
  assert.equal(astralFocusOutsideAxis(-40,180,a),false);
  assert.equal(astralFocusOutsideAxis(180,420,a),true);
});

test("focus does not pan a visible origin and does not manipulate hidden or inactive targets",()=>{
  const operations=[];
  const doc={defaultView:{visualViewport:{offsetLeft:0,offsetTop:0,width:166,height:320}},activeElement:null};
  const source={
    isConnected:true,ownerDocument:doc,matches:()=>false,closest:()=>null,getClientRects:()=>[1],
    getBoundingClientRect:()=>({left:211,right:376,top:15,bottom:59,width:165,height:44}),
    focus(options){ doc.activeElement=this; operations.push(["focus",options]); },
    scrollIntoView(options){ operations.push(["scroll",options]); },
  };
  restoreAstralDisclosureFocus(source);
  assert.deepEqual(operations,[["focus",{preventScroll:true}],["scroll",{block:"nearest",inline:"nearest",behavior:"instant"}]]);
  operations.length=0;
  doc.defaultView.visualViewport.offsetLeft=210;
  restoreAstralDisclosureFocus(source);
  assert.deepEqual(operations,[["focus",{preventScroll:true}]]);
  operations.length=0;
  restoreAstralDisclosureFocus({...source,closest:()=>({})});
  restoreAstralDisclosureFocus({...source,isConnected:false});
  assert.deepEqual(operations,[]);
  restoreAstralDisclosureFocus({...source,focus(options){ operations.push(["focus",options]); }});
  assert.deepEqual(operations,[["focus",{preventScroll:true}]],"a held modal refusing focus must not trigger scroll");
});

test("writer can center only clipped axes after collapse without panning a visible trigger", () => {
  const visualViewport = { offsetLeft: 208, offsetTop: 168, width: 241.7, height: 136.17 };
  const doc = { defaultView: { visualViewport }, activeElement: null };
  const operations = [];
  const arrow = {
    isConnected: true, ownerDocument: doc, matches: () => false, closest: () => null, getClientRects: () => [1],
    getBoundingClientRect: () => ({ left: 208.17, right: 359.81, top: 262, bottom: 306, width: 151.64, height: 44 }),
    focus() { doc.activeElement = this; },
    scrollIntoView(options) { operations.push(options); },
  };
  restoreAstralDisclosureFocus(arrow, "center-clipped");
  assert.deepEqual(operations, [{ block: "center", inline: "nearest", behavior: "instant" }]);
  operations.length = 0;
  visualViewport.offsetTop = 184;
  restoreAstralDisclosureFocus(arrow, "center-clipped");
  assert.deepEqual(operations, []);
});
