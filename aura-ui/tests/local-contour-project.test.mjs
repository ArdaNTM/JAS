import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { reviewContourPlate } from "../src/spatial/localContourPlate.ts";
import { encodeContourProject, readContourProject, MAX_CONTOUR_PROJECT_BYTES } from "../src/spatial/localContourProject.ts";
import { emptyPlanHistory, reviewPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { encodePrimitivePlanProject } from "../src/spatial/primitivePlanProject.ts";

const display = reviewContourPlate("0; 0\n40,25; 0\n40,25; 30\n20; 12\n0; 30", "4,5");
const json = encodeContourProject(display.plate);
const file = raw => new File([typeof raw === "string" ? raw : JSON.stringify(raw)], "kontur.json");
const original = JSON.parse(json);

test("portable contour keeps exact normalized order and disables unrelated schema or executable data", async () => {
  const reopened = await readContourProject(file(json));
  assert.deepEqual(reopened.plate, display.plate);
  assert.match(reopened.pointsText, /40,25; 0/);
  assert.equal(reopened.depthText, "4,5");
  assert.equal(encodeContourProject(reopened.plate), json);
  const fixture = reviewPrimitivePlan(emptyPlanHistory(), "mavi kutu 20 × 20 × 20 mm; merkez 0 × 0 × 0 mm\nsarı kutu 20 × 20 × 20 mm; merkez 40 × 0 × 0 mm");
  const legacy = encodePrimitivePlanProject(fixture.next);
  for (const bad of [legacy, { ...original, version: 2 },
    { ...original, unit: "m" }, { ...original, points: [[0, 0], [100.1, 0], [0, 100]] },
    { ...original, points: [[0, 0], [4000, 3000], [0, 3000], [4000, 0]] }, { ...original, thickness: 4001 }]) {
    await assert.rejects(() => readContourProject(file(bad)), /geçerli bir AURA kontur projesi/);
  }
  await assert.rejects(() => readContourProject(file({ ...original, sourcePath: "örnek" })), /geometri dışında alanlar/);
  await assert.rejects(() => readContourProject(new File([new Uint8Array([0xff, 0xfe])], "kontur.json")), /geçerli/);
  await assert.rejects(() => readContourProject({ name: "kontur.json", size: MAX_CONTOUR_PROJECT_BYTES + 1,
    slice: () => assert.fail("over-limit file cannot be read") }), /1 KiB/);
});

test("production contour entry offers file selection without applying or exporting before review", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel } = await vite.ssrLoadModule("/src/components/LocalContourPlate.tsx");
    const html = renderToStaticMarkup(createElement(Panel));
    assert.match(html, /Yerel kontur projesini aç/);
    assert.match(html, /type="file" accept=".json,application\/json"/);
    assert.doesNotMatch(html, /Mevcut taslağı bu dosyayla değiştir|Düzenlenebilir kontur projesini indir/);
    const source = readFileSync(new URL("../src/components/LocalContourPlate.tsx", import.meta.url), "utf8");
    assert.match(source, /if \(job === readGeneration\.current && projectScope\.current\) setProject\(\{ job, loaded \}\)/);
    assert.match(source, /function clear\(\) \{ discardProject\(\)/);
  } finally { await vite.close(); }
});

test("production contour rejects extra metadata without applying old or hidden previews", async () => {
  const { checkContourProjectGuard } = await import("../benchmarks/contour-project-guard-evidence.mjs");
  await checkContourProjectGuard();
});

test("only the applied visible contour can save a real reopened GLB; hidden work cannot publish", async () => {
  const { checkContourRetiredExport } = await import("../benchmarks/contour-project-guard-evidence.mjs");
  assert.deepEqual(await checkContourRetiredExport(), {
    staleDownloadRejected: true, savedCopies: 1, reopenedGlbMm: [45, 24, 6],
  });
});
