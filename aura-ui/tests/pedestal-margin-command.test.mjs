import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createEnvelopeMockup } from "../src/spatial/envelopeMockup.ts";
import { newPedestalHistory, reviewPedestalPlacement } from "../src/spatial/envelopePedestalHistory.ts";
import { confirmPedestalMargin, parsePedestalMarginCommand, previewPedestalMargin } from "../src/spatial/envelopePedestalCommand.ts";

const typed = "Kaidenin her kenarında 5,25 mm pay bırak.";
const draft = createEnvelopeMockup({ width: 90, height: 57, depth: 32 });
const history = reviewPedestalPlacement(draft, newPedestalHistory(), { width: 110, depth: 66, x: -5.25, z: 8, lift: 2.5 });

test("strict Turkish margin grammar rejects mixed intent and rejects obsolete source or history", () => {
  const operation = parsePedestalMarginCommand(typed);
  assert.deepEqual(operation, { kind: "centered-edge-margin", marginMm: 5.25 });
  assert.equal(parsePedestalMarginCommand("Kaidenin her kenarında 2 milimetre pay bırak").marginMm, 2);
  for (const raw of ["Kaidenin her kenarında -5 mm pay bırak", "Kaidenin her kenarında 1001 mm pay bırak",
    "Kaidenin her kenarında 5 cm pay bırak", "Kaidenin her kenarında 5 mm pay bırak. Ve kaldır",
    "Kaidenin her kenarında 5 mm pay bırak\n", "her kenarında 5 mm pay bırak"]) {
    assert.equal(parsePedestalMarginCommand(raw), null);
  }
  assert.equal(previewPedestalMargin(draft, newPedestalHistory(), operation), null);
  assert.equal(previewPedestalMargin(createEnvelopeMockup({ width: 9999, height: 57, depth: 32 }), history, operation), null);
  const review = previewPedestalMargin(draft, history, operation);
  assert.equal(confirmPedestalMargin({ ...draft }, history, review), null);
  assert.equal(confirmPedestalMargin(draft, { ...history }, review), null);
  assert.equal(history.current.placement.x, -5.25);
  assert.deepEqual(review.next.current.placement, { width: 100.5, depth: 42.5, x: 0, z: 0, lift: 2.5 });
});

test("production selected assembly shows Turkish command and preview separates apply from discard", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, PedestalMarginPreview } = await server.ssrLoadModule("/src/components/EnvelopePedestalCheck.tsx");
    assert.doesNotMatch(renderToStaticMarkup(createElement(Panel, { draft })), /Kenar payı komutu/);
    const opened = renderToStaticMarkup(createElement(Panel, { draft, restored: history }));
    assert.match(opened, /Kenar payı komutu/);
    assert.doesNotMatch(opened, /Kenar payını uygula/);
    const proposal = previewPedestalMargin(draft, history, parsePedestalMarginCommand(typed));
    const never = () => assert.fail("SSR must not act");
    const rendered = renderToStaticMarkup(createElement(PedestalMarginPreview, { proposal, onApply: never, onDiscard: never }));
    assert.match(rendered, /henüz uygulanmadı/);
    assert.match(rendered, /110 → 100,5 mm/);
    assert.match(rendered, /Kenar payını uygula/);
    assert.match(rendered, /Önizlemeden vazgeç/);
  } finally { await server.close(); }
});
