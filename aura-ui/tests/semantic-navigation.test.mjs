import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("semantic preview only exposes three explicit view navigation buttons", () => {
  const src = readFileSync(new URL("../src/components/SemanticIntentReview.tsx", import.meta.url), "utf8");
  assert.deepEqual([...src.matchAll(/onClick=\{\(\) => onNavigate\("([^"]+)"\)\}/g)].map(entry => entry[1]),
    ["system_status", "agenda", "scene_view"]);
  assert.match(src, /shown\?\.status === "advisory" && shown.intent === "scene_view" && sceneOpen/);
  assert.doesNotMatch(src, /executeDirective|createTask|localStorage|permissions/);
});
