import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { PAGE_POLICY, PERMISSIONS, WORKER_POLICY } from "../../scripts/check_offline_hand_browser.mjs";

test("the hand worker may run local WASM but cannot connect or spin up another worker", () => {
  assert.match(PAGE_POLICY, /worker-src 'self'/);
  assert.match(WORKER_POLICY, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(WORKER_POLICY, /connect-src 'none'/);
  assert.match(WORKER_POLICY, /worker-src 'none'/);
  assert.doesNotMatch(WORKER_POLICY, /https?:|blob:|'unsafe-eval'/);
  assert.match(PERMISSIONS, /camera=\(\), microphone=\(\)/);
});

test("browser proof uses only local in-memory assets, and no camera", () => {
  const parent = readFileSync(new URL("../../scripts/offline_hand_browser/main.mjs", import.meta.url), "utf8");
  const child = readFileSync(new URL("../../scripts/offline_hand_browser/worker.mjs", import.meta.url), "utf8");
  assert.match(parent, /postMessage\(\{ wasm, palm, landmarks, positive \}, \[wasm, palm, landmarks, positive\]\)/);
  assert.match(parent, /worker\.terminate\(\)/);
  assert.doesNotMatch(parent + child, /getUserMedia|VideoCapture|navigator\.mediaDevices|indexedDB|localStorage|https?:\/\//);
  assert.match(child, /await requireFetchDenial\(\)/);
});
