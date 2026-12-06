import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { releaseAcknowledgedHudDrag } from "../src/components/hudDragRelease.ts";

test("production HUD captures only a primary pointer on the stable root and clears on loss, cancellation or blur", () => {
  const renderer = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
  assert.match(renderer, /const host = dragRoot\.current, desktop = window\.auraDesktop;/);
  assert.match(renderer, /\|\| dragPointer\.current \|\| !e\.isPrimary \|\| e\.button !== 0\) return;/);
  assert.match(renderer, /host\.setPointerCapture\(e\.pointerId\)/);
  assert.match(renderer, /const control = e\.target instanceof Element \? e\.target\.closest\([\s\S]*?button, a\[href\], input, select, textarea, summary[^']*'[\s\S]*?\) : null;\s*if \(control && e\.currentTarget\.contains\(control\)\) return;[\s\S]*?host\.setPointerCapture/);
  assert.doesNotMatch(renderer, /e\.currentTarget\.setPointerCapture/);
  assert.match(renderer, /<div ref=\{dragRoot\}[^>]*onPointerUp=\{event => finishDrag\(event\.pointerId\)\}[^>]*onPointerCancel=\{event => finishDrag\(event\.pointerId\)\}[^>]*onLostPointerCapture=\{event => finishDrag\(event\.pointerId\)\}/);
  assert.match(renderer, /current\.pointerId !== pointerId\)\) return;/);
  assert.match(renderer, /window\.addEventListener\("blur", blur\)/);
  assert.match(renderer, /if \(!scene\?\.interactive\) finishDrag\(\);/);
  assert.match(renderer, /!started && dragPointer\.current === pending\) finishDrag\(pending\.pointerId, false\)/);
});

test("release before acknowledgement waits, and failed starts never send end", async () => {
  let acknowledge, calls = 0;
  const started = new Promise(resolve => { acknowledge = resolve; });
  const result = releaseAcknowledgedHudDrag(started, async () => { calls++; return true; });
  await Promise.resolve();
  assert.equal(calls, 0);
  acknowledge(true);
  await result;
  assert.equal(calls, 1);
  await releaseAcknowledgedHudDrag(Promise.resolve(false), () => assert.fail("failed start"));
  await releaseAcknowledgedHudDrag(Promise.reject(new Error("closed renderer")), () => assert.fail("rejected start"));
  const renderer = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
  assert.match(renderer, /current\.finishing = true;[\s\S]*?releaseAcknowledgedHudDrag\(current\.started,[\s\S]*?\.finally\(\(\) => \{\s*if \(dragPointer\.current === current\) dragPointer\.current = null;/);
});
