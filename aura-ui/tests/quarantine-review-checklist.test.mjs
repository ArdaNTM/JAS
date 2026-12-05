import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { quarantineReviewChecklist } from "../src/components/quarantineReviewChecklist.ts";

const digest = "a".repeat(64);

test("unsigned Owner handoff records only bounded existing evidence and open manual checks", () => {
  const matched = quarantineReviewChecklist(digest, "match", 3);
  const mismatch = quarantineReviewChecklist(digest, "mismatch", 3);
  assert.match(matched, /SHA-256 özeti eşleşti\./);
  assert.match(mismatch, /SHA-256 özeti eşleşmedi\./);
  assert.match(matched, /Beklenen SHA-256: a{64}\n/);
  assert.match(matched, /3 test önerildi.*bu panelde yok/);
  assert.match(matched, /Owner onayı: Bekliyor/);
  assert.match(matched, /imza, kaynak güvenliği veya test sonucu değildir/);
  assert.equal((matched.match(/^\[ \]/gm) ?? []).length, 3);
  assert.equal(matched.replace("eşleşti.", "eşleşmedi."), mismatch);
  for (const invalid of [-1, 1001, 1.5, Infinity]) assert.equal(quarantineReviewChecklist(digest, "match", invalid), null);
  assert.equal(quarantineReviewChecklist("path/file", "match", 0), null);
  assert.equal(quarantineReviewChecklist(digest, "checking", 3), null);
});

test("actual quarantine digest entry offers explicit preview before any local download", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  try {
    const { default: Check } = await server.ssrLoadModule("/src/components/LocalSourceDigestCheck.tsx");
    const html = renderToStaticMarkup(React.createElement(Check, { expected: digest, proposedTests: 3 }));
    assert.match(html, /aria-expanded="false">İnceleme notunu önizle/);
    assert.doesNotMatch(html, /Notu \.txt olarak indir|<textarea/);
    const check = readFileSync(new URL("../src/components/LocalSourceDigestCheck.tsx", import.meta.url), "utf8");
    const panel = readFileSync(new URL("../src/components/LocalQuarantineHandoff.tsx", import.meta.url), "utf8");
    assert.match(check, /!busy && <LocalQuarantineHandoff key=\{comparison\}/);
    assert.match(panel, /if \(!preview \|\| !content\) return;/);
    assert.match(panel, /readOnly value=\{content\}/);
    assert.match(panel, /onClick=\{download\}>Notu \.txt olarak indir/);
    assert.doesNotMatch(panel, /fetch\(|localStorage|sendBeacon/);
  } finally { await server.close(); }
});
