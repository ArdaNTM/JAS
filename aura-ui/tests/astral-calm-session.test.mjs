import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createAstralCalmSession, wantsStaticAstralCore } from "../src/components/astralCalmSession.ts";

test("static rings require both explicit session opt-in and operating-system recommendation", () => {
  const session = createAstralCalmSession();
  assert.equal(wantsStaticAstralCore(session.snapshot(), true), false);
  session.update("enable");
  assert.equal(wantsStaticAstralCore(session.snapshot(), false), false);
  assert.equal(wantsStaticAstralCore(session.snapshot(), true), true);
  session.update("pause");
  assert.equal(wantsStaticAstralCore(session.snapshot(), true), false);
  session.update("enable");
  assert.equal(wantsStaticAstralCore(session.snapshot(), true), true);
  session.update("reset");
  assert.equal(wantsStaticAstralCore(session.snapshot(), true), false);
  assert.equal(createAstralCalmSession().snapshot(), "system");
});

test("idempotent controls notify only on change and clean up subscribers", () => {
  const session = createAstralCalmSession();
  const snapshots = [];
  const unsubscribe = session.subscribe(() => snapshots.push(session.snapshot()));
  session.update("pause");
  session.update("enable");
  session.update("enable");
  session.update("pause");
  unsubscribe();
  session.update("reset");
  assert.deepEqual(snapshots, ["enabled", "paused"]);
  assert.equal(session.snapshot(), "system");
});

test("mounted widget stops reactive audio rendering, not audio itself", () => {
  const source = readFileSync(new URL("../src/components/AstralCore.tsx", import.meta.url), "utf8");
  const helper = readFileSync(new URL("../src/components/astralCalmSession.ts", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/components/astral-calm-session.css", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<AstralCore /);
  assert.match(source, /if \(staticAudio\) retireBands\(\)/);
  assert.match(source, /addEventListener\("change", sync\)/);
  assert.match(source, /removeEventListener\("change", sync\)/);
  assert.match(source, /className="crest-label" role="status"/);
  assert.doesNotMatch(source + helper, /(?:localStorage|sessionStorage|fetch\(|AudioContext|getUserMedia|dispatchEvent)/);
  assert.doesNotMatch(css, /:root|\bbody\b/);
});


test("the crest can hold still for this tab without overriding OS reduced motion", () => {
  const local = createAstralCalmSession();
  local.update("always");
  assert.equal(wantsStaticAstralCore(local.snapshot(), false), true);
  assert.equal(wantsStaticAstralCore(local.snapshot(), true), true);
  assert.equal(createAstralCalmSession().snapshot(), "system");
  local.update("reset");
  assert.equal(wantsStaticAstralCore(local.snapshot(), false), false);
  const component = readFileSync(new URL("../src/components/AstralCore.tsx", import.meta.url), "utf8");
  const appearance = readFileSync(new URL("../src/components/AstralAppearancePanel.tsx", import.meta.url), "utf8");
  const userControl = readFileSync(new URL("../src/components/AstralCalmControl.tsx", import.meta.url), "utf8");
  assert.match(component, /<AstralCalmControl fixed=\{calmSetting === "always"\}/);
  assert.match(appearance, /const fixed = calmSetting === "always"/);
  assert.match(appearance, /<AstralCalmControl fixed=\{fixed\}/);
  assert.match(userControl, /aria-pressed=\{fixed\}/);
  assert.match(userControl, /astralCalmSession.update\(fixed \? "reset" : "always"\)/);
  assert.doesNotMatch(userControl, /(?:localStorage|sessionStorage|fetch\(|AudioContext|getUserMedia|dispatchEvent)/);
  assert.match(component, /reduced\.matches \|\| input\.current\.presence\.staticOrbit/);
});
