import test from "node:test";
import assert from "node:assert/strict";
import { endpointStats, evaluateTrial, pairedOnly, evidenceCases } from "./browser/acoustic-endpoint-evidence-cases.mjs";

function trial(id, mode, samples, fault = false) {
  const fixture = { id, category: "syntetik", kind: "command", intendedEnd: 1530 };
  return evaluateTrial(fixture, mode, { packets: 35, finals: samples.map(endMs => ({ endMs })), fault, silent: true });
}

test("a seemingly fast split, missing final, and duplicate final never enter usable timing percentages", () => {
  const rows = [trial("1", "compact", [1200, 1800]), trial("2", "compact", []),
    trial("3", "compact", [2000, 2100]), trial("4", "compact", [1950]),
    trial("5", "compact", [2200]), trial("6", "compact", [2080], true)];
  assert.deepEqual(endpointStats(rows), {
    trials: 6, usable: 2, early: 1, missing: 1, duplicate: 2, p50: 420, p95: 670,
  });
  assert.equal(rows[0].early, true);
  assert.equal(rows[2].early, false);
  assert.equal(rows[2].deliverable, false);
});

test("gain is paired on fixture identities, includes stays/slower, and does not compare incomplete modes", () => {
  const rows = [
    trial("good", "standard", [2050]), trial("good", "compact", [1900]),
    trial("equal", "compact", [1950]), trial("equal", "standard", [1950]),
    trial("slower", "standard", [1800]), trial("slower", "compact", [2010]),
    trial("unsafe", "standard", [2050]), trial("unsafe", "compact", [1060, 1800]),
    trial("only-standard", "standard", [2300]),
  ];
  assert.deepEqual(pairedOnly(rows), { pairs: 3, p50: 0, p95: 150 });
  assert.deepEqual(pairedOnly([]), { pairs: 0, p50: null, p95: null });
});

test("matrix keeps unique authored sample labels and four wire phases for every command family", () => {
  const command = evidenceCases.filter(fixture => fixture.kind === "command");
  assert.equal(new Set(evidenceCases.map(fixture => fixture.id)).size, evidenceCases.length);
  assert.equal(command.length, 36);
  for (const category of new Set(command.map(fixture => fixture.category))) {
    const set = command.filter(fixture => fixture.category === category);
    assert.deepEqual(set.map(fixture => fixture.intendedEnd - set[0].intendedEnd), [0, 17, 59, 93]);
    assert.ok(set.every(fixture => fixture.intendedEnd === fixture.intervals.at(-1)[1]));
  }
});
