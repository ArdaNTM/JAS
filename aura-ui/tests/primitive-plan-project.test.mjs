import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { applyPrimitivePlan, emptyPlanHistory, makePrimitivePlan, reviewPrimitivePlan, undoPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { encodePrimitivePlanProject, readPrimitivePlanProject, MAX_PRIMITIVE_PROJECT_BYTES } from "../src/spatial/primitivePlanProject.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { canonicalReviewedPrimitivePlan } from "../src/spatial/primitiveVoicePlan.ts";

const blueprint = "mavi kutu 48 × 20 × 30 mm; merkez 0 × 10 × 0 mm\nsarı silindir 20 × 25 mm; merkez -5 × 32,5 × 0 mm";
const spoken = "Parça planı: Mavi kutu kırk sekiz çarpı yirmi çarpı otuz milimetre, merkez sıfır çarpı on çarpı sıfır milimetre. Sonraki parça: sarı silindir yirmi çarpı yirmi beş milimetre, merkez eksi beş çarpı otuz iki virgül beş çarpı sıfır milimetre.";
const file = (value, name = "örnek.json") => new File([typeof value === "string" ? value : JSON.stringify(value)], name);
const initial = () => {
  const blank = emptyPlanHistory();
  return applyPrimitivePlan(blank, reviewPrimitivePlan(blank, blueprint.replace("48 ×", "60 ×")));
};
const content = () => {
  const text = canonicalReviewedPrimitivePlan(spoken);
  return encodePrimitivePlanProject(reviewPrimitivePlan(emptyPlanHistory(), text).next);
};

test("actual file reopens a corrected Turkish voice scene, preserves current state before confirmation, and edited copies roundtrip", async () => {
  const before = initial();
  const saved = content();
  const selected = file(saved);
  assert.ok(selected.size < MAX_PRIMITIVE_PROJECT_BYTES);
  const loaded = await readPrimitivePlanProject(selected, before);
  assert.equal(loaded.text, blueprint);
  assert.equal(before.current[0].dimensions[0], 60);
  assert.equal(loaded.review.base, before);
  const stagedEdit = reviewPrimitivePlan(before, loaded.text.replace("48 ×", "52 ×"));
  const edited = applyPrimitivePlan(before, stagedEdit);
  assert.equal(applyPrimitivePlan(edited, loaded.review), edited);
  assert.equal(encodePrimitivePlanProject(loaded.review.next), saved);
  assert.equal((await readPrimitivePlanProject(file(encodePrimitivePlanProject(edited.current)), before)).review.next[0].dimensions[0], 52);
  const previous = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    const loader = new GLTFLoader();
    const roundMm = value => value.toArray().map(m => Math.round(m * 1e6) / 1e3);
    for (const [history, width] of [[applyPrimitivePlan(before, loaded.review), 48], [edited, 52], [undoPrimitivePlan(edited), 60]]) {
      const group = makePrimitivePlan(history.current);
      try {
        const { scene } = await loader.parseAsync(await exportCreativeGlb(group), "");
        const root = scene.children[0];
        assert.equal(root.children.length, 2);
        assert.match(root.children[1].name, /sarı_silindir|sarı silindir/);
        assert.deepEqual(roundMm(new Box3().setFromObject(root, true).getSize(new Vector3())), [width, 45, 30]);
        assert.deepEqual(roundMm(new Box3().setFromObject(root.children[1], true).getCenter(new Vector3())), [-5, 32.5, 0]);
      } finally { group.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
    }
  } finally { if (previous === undefined) delete globalThis.FileReader; else globalThis.FileReader = previous; }
});

test("strict size before read, UTF-8, type, shape, version, units, precision and non-overlap", async () => {
  const history = initial();
  const sample = JSON.parse(content());
  const wrapped = value => file({ ...sample, ...value });
  const partWith = (i, changes) => sample.parts.map((part, index) => index === i ? { ...part, ...changes } : part);
  await assert.rejects(readPrimitivePlanProject(file(content(), "komut.txt"), history), /JSON/);
  const invalidFiles = [
    file(""), file("s".repeat(1025)), file("{ bozuk"), new File([new Uint8Array([0xff])], "bozuk.json"),
    wrapped({ version: 2 }), wrapped({ unit: "cm" }), wrapped({ schema: "başka" }), wrapped({ history: [] }),
    wrapped({ parts: [sample.parts[0]] }), wrapped({ parts: Array(5).fill(sample.parts[0]) }),
    wrapped({ parts: partWith(0, { center: [251, 10, 0] }) }),
    wrapped({ parts: partWith(0, { center: [0, 10] }) }),
    wrapped({ parts: partWith(0, { dimensions: [48.001, 20, 30] }) }),
    wrapped({ parts: partWith(0, { dimensions: [201, 20, 30] }) }),
    wrapped({ parts: partWith(1, { dimensions: [20, 25, 21] }) }),
    wrapped({ parts: partWith(1, { center: [-5, 20, 0] }) }),
    wrapped({ parts: partWith(1, { color: "turuncu" }) }),
    wrapped({ parts: partWith(1, { path: "dosya.glb" }) }),
    wrapped({ parts: partWith(1, { center: ["-5", 32.5, 0] }) }),
  ];
  for (const invalid of invalidFiles) await assert.rejects(readPrimitivePlanProject(invalid, history));
  const oversized = file("ı".repeat(513));
  oversized.slice = () => assert.fail("over-budget File must not be read");
  await assert.rejects(readPrimitivePlanProject(oversized, history), /1 KiB/);
  const padded = savedFileAtBoundary();
  function savedFileAtBoundary() { return content() + " ".repeat(1024 - file(content()).size); }
  assert.equal(file(padded).size, 1024);
  assert.equal((await readPrimitivePlanProject(file(padded), history)).text, blueprint);
  assert.equal(history.current[0].dimensions[0], 60);
});

test("Turkish panel asks for a local file and never initially offers apply or project download", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/LocalPrimitivePlan.tsx");
    const html = renderToStaticMarkup(createElement(Panel, {}));
    assert.match(html, /Yerel AURA proje dosyasını aç/);
    assert.match(html, /type="file" accept=".json,application\/json"/);
    assert.doesNotMatch(html, /Parça planını uygula|düzenlenebilir proje olarak indir/);
    assert.match(renderToStaticMarkup(createElement(Panel, { blocked: true })), /type="file"[^>]+disabled=""/);
  } finally { await server.close(); }
});

test("the actual file handoff only stages current results; editor change and model commit invalidate pending reads", () => {
  const source = readFileSync(new URL("../src/components/LocalPrimitivePlan.tsx", import.meta.url), "utf8");
  const reader = source.slice(source.indexOf("async function openProject"), source.indexOf("function downloadProject"));
  assert.match(reader, /job === projectGeneration.current/);
  assert.match(reader, /setReview\(\{ plan: loaded.review, source: "file", text: loaded.text \}\)/);
  assert.doesNotMatch(reader, /setHistory|applyPrimitivePlan|fetch\(/);
  assert.match(source, /changeText\(value: string\) \{ cancelProjectRead\(\)/);
  assert.match(source, /commit\(next: typeof history(?:, keepSelection = false)?\) \{\s*cancelProjectRead\(\)/);
  assert.match(source, /if \(!blocked && review.plan.base === history\) changeText\(review.text\);/);
});
