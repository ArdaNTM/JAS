import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("case-insensitive TypeScript module stems are unique, even across TS and TSX", () => {
  function check(dir) {
    const filenames = readdirSync(dir, { withFileTypes: true });
    const moduleNames = new Map();
    for (const item of filenames) {
      if (item.isDirectory()) { check(join(dir, item.name)); continue; }
      if (!/\.tsx?$/i.test(item.name) || /\.d\.ts$/i.test(item.name)) continue;
      const name = item.name.replace(/\.tsx?$/i, "").toLowerCase();
      assert.ok(!moduleNames.has(name),
        `Windows module path collision in ${dir}: ${moduleNames.get(name)} and ${item.name}`);
      moduleNames.set(name, item.name);
    }
  }
  check(fileURLToPath(new URL("../src/", import.meta.url)));
});
