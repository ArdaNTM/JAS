import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { faceReviewReadinessNotice, parseActivationReadiness } from "../src/components/activationReadiness.ts";

const report = {
  authorization_granted: false, activation_performed: false,
  items: [{ id: "iot", status: "off" }, { id: "face_review", status: "configured" },
    { id: "self_patch_review", status: "incomplete" }],
};

test("complete read-only readiness is accepted in stable display order", () => {
  assert.deepEqual(parseActivationReadiness({ ...report, items: report.items.toReversed() }), report.items);
  assert.match(faceReviewReadinessNotice, /yüz veya canlılık doğrulanmaz/);
  assert.match(faceReviewReadinessNotice, /Owner Passkey oturumu kanıtlanmaz/);
});

test("incomplete or contradictory evidence never appears partly configured", () => {
  assert.equal(parseActivationReadiness(null), null);
  assert.equal(parseActivationReadiness({ ...report, authorization_granted: true }), null);
  assert.equal(parseActivationReadiness({ ...report, activation_performed: true }), null);
  assert.equal(parseActivationReadiness({ ...report, items: report.items.slice(1) }), null);
  assert.equal(parseActivationReadiness({ ...report, items: [...report.items.slice(0, 2), report.items[1]] }), null);
  assert.equal(parseActivationReadiness({ ...report, items: [{ id: "iot", status: "configured " }, ...report.items.slice(1)] }), null);
  assert.equal(parseActivationReadiness({ ...report, items: [{ id: "other", status: "off" }, ...report.items.slice(1)] }), null);
});

test("HUD renders only validated readiness and never probes credentials or devices", () => {
  const panel = readFileSync(new URL("../src/components/ActivationReadinessPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /parseActivationReadiness\(await getActivationReadiness\(controller.signal\)\)/);
  assert.match(panel, /if \(!report\) throw/);
  assert.match(panel, /id === "face_review" && <p>\{faceReviewReadinessNotice\}/);
  assert.doesNotMatch(panel, /getUserMedia|navigator\.credentials|requestPermission/);
});
