import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canRestoreCaptureFocus } from "../src/components/astralCaptureReturnFocus.ts";

const bounds = { left:20, top:35, width:320, height:550 };
const element = overrides => ({
  isConnected:true, matches:() => false, closest:() => null,
  getClientRects:() => [1],
  getBoundingClientRect:() => ({ left:30, top:45, right:110, bottom:90, width:80, height:45 }),
  ...overrides,
});

test("capture stop returns only to a still-visible enabled element outside modal or hidden surfaces", () => {
  assert.equal(canRestoreCaptureFocus(element(), bounds), true);
  assert.equal(canRestoreCaptureFocus(null, bounds), false);
  assert.equal(canRestoreCaptureFocus(element({ isConnected:false }), bounds), false);
  assert.equal(canRestoreCaptureFocus(element({ matches:() => true }), bounds), false);
  assert.equal(canRestoreCaptureFocus(element({ closest:() => ({}) }), bounds), false);
  assert.equal(canRestoreCaptureFocus(element({ getClientRects:() => [] }), bounds), false);
  assert.equal(canRestoreCaptureFocus(element(), { ...bounds, left:300 }), false);
  assert.equal(canRestoreCaptureFocus(element(), { ...bounds, top:200 }), false);
});

test("capture focus may return inside its own active modal, never behind it", () => {
  const host={};
  const owned=element({closest:selector=>selector==="dialog"?host:null});
  const elsewhere=element({closest:selector=>selector==="dialog"?{}:null});
  assert.equal(canRestoreCaptureFocus(owned,bounds,host),true);
  assert.equal(canRestoreCaptureFocus(owned,bounds),false);
  assert.equal(canRestoreCaptureFocus(elsewhere,bounds,host),false);
  assert.equal(canRestoreCaptureFocus(element(),bounds,host),false);
});

test("only deliberate stop may return focus; device stop remains first and does not open a surface", () => {
  const source = readFileSync(new URL("../src/components/AstralCaptureStop.tsx", import.meta.url), "utf8");
  const handler = source.slice(source.indexOf("  function stop("), source.indexOf("  return <span"));
  assert.match(handler, /event\.isTrusted && where\.activeElement === event\.currentTarget && host === modal/);
  assert.match(handler, /onStop\(\);[\s\S]*canRestoreCaptureFocus\(source, bounds, host\)/);
  assert.doesNotMatch(handler, /openComposer|requestSubmit|showModal|\.click\(/);
});
