import assert from "node:assert/strict";
import test from "node:test";
import { astralFocusScrollOffset, astralWorkspaceInsets } from "../src/components/astralWorkspaceVisibility.ts";

test("measured chrome stays sticky only when the workspace has room for focused controls",()=>{
  assert.deepEqual(astralWorkspaceInsets(510,54.2,45.1),{sticky:true,top:61,bottom:52});
  assert.deepEqual(astralWorkspaceInsets(300,78.2,89.4),{sticky:false,top:0,bottom:0});
  assert.deepEqual(astralWorkspaceInsets(227,40,45),{sticky:true,top:46,bottom:51});
  assert.deepEqual(astralWorkspaceInsets(226,40,45),{sticky:false,top:0,bottom:0});
  assert.deepEqual(astralWorkspaceInsets(NaN,40,45),{sticky:false,top:0,bottom:0});
});

test("focus scroll stays within the disclosure and avoids both occluding edges",()=>{
  assert.equal(astralFocusScrollOffset(110,155,100,200),0);
  assert.equal(astralFocusScrollOffset(85,130,100,200),-15);
  assert.equal(astralFocusScrollOffset(180,225,100,200),25);
  assert.equal(astralFocusScrollOffset(125,290,100,200),25,"oversized control's top is the best visible anchor");
  assert.equal(astralFocusScrollOffset(150,195,220,200),0);
});
