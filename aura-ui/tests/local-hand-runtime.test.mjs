import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PREFIX, WORKER_CSP, auraLocalHandRuntime, handRuntimeMiddleware } from "../hand-runtime/plugin.mjs";

function ask(handler, request) {
  const record = {};
  handler(request, {
    writeHead(status, headers) { Object.assign(record, { status, headers }); return this; },
    end() {},
  }, () => { record.next = true; });
  return record;
}

const browserHeaders = { host: "127.0.0.1:5173", "sec-fetch-site": "same-origin" };
const askAsset = (headers = browserHeaders, method = "GET") => ({
  url: PREFIX + "bootstrap.mjs", method, headers,
});

test("hand runtime is disabled by default; only the narrow route is intercepted", () => {
  const handler = handRuntimeMiddleware(5173, undefined);
  const local = ask(handler, askAsset());
  assert.equal(local.status, 404);
  assert.match(local.headers["Content-Security-Policy"], /connect-src 'none'/);
  assert.equal(local.headers["Cross-Origin-Resource-Policy"], "same-origin");
  assert.equal(ask(handler, { url: "/api", headers: {} }).next, true);
});

test("hand runtime rejects foreign requests even from the same machine", () => {
  const handler = handRuntimeMiddleware(5173, "/missing/asset/folder");
  assert.equal(ask(handler, askAsset({ host: "127.0.0.1:5173" })).status, 403);
  assert.equal(ask(handler, askAsset({ ...browserHeaders, host: "localhost:5173" })).status, 403);
  assert.equal(ask(handler, askAsset({ ...browserHeaders, origin: "http://127.0.0.1:5150" })).status, 403);
  assert.equal(ask(handler, askAsset(browserHeaders, "POST")).status, 403);
});

test("preview and dev both mount the same restrictive worker route", () => {
  const plugin = auraLocalHandRuntime(5173, undefined);
  assert.equal(plugin.configureServer, plugin.configurePreviewServer);
  assert.match(WORKER_CSP, /worker-src 'none'/);
  const component = readFileSync(new URL("../src/components/SceneHandModelCheck.tsx", import.meta.url), "utf8");
  assert.match(component, /onClick=\{\(\) => void checkWorker\(\)\}/);
  assert.doesNotMatch(component, /getUserMedia|mediaDevices|localStorage/);
});
