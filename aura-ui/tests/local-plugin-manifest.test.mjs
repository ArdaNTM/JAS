import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { inspectLocalPluginManifest, PLUGIN_MANIFEST_LIMIT } from "../src/plugins/localPluginManifest.ts";
const encode = value => new TextEncoder().encode(JSON.stringify(value));
const base = {plugin_id:"example-test",version:"1.2.0",capabilities:["labels.read"],required_permissions:["ScreenControl","internet.search","custom.unknown"]};
test("prints bounded declarations and a fingerprint without interpreting ignored fields", async () => {
  const bytes = encode({...base,entrypoint:"not-retained"});
  const result = await inspectLocalPluginManifest(bytes);
  assert.equal(result.integrity,"fingerprint-only");
  assert.equal(result.sha256,createHash("sha256").update(bytes).digest("hex"));
  assert.deepEqual(result.permissions.map(item=>item.description),
    ["Sistem veya kod çalıştırma","Diğer veya tanınmayan kapsam","Ağ veya dış hizmet"]);
  assert.equal(result.ignored,1);
  assert.doesNotMatch(JSON.stringify(result),/not-retained/);
});
test("fails closed on malformed byte input or unknown declaration shapes", async () => {
  for (const bad of [new Uint8Array(PLUGIN_MANIFEST_LIMIT+1),Uint8Array.of(0xff),encode([]),
    encode({...base,required_permissions:{admin:true}}),encode({...base,required_permissions:["*"]}),
    encode({...base,capabilities:["x","x"]}),encode({...base,version:"https://url"}),encode({...base,capabilities:Array(33).fill("a")})]) {
    await assert.rejects(inspectLocalPluginManifest(bad));
  }
  assert.equal((await inspectLocalPluginManifest(encode({...base,required_permissions:undefined}))).permissions.length,0);
});
test("HUD makes its non-installing and non-signature behavior explicit", () => {
  const ui = readFileSync(new URL("../src/components/LocalPluginManifest.tsx",import.meta.url),"utf8");
  assert.match(ui,/yayıncı imzasını/);
  assert.match(ui,/eklentiyi kurmaz/);
  assert.doesNotMatch(ui,/fetch\(|localStorage|ipcRenderer|dangerouslySetInnerHTML/);
});
