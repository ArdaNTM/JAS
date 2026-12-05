import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { quarantineReviewStages } from "../src/components/quarantineReviewStages.ts";

test("source match changes only the source observation; suggested tests and Owner stays pending", () => {
  const cases = ["not-checked", "checking", "match", "mismatch", "unavailable"];
  const stages = cases.map(value => quarantineReviewStages(value, 3));
  assert.deepEqual(stages[0].map(stage => stage.id), ["proposal", "source", "tests", "owner"]);
  assert.equal(new Set(stages.map(view => view[1].detail)).size, cases.length);
  assert.match(stages[2][1].detail, /eşleşti/);
  assert.match(stages[2][2].detail, /3 test önerildi.*bu panelde yok/);
  assert.match(stages[2][3].detail, /Bekliyor/);
  for (const view of stages) assert.deepEqual(view.slice(2), stages[0].slice(2));
});

test("HUD renders only scoped quarantine stages, clearing local evidence on close and changing file", () => {
  const path = name => new URL("../src/components/" + name, import.meta.url);
  const review = readFileSync(path("EvolutionReviewPanel.tsx"), "utf8");
  const check = readFileSync(path("LocalSourceDigestCheck.tsx"), "utf8");
  assert.match(review, /evidenceAvailable && quarantineEvidence\(\[draft\]\).drafts.length === 1/);
  assert.match(review, /proposedTests=\{draft.test_count\}/);
  assert.match(check, /setComparison\(match\)/);
  assert.match(check, /current === operation.current/);
  assert.equal((check.match(/setComparison\("not-checked"\)/g) ?? []).length, 2);
  assert.match(check, /role="status"\>\{stage.detail\}/);
});
