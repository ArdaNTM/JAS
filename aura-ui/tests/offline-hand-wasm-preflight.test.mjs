import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { onlyLoopback, readVerifiedAsset } from "../../scripts/check_offline_hand_wasm.mjs";

test("WASM proof requires a route-free loopback workspace", () => {
  const loopback = "head\nhead\n lo: 0 0 0\n";
  assert.ok(onlyLoopback(loopback, "head\n", ""));
  assert.equal(onlyLoopback(loopback + " eth0: 0 0 0", "head\n", ""), false);
  assert.equal(onlyLoopback(loopback, "head\neth0 00000000", ""), false);
  assert.equal(onlyLoopback(loopback, "head\n", "default eth0"), false);
});

test("bounded runtime artifact preflight rejects digest and size mismatch", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "aura-wasm-pin-"));
  try {
    mkdirSync(path.join(root, "bad"));
    const bytes = Buffer.from([1, 2, 3]);
    const sha = createHash("sha256").update(bytes).digest("hex");
    writeFileSync(path.join(root, "payload"), bytes);
    assert.deepEqual(readVerifiedAsset(root, ["payload", 3, sha]), bytes);
    assert.throws(() => readVerifiedAsset(root, ["payload", 3, "a".repeat(64)]));
    assert.throws(() => readVerifiedAsset(root, ["payload", 2, sha]));
    assert.throws(() => readVerifiedAsset(root, ["bad", 3, sha]));
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
