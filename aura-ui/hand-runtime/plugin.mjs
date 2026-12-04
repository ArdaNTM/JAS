import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";
import { runtime, models, readVerifiedAsset } from "../../scripts/check_offline_hand_wasm.mjs";

export const PREFIX = "/_aura/local-hand-runtime/";
export const WORKER_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'";
const JS = "text/javascript; charset=utf-8";
const BIN = "application/octet-stream";
const HEADERS = {
  "Cache-Control": "no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy": WORKER_CSP,
  "X-Content-Type-Options": "nosniff",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Referrer-Policy": "no-referrer",
};

export function handRuntimeMiddleware(uiPort, assetDir) {
  const host = `127.0.0.1:${uiPort}`;
  let assets;
  if (typeof assetDir === "string" && path.isAbsolute(assetDir) && !/^[\\/]{2}/.test(assetDir)) {
    try {
      if (!lstatSync(assetDir).isDirectory()) throw new Error("Unusable local asset directory");
      const loaded = new Map([
        ["bootstrap.mjs", [JS, readFileSync(new URL("./worker.mjs", import.meta.url))]],
        ["scene-worker.mjs", [JS, readFileSync(new URL("./scene-worker.mjs", import.meta.url))]],
        ["handRgbGeometry.mjs", [JS, readFileSync(new URL("../src/spatial/handRgbGeometry.mjs", import.meta.url))]],
        ["ort.wasm.min.mjs", [JS, readVerifiedAsset(assetDir, runtime.module)]],
        ["ort-wasm-simd-threaded.mjs", [JS, readVerifiedAsset(assetDir, runtime.glue)]],
        ["engine.wasm", ["application/wasm", readVerifiedAsset(assetDir, runtime.wasm)]],
        ["palm.onnx", [BIN, readVerifiedAsset(assetDir, models[0].file)]],
        ["landmarks.onnx", [BIN, readVerifiedAsset(assetDir, models[1].file)]],
      ]);
      assets = loaded;
    } catch {
      // Unconfigured, unreadable and mismatched runtimes remain disabled.
    }
  }

  return (req, res, next) => {
    if (!req.url?.startsWith(PREFIX)) { next(); return; }
    if (req.method !== "GET" || req.headers.host !== host ||
        req.headers["sec-fetch-site"] !== "same-origin" ||
        (req.headers.origin && req.headers.origin !== `http://${host}`)) {
      res.writeHead(403, HEADERS).end();
      return;
    }
    const asset = assets?.get(req.url.slice(PREFIX.length));
    if (!asset) { res.writeHead(404, HEADERS).end(); return; }
    const [type, bytes] = asset;
    res.writeHead(200, { ...HEADERS, "Content-Type": type, "Content-Length": bytes.length });
    res.end(bytes);
  };
}

export function auraLocalHandRuntime(uiPort, assetDir) {
  function configure(server) {
    server.middlewares.use(handRuntimeMiddleware(uiPort, assetDir));
  }
  return { name: "aura-local-hand-runtime", configureServer: configure, configurePreviewServer: configure };
}
