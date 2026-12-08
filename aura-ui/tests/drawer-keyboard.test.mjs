import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { drawerTabIndex } from "../src/components/drawerTabKey.ts";

test("drawer arrows wrap and Home/End reach the first/last tab", () => {
  assert.deepEqual([
    drawerTabIndex("ArrowLeft", 0, 8), drawerTabIndex("ArrowRight", 7, 8),
    drawerTabIndex("ArrowRight", 3, 8), drawerTabIndex("Home", 3, 8),
    drawerTabIndex("End", 3, 8),
  ], [7, 0, 4, 0, 7]);
  for (const key of ["Tab", "Enter", " ", "Escape", "ArrowDown"])
    assert.equal(drawerTabIndex(key, 3, 8), null);
  assert.equal(drawerTabIndex("Home", 0, 0), null);
});

test("HUD drawer supports manual activation and exposes its selected panel", () => {
  const read = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  const drawer = read("components/SystemDrawer.tsx");
  assert.match(read("App.tsx"), /<SystemDrawer open={drawer} captureStop={drawer \? captureStop : null} startSection={drawerSection} onClose={closeDrawer}/);
  assert.match(drawer, /role="tablist"/);
  assert.match(drawer, /role="tab".*id={"aura-drawer-tab-" \+ id}/);
  assert.match(drawer, /tabIndex={roving === id \? 0 : -1} aria-selected={section === id}/);
  assert.match(drawer, /aria-controls={"aura-drawer-section-" \+ id}/);
  assert.match(drawer, /role="tabpanel"\s+aria-labelledby={"aura-drawer-tab-" \+ id} tabIndex={0}/);
  assert.match(drawer, /setSection\(startSection\);\s+setRoving\(startSection\);\s+tabButtons.current\[startSection\]\?\.focus\(\)/);
  assert.match(drawer, /onClick={\(\) => {\s*if \(section === "image" && id !== "image"\) onLeaveImage\?\.\(\);\s*setSection\(id\); setRoving\(id\);\s*}}/);
  const keyHandler = drawer.split("onKeyDown={event => {")[1]?.split("}}>{label}")[0];
  assert.ok(keyHandler);
  assert.match(keyHandler, /setRoving\(nextId\);\s+tabButtons.current\[nextId\]\?\.focus\(\);/);
  assert.doesNotMatch(keyHandler, /setSection/);
  assert.match(drawer, /onCancel={event => { event.preventDefault\(\); onClose\(\); }}/);
});
