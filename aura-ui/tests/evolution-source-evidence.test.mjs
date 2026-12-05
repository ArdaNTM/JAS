import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pairEvolutionSource } from "../src/components/sourceEvidencePairing.ts";

const digest = "a".repeat(64), other = "b".repeat(64);
const centered = { repository: "fixture/benign", package_status: "READY_FOR_OWNER_REVIEW", source_sha256: digest };
const row = { repository: centered.repository, source_sha256: digest, status: "READY_FOR_OWNER_REVIEW",
  sandbox_attested: false, activation_performed: false };

test("only one exact same-repository source digest pair is coherent static evidence", () => {
  assert.deepEqual(pairEvolutionSource(centered, [row]), { kind: "matched", digest });
  assert.deepEqual(pairEvolutionSource(centered, [row, row]), { kind: "mismatch" });
  assert.deepEqual(pairEvolutionSource(centered, [{ ...row, source_sha256: other }]), { kind: "mismatch" });
  assert.deepEqual(pairEvolutionSource(centered, [{ ...row, sandbox_attested: true }]), { kind: "mismatch" });
  assert.deepEqual(pairEvolutionSource(centered, [{ ...row, activation_performed: true }]), { kind: "mismatch" });
  assert.equal(pairEvolutionSource(centered, [{ ...row, repository: "fixture/different" }]).kind, "unpaired");
  assert.equal(pairEvolutionSource({ ...centered, source_sha256: "invalid" }, [row]).kind, "unpaired");
  assert.equal(pairEvolutionSource({ ...centered, package_status: "STAGING_REJECTED" }, [row]).kind, "rejected");
  assert.equal(pairEvolutionSource({ ...centered, package_status: undefined }, [row]).kind, "pending");
});

test("production HUD renders exact metadata without claiming tests, a PR, or authorization", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Evidence } = await server.ssrLoadModule("/src/components/EvolutionSourceEvidence.tsx");
    const { default: Panel } = await server.ssrLoadModule("/src/components/EvolutionReviewPanel.tsx");
    assert.match(renderToStaticMarkup(React.createElement(Panel)), /Keşif ve statik paket bilgisi doğrulanmadı/);
    const render = packages => renderToStaticMarkup(React.createElement(Evidence, { proposal: centered, packages }));
    const good = render([row]);
    assert.match(good, new RegExp(digest));
    assert.match(good, /Bağımsız yalıtılmış test sonucu doğrulanmadı/);
    assert.match(good, /PR kanıtı bu görünümde yok/);
    assert.match(good, /çalıştırma veya onay yetkisi vermez/);
    assert.match(good, /Aynı kaynak arşivini karşılaştır/);
    assert.match(good, /paketin güvenli veya onaylı olduğunu göstermez/);
    assert.doesNotMatch(good, /href=|<button/);
    const bad = render([{ ...row, source_sha256: other }]);
    assert.match(bad, /eşleşme doğrulanmadı/);
    assert.doesNotMatch(bad, /Aynı kaynak arşivini karşılaştır/);
    assert.doesNotMatch(bad, new RegExp(digest + "|" + other));
    const source = readFileSync(new URL("../src/components/EvolutionReviewPanel.tsx", import.meta.url), "utf8");
    assert.match(source, /<EvolutionSourceEvidence proposal=\{item\} packages=\{staticReady\}/);
    assert.match(source, /setDiscoveryCount\(null\)/);
  } finally { await server.close(); }
});
