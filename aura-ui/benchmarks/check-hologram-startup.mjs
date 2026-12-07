import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

// Invoke after npm run build -- --manifest; measure unique JS in the static entry graph.
const dir = new URL("../dist/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL(".vite/manifest.json", dir), "utf8"));
const seen = new Set(), javascript = new Set();
function visit(id) {
  if (seen.has(id)) return;
  seen.add(id);
  const entry = manifest[id];
  assert.ok(entry, `Vite manifest girdisi eksik: ${id}`);
  if (entry.file.endsWith(".js")) javascript.add(entry.file);
  for (const dependency of entry.imports ?? []) visit(dependency);
}
visit("index.html");
const optional = ["DynamicHologram3D", "LampHorizontalSection", "HudGameStudio", "LocalImageStudio"];
for (const name of optional) {
  const id = join("src", "components", name + ".tsx").replaceAll("\\", "/");
  assert.ok(manifest[id]?.isDynamicEntry && !seen.has(id), `Başlangıçtan ayrılmayan parça: ${name}`);
}
const main = readFileSync(new URL(manifest["index.html"].file, dir));
const eagerGzip = [...javascript].reduce((total, file) => total + gzipSync(readFileSync(new URL(file, dir))).length, 0);
console.log(JSON.stringify({ mainRawBytes: main.length, eagerGzipBytes: eagerGzip, eagerJsEntries: javascript.size, optional }, null, 2));
