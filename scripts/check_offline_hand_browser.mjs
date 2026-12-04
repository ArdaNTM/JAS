/** Developer-only Chromium worker proof on verified local assets. */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { models, readVerifiedAsset, requireRouteFree, runtime } from "./check_offline_hand_wasm.mjs";

export const PAGE_POLICY = "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export const WORKER_POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'";
export const PERMISSIONS = "camera=(), microphone=(), geolocation=()";
const standard = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Permissions-Policy": PERMISSIONS };
const JS = "text/javascript; charset=utf-8";
const BIN = "application/octet-stream";
const local = name => readFileSync(new URL("./offline_hand_browser/" + name, import.meta.url));

async function proof(browser, runtimeDir, modelDir, sampleDir) {
  requireRouteFree();
  const resultPath = "/done-" + randomBytes(16).toString("hex");
  let blockedProbeHits = 0;
  let settle;
  const outcome = new Promise(resolve => { settle = resolve; });
  const fixtures = new Map([
    ["/", ["text/html; charset=utf-8", PAGE_POLICY,
      Buffer.from(`<!doctype html><meta charset="utf-8"><meta name="aura-result" content="${resultPath}"><title>AURA offline hand proof</title><script type="module" src="/main.mjs"></script>`)]],
    ["/main.mjs", [JS, PAGE_POLICY, local("main.mjs")]],
    ["/worker.mjs", [JS, WORKER_POLICY, local("worker.mjs")]],
    ["/handRgbGeometry.mjs", [JS, WORKER_POLICY, readFileSync(new URL("../aura-ui/src/spatial/handRgbGeometry.mjs", import.meta.url))]],
    ["/positive.ppm", [BIN, PAGE_POLICY, readVerifiedAsset(sampleDir, [
      "hand-demo-positive.ppm", 313215, "7172b407f8cb60ecf9e12b350489ce3079066c4a029d7b20f247cc0df984b61e",
    ])]],
    ["/ort.wasm.min.mjs", [JS, WORKER_POLICY, readVerifiedAsset(runtimeDir, runtime.module)]],
    ["/ort-wasm-simd-threaded.mjs", [JS, WORKER_POLICY, readVerifiedAsset(runtimeDir, runtime.glue)]],
    ["/engine.wasm", ["application/wasm", PAGE_POLICY, readVerifiedAsset(runtimeDir, runtime.wasm)]],
    ["/palm.onnx", [BIN, PAGE_POLICY, readVerifiedAsset(modelDir, models[0].file)]],
    ["/landmarks.onnx", [BIN, PAGE_POLICY, readVerifiedAsset(modelDir, models[1].file)]],
  ]);
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/blocked-probe") {
      blockedProbeHits++;
      res.writeHead(204, standard).end();
      return;
    }
    if (req.method === "POST" && req.url === resultPath && req.headers.origin === origin) {
      let body = "";
      req.on("data", chunk => {
        if (Buffer.byteLength(body) + chunk.length > 10) { req.destroy(); settle(false); }
        else body += chunk.toString("utf8");
      });
      req.on("end", () => {
        res.writeHead(204, standard).end();
        settle(body === "passed");
      });
      return;
    }
    const asset = req.method === "GET" && fixtures.get(req.url);
    if (!asset) { res.writeHead(404, standard).end(); return; }
    const [type, csp, data] = asset;
    res.writeHead(200, { ...standard, "Content-Type": type, "Content-Security-Policy": csp,
      "Content-Length": data.byteLength });
    res.end(data);
  });
  let origin;
  let child;
  let timer;
  const profile = mkdtempSync(path.join(os.tmpdir(), "aura-hand-chromium-"));
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    origin = "http://127.0.0.1:" + server.address().port;
    child = spawn(browser, [
      "--disable-gpu", "--disable-background-networking", "--disable-component-update", "--disable-sync",
      "--no-first-run", "--user-data-dir=" + profile, origin + "/",
    ], { env: { PATH: process.env.PATH, HOME: profile, XDG_CACHE_HOME: profile }, stdio: "ignore" });
    child.on("error", () => settle(false));
    child.on("exit", () => settle(false));
    timer = setTimeout(() => settle(false), 25000);
    if (!await outcome || blockedProbeHits !== 0) throw new Error("Browser worker proof failed");
    return { schema: "aura.offline-hand-browser-proof.v1", engine: "chromium-wasm",
      palm: "passed", landmarks: "passed", positive_hand_count: 1, positive_points: 21,
      blank_hand_count: 0, worker_fetch_blocked: true,
      sandbox_disable_flag_used: false, windows_verified: false, live_camera_used: false };
  } finally {
    clearTimeout(timer);
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const closed = new Promise(resolve => child.once("close", resolve));
      child.kill("SIGKILL");
      await closed;
    }
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    rmSync(profile, { force: true, recursive: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 6) throw new Error("Choose a local browser and local asset folders");
    console.log(JSON.stringify(await proof(...process.argv.slice(2)), null, 2));
  } catch {
    console.error("Offline Chromium hand worker proof unavailable or failed.");
    process.exitCode = 1;
  }
}
