import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inspectActivationReadiness, readActivationReadiness } from "../src/components/activationReadiness.ts";

const rows = [{ id: "iot", status: "off" }, { id: "face_review", status: "incomplete" },
  { id: "self_patch_review", status: "configured" }];
const report = { authorization_granted: false, activation_performed: false, items: rows };

test("readiness requires all three unique known rows and neither permission nor activation", () => {
  assert.deepEqual(readActivationReadiness({ ...report, items: [...rows].reverse() }), rows);
  for (const invalid of [{ ...report, items: rows.slice(0, 2) }, { ...report, items: [rows[0], rows[0], rows[2]] },
    { ...report, items: [...rows.slice(0, 2), { ...rows[2], status: "ready" }] },
    { ...report, items: [...rows.slice(0, 2), { ...rows[2], id: "unknown" }] },
    { ...report, authorization_granted: true }, { ...report, activation_performed: true }]) {
    assert.equal(readActivationReadiness(invalid), null);
  }
});

test("read-only contract distinguishes auth, unsupported, corrupt, timeout and abandonment", async () => {
  const signal = () => new AbortController().signal;
  assert.deepEqual(await inspectActivationReadiness(signal(), async () => report), { kind: "report", items: rows });
  for (const [failure, kind] of [[{ status: 401 }, "unauthorized"], [{ status: 403 }, "unauthorized"],
    [{ status: 404 }, "unsupported"], [{ status: 503 }, "unavailable"], [new SyntaxError(), "unverified"]]) {
    assert.deepEqual(await inspectActivationReadiness(signal(), async () => { throw failure; }), { kind });
  }
  assert.deepEqual(await inspectActivationReadiness(signal(), async () => null), { kind: "unverified" });
  let local;
  assert.deepEqual(await inspectActivationReadiness(signal(), requestSignal => {
    local = requestSignal;
    return new Promise(() => {});
  }, 5), { kind: "timeout" });
  assert.equal(local.aborted, true);
  const controller = new AbortController();
  let allow;
  const pending = inspectActivationReadiness(controller.signal, () => new Promise(resolve => { allow = resolve; }));
  controller.abort();
  allow(report);
  assert.deepEqual(await pending, { kind: "cancelled" });
});

test("production Turkish reader only requests data by explicit local GET", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/ActivationReadinessPanel.tsx");
    const markup = renderToStaticMarkup(createElement(Panel));
    assert.match(markup, /Yerel hazırlığı kontrol et/);
    assert.match(markup, /kamera açmaz, cihaza bağlanmaz ve izin vermez/);
    assert.doesNotMatch(markup, /Yapılandırılmış|Hazırlık eksik|Kontrolü durdur/);
    const ui = readFileSync(new URL("../src/components/ActivationReadinessPanel.tsx", import.meta.url), "utf8");
    const api = readFileSync(new URL("../src/api/client.ts", import.meta.url), "utf8");
    assert.match(ui, /onClick=\{\(\) => void check\(\)\}/);
    assert.match(api, /request\("\/api\/evolution\/activation-readiness", \{ method: "GET", cache: "no-store", redirect: "error", signal \}\)/);
  } finally { await server.close(); }
});
