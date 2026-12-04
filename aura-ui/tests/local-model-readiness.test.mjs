import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseLocalModelReadiness } from "../src/models/localModelReadiness.ts";

test("keeps the fixed model role states only, and rejects fabricated readiness combinations", () => {
  const valid = {status:"checked", roles:{chat:"installed", code:"unconfigured", vision:"missing"}};
  assert.deepEqual(parseLocalModelReadiness({...valid, endpoint:"private"}), valid);
  assert.throws(() => parseLocalModelReadiness({...valid, status:"disabled"}));
  assert.throws(() => parseLocalModelReadiness({...valid, roles:{...valid.roles, vision:"downloaded"}}));
});

test("HUD explicitly checks configured local models without automatically invoking one", () => {
  const ui = readFileSync(new URL("../src/components/LocalModelReadiness.tsx", import.meta.url), "utf8");
  const api = readFileSync(new URL("../src/api/client.ts", import.meta.url), "utf8");
  assert.match(ui, /onClick=\{\(\) => void check\(\)\}/);
  assert.match(ui, /request.current\?\.abort\(\)/);
  assert.match(api, /request\("\/api\/runtime\/local-model-readiness", \{ cache: "no-store", redirect: "error", signal \}\)/);
  assert.doesNotMatch(ui, /fetch\(|localStorage|executeDirective/);
});
