import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { reviewPerforatedContourPlate } from "../src/spatial/localContourPlate.ts";
import { encodePerforatedPlateProject, readPerforatedPlateProject, MAX_PERFORATED_PROJECT_BYTES } from "../src/spatial/perforatedPlateProject.ts";

const reviewed = reviewPerforatedContourPlate("0;0\n80;0\n80;50\n0;50",
  "10,25;10\n25;10\n25;20\n10,25;20", "45;20\n65;20\n65;30\n45;30", "4,5");
const json = encodePerforatedPlateProject(reviewed.plate);
const file = raw => new File([typeof raw === "string" ? raw : JSON.stringify(raw)], "plaka.json");

test("portable project revalidates exact rings and topology and fails closed on unrelated or corrupted data", async () => {
  const reopened = await readPerforatedPlateProject(file(json));
  assert.deepEqual(reopened.plate, reviewed.plate);
  assert.match(reopened.rings[1], /10,25; 10/);
  assert.equal(encodePerforatedPlateProject(reopened.plate), json);
  assert.equal(reopened.surface.clean, true);
  const payload = JSON.parse(json);
  for (const invalid of [{ ...payload, version: 2 }, { ...payload, unit: "m" }, { ...payload, sourcePath: "C:\\private.txt" },
    { ...payload, schema: "aura-dekoratif-kontur" }, { ...payload, rings: [payload.rings[0], payload.rings[1], payload.rings[1]] },
    { ...payload, rings: [payload.rings[0], [[1000.5,1000],[2000,1100],[1000,2000]], payload.rings[2]] },
    { ...payload, rings: [payload.rings[0], payload.rings[1]] }, { ...payload, thickness: 4001 }]) {
    await assert.rejects(() => readPerforatedPlateProject(file(invalid)), /geçerli bir AURA/);
  }
  await assert.rejects(() => readPerforatedPlateProject(new File([new Uint8Array([0xff, 0xfe])], "plaka.json")), /geçerli/);
  await assert.rejects(() => readPerforatedPlateProject({ name: "plaka.json", size: MAX_PERFORATED_PROJECT_BYTES + 1,
    slice: () => assert.fail("out-of-bound file cannot be read") }), /2 KiB/);
});

test("production Turkish project controls preview but never replace or export without a separate action", async () => {
  const [{ createElement: h }, { renderToStaticMarkup: render }, { createServer }] =
    await Promise.all([import("react"), import("react-dom/server"), import("vite")]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, PerforatedProjectPreview: Preview } = await vite.ssrLoadModule("/src/components/LocalPerforatedPlate.tsx");
    const initial = render(h(Panel));
    assert.match(initial, /Yerel delikli plaka projesini aç/);
    assert.doesNotMatch(initial, /Bu dosyayı düzenleme taslağına al|Düzenlenebilir delikli plaka projesini indir/);
    const selected = await readPerforatedPlateProject(file(json));
    const preview = render(h(Preview, { project: selected, onApply: () => assert.fail(), onDiscard: () => assert.fail() }));
    assert.match(preview, /Mevcut taslak değişmedi/);
    assert.match(preview, /fill-rule="evenodd"/);
    assert.match(preview, /Bu dosyayı düzenleme taslağına al/);
    assert.doesNotMatch(preview, /GLB olarak indir/);
    const src = readFileSync(new URL("../src/components/LocalPerforatedPlate.tsx", import.meta.url), "utf8");
    assert.match(src, /if \(job === reading\.current\) setProject\(/);
    assert.match(src, /if \(project\.job !== reading\.current \|\| !canAct\(\)\) return/);
  } finally { await vite.close(); }
});
