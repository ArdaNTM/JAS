import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function sourceModules(root, prefix = "") {
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const path = prefix + entry.name;
    return entry.isDirectory() ? sourceModules(join(root, entry.name), path + "/")
      : entry.isFile() && /(?<!\.d)\.[jt]sx?$/i.test(entry.name) ? [path] : [];
  });
}

function extensionlessCaseConflicts(paths) {
  const keys = new Map(), conflicts = [];
  for (const path of paths) {
    const stem = path.replace(/\.[jt]sx?$/i, "");
    const key = stem.toLowerCase();
    const prior = keys.get(key);
    if (prior && prior.stem !== stem) conflicts.push([prior.path, path].sort());
    else if (!prior) keys.set(key, { path, stem });
  }
  return conflicts;
}

test("a case-folded extensionless lookup distinguishes same-directory case collisions", () => {
  assert.deepEqual(extensionlessCaseConflicts([
    "components/Panel.tsx", "components/panel.ts", "panel.ts", "other/Panel.tsx", "other/Panel.ts",
  ]), [["components/Panel.tsx", "components/panel.ts"]]);
});

test("UI source module names resolve consistently on Windows and case-sensitive filesystems", () => {
  const root = fileURLToPath(new URL("../src/", import.meta.url));
  assert.deepEqual(extensionlessCaseConflicts(sourceModules(root).sort()), []);
});
