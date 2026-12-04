import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localResearchMatches, runLocalResearchDemo } from "../src/research/localParallelResearch.ts";
test("the two source tasks begin in parallel and combine in source order", async () => {
  const started = [], pending = new Map(), controller = new AbortController();
  const result = runLocalResearchDemo(" SES ",controller.signal,(source, query, signal) => {
    assert.equal(signal,controller.signal);
    started.push(source);
    return new Promise(resolve=>pending.set(source,()=>resolve(localResearchMatches(source, query))));
  });
  assert.deepEqual(started,["workshop","review"]);
  pending.get("review")();
  pending.get("workshop")();
  assert.deepEqual((await result).map(hit=>[hit.source,hit.line]),[["workshop",3],["review",2]]);
});
test("aborted and malformed requests yield no published result", async () => {
  const controller = new AbortController();
  let end = [];
  const promise = runLocalResearchDemo("ses",controller.signal,()=>new Promise(resolve=>end.push(resolve)));
  controller.abort();
  for (const resolve of end) resolve([]);
  await assert.rejects(promise,{name:"AbortError"});
  await assert.rejects(runLocalResearchDemo("x".repeat(65),new AbortController().signal,()=>assert.fail()));
  assert.throws(()=>localResearchMatches("external","ses"));
});
test("worker entry is fixed and cleanup terminates rather than leaving background work", () => {
  const ui = readFileSync(new URL("../src/components/LocalParallelResearch.tsx",import.meta.url),"utf8");
  const runner = readFileSync(new URL("../src/research/localResearch.worker.ts",import.meta.url),"utf8");
  assert.match(ui,/new Worker\(new URL\(/);
  assert.match(ui,/worker.terminate\(\)/);
  assert.match(ui,/type: "module"/);
  assert.doesNotMatch(ui + runner,/fetch\(|localStorage|ipcRenderer|XMLHttpRequest/);
});
