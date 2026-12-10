/** Run device-free acceptance with existing local Python, Playwright and Chromium. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
assert.ok(args.length === 0 || args.length === 2 && ["--deferred-diagnostics", "--input-startup", "--input-abandonment", "--catalog-cancel", "--capture-warm", "--native-endpoint", "--acoustic-restart", "--native-turn-recovery"].includes(args[0]) && ["390", "1280"].includes(args[1]),
  "Usage: verify-live-voice-core.mjs [--deferred-diagnostics|--input-startup|--input-abandonment|--catalog-cancel|--capture-warm|--native-endpoint|--acoustic-restart|--native-turn-recovery <390|1280>]");
const viewport = args[1];
const abandonment = args[0] === "--input-abandonment";
const catalogCancel = args[0] === "--catalog-cancel";
const captureWarm = args[0] === "--capture-warm";
const nativeEndpoint = args[0] === "--native-endpoint";
const activeRestart = args[0] === "--acoustic-restart";
const nativeRecovery = args[0] === "--native-turn-recovery";
const browserCase = args[0] === "--input-startup" ? "acoustic-input-startup.mjs"
  : abandonment ? "acoustic-input-abandonment.mjs"
  : catalogCancel ? "acoustic-catalog-cancel.mjs"
  : captureWarm ? "acoustic-confirmed-capture-warm.mjs"
  : nativeEndpoint ? "acoustic-native-endpoint.mjs"
  : activeRestart ? "acoustic-active-restart.mjs"
  : nativeRecovery ? "acoustic-native-turn-recovery.mjs"
  : viewport ? "acoustic-and-deferred-diagnostics.mjs" : "verified-voice-core.mjs";
const ui = fileURLToPath(new URL("../", import.meta.url));
const root = fileURLToPath(new URL("../../", import.meta.url));
const inputNames = ["AURA_TEST_PYTHON", "AURA_TEST_PLAYWRIGHT", "AURA_TEST_CHROMIUM"];
const input = Object.fromEntries(inputNames.map(name => {
  const configured = process.env[name];
  assert.ok(configured, name + " requires an already installed local executable or module.");
  return [name, resolve(configured)];
}));
await Promise.all([...Object.values(input), resolve(ui, "dist/index.html")].map(async path => {
  assert.ok((await stat(path)).isFile(), "Missing local test dependency or prior UI build.");
}));
const scratch = await mkdtemp(resolve(tmpdir(), "aura-voice-check-"));
const inherited = Object.fromEntries(Object.entries(process.env)
  .filter(([name]) => !/^(?:AURA_|VITE_|PYTHONPATH$|NODE_OPTIONS$)/i.test(name)));
const shared = { ...inherited, AURA_API_BEARER_TOKEN: "synthetic-browser-" + randomBytes(16).toString("hex"),
  AURA_EVOLUTION_ROOT: scratch, AURA_TELEMETRY_DAEMON_ENABLED: "0" };
const processes = [];
const pause = delay => new Promise(resolve => setTimeout(resolve, delay));
function child(bin, args, options) {
  const process = spawn(bin, args, options);
  // Side handlers belong to the fixture lifecycle, not application code.
  const exit = new Promise((resolve, reject) => {
    process.once("error", reject);
    process.once("exit", (code, signal) => resolve({ code, signal }));
  });
  // Watch early launch errors even if another child is being checked first.
  exit.catch(() => {});
  const running = { process, exit };
  processes.push(running);
  return running;
}
function unexpectedExit(name, job) {
  return job.exit.then(result => { throw Error(name + " exited before readiness: " + JSON.stringify(result)); });
}
async function availablePort() {
  const server = createServer();
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    return server.address().port;
  } finally { server.close(); }
}

try {
  const suite = child(input.AURA_TEST_PYTHON, ["-B", resolve(ui, "tests/browser/fixtures/live_voice_core.py")],
    { cwd: scratch, env: { ...shared, PYTHONPATH: resolve(root, "core/src"),
      ...(viewport ? { AURA_BROWSER_TEST_STABLE_CATALOG: "1" } : {}),
      ...(abandonment ? { AURA_BROWSER_TEST_ABANDONED_TAB: "1" } : {}),
      ...(catalogCancel ? { AURA_BROWSER_TEST_CATALOG_CANCEL: "1" } : {}),
      ...(captureWarm ? { AURA_BROWSER_TEST_CAPTURE_WARM: "1" } : {}),
      ...(nativeEndpoint ? { AURA_BROWSER_TEST_NATIVE_ENDPOINT: "1" } : {}),
      ...(activeRestart ? { AURA_BROWSER_TEST_ACTIVE_RESTART: "1" } : {}),
      ...(nativeRecovery ? { AURA_BROWSER_TEST_NATIVE_TURN_RECOVERY: "1" } : {}) }, stdio: ["ignore", "pipe", "inherit"] });
  const reader = createInterface({ input: suite.process.stdout, crlfDelay: Infinity });
  let readinessDeadline;
  let corePort;
  try {
    const first = await Promise.race([
      new Promise(resolve => reader.once("line", resolve)),
      unexpectedExit("Synthetic Core", suite),
      new Promise((_, reject) => { readinessDeadline = setTimeout(() => reject(Error("Synthetic Core readiness timed out.")), 12_000); }),
    ]);
    ({ core_port: corePort } = JSON.parse(first));
    assert.ok(Number.isInteger(corePort) && corePort >= 1024 && corePort <= 65535);
  } finally { clearTimeout(readinessDeadline); reader.close(); }

  const uiPort = await availablePort();
  const url = "http://127.0.0.1:" + uiPort + "/";
  const preview = child(process.execPath, [resolve(ui, "node_modules/vite/bin/vite.js"), "preview", "--host", "127.0.0.1", "--strictPort"],
    { cwd: ui, env: { ...shared, AURA_UI_PORT: String(uiPort), AURA_CORE_PORT: String(corePort) }, stdio: ["ignore", "inherit", "inherit"] });
  await Promise.race([unexpectedExit("Vite preview", preview), (async () => {
    const until = performance.now() + 8_000;
    while (performance.now() < until) {
      try {
        const response = await fetch(url + "api/browser-test/observation", { signal: AbortSignal.timeout(600), redirect: "error", cache: "no-store" });
        if (response.ok && (await response.json()).state === "idle") return;
      } catch { /* wait for this test's proxy handshake */ }
      await pause(75);
    }
    throw Error("Isolated browser preview did not start.");
  })()]);
  const browser = child(process.execPath, [resolve(ui, "tests/browser", browserCase)],
    { cwd: ui, env: { ...inherited, ...input, AURA_TEST_BROWSER_URL: url,
      ...(viewport ? { AURA_TEST_VIEWPORT_WIDTH: viewport } : {}) }, stdio: "inherit" });
  let browserDeadline;
  try {
    const result = await Promise.race([browser.exit, new Promise((_, reject) => {
      browserDeadline = setTimeout(() => reject(Error("Synthetic browser verification timed out.")), viewport ? 45_000 : 30_000);
    })]);
    assert.deepEqual(result, { code: 0, signal: null });
  } finally { clearTimeout(browserDeadline); }
} finally {
  for (const job of processes.reverse()) {
    if (job.process.exitCode === null && job.process.signalCode === null) {
      job.process.kill();
      await Promise.race([job.exit.catch(() => null), pause(1400)]);
      if (job.process.exitCode === null && job.process.signalCode === null) job.process.kill("SIGKILL");
    }
  }
  await rm(scratch, { recursive: true, force: true });
}
