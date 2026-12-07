import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

test("the production task client distinguishes missing task authentication from general Core unavailability", async () => {
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom" });
  const network = globalThis.fetch;
  try {
    const { AuraApiError, generateTaskPlan, getUIContract } = await vite.ssrLoadModule("/src/api/client.ts");
    const id = "509ff6af-fbc6-4b6a-9b51-c3e7a6f3976d";
    const directive = "Küçük modern mavi ev tasarla";
    const calls = [];
    let status = 503;
    let detail = "HTTP authentication is not configured";
    let code = "http_error";
    globalThis.fetch = async (url, init) => {
      calls.push([String(url), init.method ?? "GET", init.body]);
      return Response.json({ detail, error: {
        code, message: detail, retryable: status >= 500, request_id: id, details: null,
      } }, { status, headers: { "X-Request-ID": id } });
    };
    await assert.rejects(generateTaskPlan(directive), (error) => {
      assert.ok(error instanceof AuraApiError);
      assert.equal(error.status, 503);
      assert.equal(error.code, "http_error");
      assert.equal(error.requestId, id);
      assert.equal(error.retryable, false);
      assert.match(error.message, /Görev planlama.*kimlik doğrulaması.*Yerel 3B örnekleri/u);
      assert.doesNotMatch(error.message, /HTTP authentication|bearer|token/u);
      return true;
    });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], ["/api/tasks/plan", "POST", JSON.stringify({ directive })]);

    detail = "Upstream is unavailable";
    code = "provider_unavailable";
    await assert.rejects(generateTaskPlan(directive), { status: 503, retryable: true, message: "Yapılandırılmış hizmet şu anda kullanılamıyor." });

    status = 401;
    detail = "Bearer authentication required";
    code = "unauthorized";
    await assert.rejects(generateTaskPlan(directive), { status: 401, retryable: false, message: "Bu işlem için kimlik doğrulaması gerekiyor." });

    status = 503;
    detail = "HTTP authentication is not configured";
    code = "http_error";
    await assert.rejects(getUIContract(), { status: 503, retryable: true, message: "İstek tamamlanamadı." });
    assert.equal(calls.length, 4, "no automatic retries, additional probes or task execution");
  } finally { globalThis.fetch = network; await vite.close(); }
});
