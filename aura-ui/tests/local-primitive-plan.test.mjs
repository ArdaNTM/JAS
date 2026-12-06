import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { applyPrimitivePlan, emptyPlanHistory, makePrimitivePlan, reviewPrimitivePlan, undoPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";

const typed = "Mavi kutu 40 × 20 × 30 mm; merkez 0 × 10 × 0 mm\nSarı silindir 20 × 25 mm; merkez 0 × 32,5 × 0 mm";
const edit = typed.replace("40 × 20", "55 × 20").replace("0 × 32,5", "10 × 32,5");

test("bounded typed Turkish plan is explicit, rejects incomplete/overlapping rows and preserves undo", () => {
  const start = emptyPlanHistory();
  const review = reviewPrimitivePlan(start, typed);
  assert.equal(review.next.length, 2);
  assert.deepEqual(review.next[1].center, [0, 32.5, 0]);
  const first = applyPrimitivePlan(start, review);
  const second = applyPrimitivePlan(first, reviewPrimitivePlan(first, edit));
  assert.equal(start.current, null);
  assert.equal(second.current[0].dimensions[0], 55);
  assert.equal(applyPrimitivePlan(second, review), second);
  assert.equal(undoPrimitivePlan(second).current, first.current);
  for (const bad of [typed.split("\n")[0], typed + "\nDosyayı aç.", typed.replace("32,5", "22"),
    typed.replace("40 × 20 × 30", "40 × 20"), typed.replace("20 × 25", "20 × 25 × 1"),
    typed.replace("40", "201"), typed.replace("32,5", "251"), typed.replace(" mm", " cm")]) {
    assert.equal(reviewPrimitivePlan(start, bad), null);
  }
});

test("reopen actual exported revisions and measure scene dimensions and component centers (GLB meters)", async () => {
  const saved = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    const base = emptyPlanHistory();
    const first = applyPrimitivePlan(base, reviewPrimitivePlan(base, typed));
    const updated = applyPrimitivePlan(first, reviewPrimitivePlan(first, edit));
    const loader = new GLTFLoader();
    const reopen = async history => (await loader.parseAsync(await exportCreativeGlb(makePrimitivePlan(history.current)), "")).scene.children[0];
    const measure = dims => dims.toArray().map(value => Math.round(value * 10000) / 10);
    for (const [history, width, x] of [[updated, 55, 10], [undoPrimitivePlan(updated), 40, 0]]) {
      const result = await reopen(history);
      assert.equal(result.children.length, 2);
      assert.deepEqual(measure(new Box3().setFromObject(result, true).getSize(new Vector3())), [width, 45, 30]);
      const bounds = new Box3().setFromObject(result.children[1], true);
      assert.deepEqual(measure(bounds.getSize(new Vector3())), [20, 25, 20]);
      assert.deepEqual(measure(bounds.getCenter(new Vector3())), [x, 32.5, 0]);
    }
  } finally { if (saved === undefined) delete globalThis.FileReader; else globalThis.FileReader = saved; }
});

test("production Turkish module renders bounded entry and the actual orthographic review", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, PrimitivePlanPreview, SAMPLE_PRIMITIVE_PLAN } = await server.ssrLoadModule("/src/components/LocalPrimitivePlan.tsx");
    assert.equal(SAMPLE_PRIMITIVE_PLAN, typed);
    const initial = renderToStaticMarkup(createElement(Panel));
    assert.match(initial, /Türkçe parça planı/);
    assert.match(initial, /disabled="">Planı önizle/);
    assert.doesNotMatch(initial, /Parça planını uygula|GLB olarak indir/);
    const preview = renderToStaticMarkup(createElement(PrimitivePlanPreview, { parts: reviewPrimitivePlan(emptyPlanHistory(), typed).next }));
    assert.match(preview, /Ön görünüş \(ölçekli şema\)/);
    assert.match(preview, /Yan görünüş \(ölçekli şema\)/);
    assert.match(preview, /32,5/);
  } finally { await server.close(); }
});
