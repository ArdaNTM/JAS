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

test("versioned Core evidence distinguishes adapter presence from model configuration", () => {
  const withEvidence = {
    ...report, evidence_scope: "core_composition_v1",
    items: [
      { id: "iot", status: "off", configuration: { requested: false, adapter_present: false } },
      { id: "face_review", status: "incomplete", configuration: {
        requested: true, adapter_present: true, model_configuration_validated: false,
      } },
      { id: "self_patch_review", status: "configured", configuration: {
        requested: true, review_area_configured: true,
      } },
    ],
  };
  const parsed = parseActivationReadiness(withEvidence);
  assert.deepEqual(parsed[1], { id: "face_review", status: "incomplete", signals: [
    { key: "requested", observed: true },
    { key: "model_configuration_validated", observed: false },
    { key: "adapter_present", observed: true },
  ] });
  assert.equal(parseActivationReadiness({ ...withEvidence, evidence_scope: "other" }), null);
  const { evidence_scope: _, ...unversioned } = withEvidence;
  assert.equal(parseActivationReadiness(unversioned), null);
  const inconsistent = structuredClone(withEvidence);
  inconsistent.items[1].status = "configured";
  assert.equal(parseActivationReadiness(inconsistent), null);
  const missingFact = structuredClone(withEvidence);
  delete missingFact.items[1].configuration.model_configuration_validated;
  assert.equal(parseActivationReadiness(missingFact), null);
  const extraFact = structuredClone(withEvidence);
  extraFact.items[1].configuration.passkey = true;
  assert.equal(parseActivationReadiness(extraFact), null);
  assert.equal(parseActivationReadiness(report)[1].signals, undefined);
});

test("HUD tells configuration evidence apart from legacy and live acceptance", () => {
  const panel = readFileSync(new URL("../src/components/ActivationReadinessPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /Kaynak: Yerel Core’un salt okunur hazırlık raporu/);
  assert.match(panel, /yapılandırma ayrıntıları bilinmiyor/);
  assert.match(panel, /Canlı kullanım ve yetki bu kontrolde sınanmaz/);
});
