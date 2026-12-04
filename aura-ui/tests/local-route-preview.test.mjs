import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { previewLocalRoute, routeExamples } from "../src/models/localRoutePreview.ts";
test("separates chat, code and vision and selects the ready specialist first", () => {
  for (const kind of ["chat","code","vision"]) {
    assert.equal(previewLocalRoute(routeExamples,kind).selected,"local-"+kind);
    assert.deepEqual(previewLocalRoute(routeExamples,kind),previewLocalRoute(routeExamples.slice(),kind));
  }
});
test("only a compatible ready generalist is an eligible fallback", () => {
  const local = routeExamples.map(c=>({...c,ready:c.role==="general"}));
  assert.equal(previewLocalRoute(local,"code").reason,"local-fallback");
  assert.equal(previewLocalRoute(local,"code").selected,"local-general");
  assert.equal(previewLocalRoute(local,"vision").selected,null);
  const remote = {id:"cloud-vision",role:"vision",scope:"cloud",capabilities:["vision"],ready:true};
  const result = previewLocalRoute([...local,remote],"vision");
  assert.equal(result.selected,null);
  assert.deepEqual(result.rejected.find(item=>item.id==="cloud-vision"),{id:"cloud-vision",reason:"not-local"});
});
test("ties are deterministic and malformed inventory fails closed", () => {
  const item = routeExamples[1];
  assert.equal(previewLocalRoute([{...item,id:"z-code"},item],"code").selected,item.id);
  assert.throws(() => previewLocalRoute([item,item],"code"));
  assert.throws(() => previewLocalRoute([{...item,id:"../../url"}],"code"));
  assert.throws(() => previewLocalRoute([], "other"));
});
test("HUD explicitly runs a local-example-only selection with no provider call", () => {
  const src = readFileSync(new URL("../src/components/LocalRoutePreview.tsx",import.meta.url),"utf8");
  assert.match(src,/onClick=\{\(\) => setResult\(previewLocalRoute/);
  assert.match(src,/Kurulu modelleri taramaz/);
  assert.doesNotMatch(src,/fetch\(|localStorage|ipcRenderer|XMLHttpRequest/);
});
