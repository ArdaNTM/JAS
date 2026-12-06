import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inspectBorderContrast } from "../src/image/localColorContrast.ts";

test("the production archive controls use adjacent opaque surfaces with a measured focus stroke", () => {
  const css = readFileSync(new URL("../src/astral-hud.css", import.meta.url), "utf8");
  const rule = css.match(/\.evolution-archive-controls \{ --archive-surface:(#[a-f0-9]{6}); --archive-focus:(#[a-f0-9]{6}); background:var\(--archive-surface\); \}/);
  assert.ok(rule);
  const [, surface, focus] = rule;
  assert.ok(inspectBorderContrast(focus, surface, surface).passes);
  assert.ok(inspectBorderContrast(focus, surface, surface).ratios[0] >= 10);
  assert.match(css, /\.evolution-archive-target:focus-visible \{\s*outline:3px solid var\(--archive-focus\); outline-offset:2px;/);
  assert.match(css, /@media \(forced-colors: active\) \{\s*#root \.evolution-archive-controls \.evolution-archive-target:focus-visible \{ outline-color:Highlight; \}/);
});

test("real Turkish Evolution archive check exposes the target only for coherent read-only evidence", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Evidence } = await server.ssrLoadModule("/src/components/EvolutionSourceEvidence.tsx");
    const proposal = { repository: "fixture/benign", package_status: "READY_FOR_OWNER_REVIEW", source_sha256: "a".repeat(64) };
    const exact = { repository: proposal.repository, status: proposal.package_status,
      source_sha256: proposal.source_sha256, sandbox_attested: false, activation_performed: false };
    const render = packages => renderToStaticMarkup(createElement(Evidence, { proposal, packages }));
    const good = render([exact]);
    assert.match(good, /<label[^>]*>\s*Aynı kaynak arşivini karşılaştır[\s\S]*?<input type="file" class="evolution-archive-target/);
    assert.match(good, /Eşleşme, paketin güvenli veya onaylı olduğunu göstermez/);
    assert.doesNotMatch(render([exact, exact]), /evolution-archive-target/);
  } finally { await server.close(); }
});
