import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("source module stems are unambiguous on case-insensitive Windows filesystems", () => {
  const root = fileURLToPath(new URL("../src/", import.meta.url));
  const stems = new Map();
  function inspect(directory, prefix = "") {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      if (entry.isDirectory()) inspect(join(directory, entry.name), relative + "/");
      if (!entry.isFile() || !/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(entry.name)) continue;
      const module = relative.replace(/\.[^.]+$/, "").toLowerCase();
      assert.equal(stems.has(module), false, relative + " conflicts with " + stems.get(module));
      stems.set(module, relative);
    }
  }
  inspect(root);
  assert.ok(stems.has("components/lamphorizontalsection"));
  assert.ok(stems.has("components/lampsectionprofile"));
});
