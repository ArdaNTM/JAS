import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compareDeviceInventories, inventoryExample } from "../src/devices/deviceInventoryPreview.ts";

test("groups reported devices and distinguishes additions, removals and changed groups", () => {
  const { groups, added, missing, moved } = compareDeviceInventories(inventoryExample.before,inventoryExample.after);
  assert.deepEqual(groups.map(group=>[group.group,group.devices.map(item=>item.id)]),
    [["wired",["desktop-a"]],["wireless",["tablet-a"]],["unassigned",["sensor-a"]]]);
  assert.equal(added[0].id,"tablet-a");
  assert.equal(missing[0].id,"display-a");
  assert.deepEqual([moved[0].id,moved[0].from,moved[0].to],["sensor-a","wireless","unassigned"]);
});
test("rejects duplicated, unsupported and oversized fixtures and ignores extra metadata", () => {
  const device = inventoryExample.before[0];
  assert.throws(()=>compareDeviceInventories([device,device],[]));
  assert.throws(()=>compareDeviceInventories([{...device,group:"unknown"}],[]));
  assert.throws(()=>compareDeviceInventories([],Array(25).fill(device)));
  assert.doesNotMatch(JSON.stringify(compareDeviceInventories([],[{...device,extra:"not retained"}])),/not retained/);
});
test("the HUD states no live connectivity and contains no network sinks", () => {
  const ui = readFileSync(new URL("../src/components/DeviceInventoryPreview.tsx",import.meta.url),"utf8");
  assert.match(ui,/ağ taramaz/);
  assert.match(ui,/Son listede yok/);
  assert.doesNotMatch(ui,/fetch\(|WebSocket|localStorage|ipcRenderer|<a[ >]/);
});
