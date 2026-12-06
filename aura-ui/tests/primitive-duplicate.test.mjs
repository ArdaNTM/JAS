import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { applyPrimitivePlan, emptyPlanHistory, reviewPrimitiveDuplicate, reviewPrimitivePlan, undoPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";

const initial = emptyPlanHistory();
const two = applyPrimitivePlan(initial, reviewPrimitivePlan(initial,
  "mavi kutu 20 × 12 × 10 mm; merkez -30 × 0 × 0 mm\nsarı silindir 10 × 12 mm; merkez 30 × 0 × 0 mm"));

test("copy appends a separately placed part; stale preview, overlap and invalid inputs cannot apply", () => {
  const valid = ["−7,25", "32", "0"];
  assert.equal(reviewPrimitiveDuplicate(two, "parca-3", valid).kind, "part");
  assert.equal(reviewPrimitiveDuplicate(two, "parca-2", ["-30", "0", "0"]).kind, "overlap");
  for (const bad of ["50,555", "2e1", "+50", "±50", "2\n0", "", "251", "-251"]) {
    assert.equal(reviewPrimitiveDuplicate(two, "parca-2", [bad, "32", "0"]).kind, "position");
  }
  const plan = reviewPrimitiveDuplicate(two, "parca-2", valid);
  assert.equal(plan.kind, "ready");
  assert.equal(plan.newId, "parca-3");
  assert.deepEqual(plan.plan.next[2], { ...two.current[1], center: [-7.25, 32, 0] });
  assert.equal(two.current.length, 2);
  const added = applyPrimitivePlan(two, plan.plan);
  assert.equal(added.current[1], two.current[1]);
  const fourth = reviewPrimitiveDuplicate(added, "parca-3", ["-7,25", "32", "-10"]);
  assert.equal(fourth.kind, "ready"); // AABB boundaries touch only.
  const full = applyPrimitivePlan(added, fourth.plan);
  assert.equal(reviewPrimitiveDuplicate(full, "parca-1", valid).kind, "limit");
  const undone = undoPrimitivePlan(added);
  assert.equal(undone.current, two.current);
  assert.equal(applyPrimitivePlan(undone, plan.plan), undone);
});

test("production panel renders Turkish position controls but no add action before review", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel } = await vite.ssrLoadModule("/src/components/LocalPrimitivePlan.tsx");
    const html = renderToStaticMarkup(createElement(Panel, { appliedHistory: two }));
    for (const axis of ["X", "Y", "Z"]) assert.match(html, new RegExp(`Kopyanın ${axis} merkezi \\(mm\\)`));
    assert.match(html, /disabled=""[^>]*>Kopyayı önizle/);
    assert.doesNotMatch(html, /Kopyayı modele ekle/);
    assert.doesNotMatch(renderToStaticMarkup(createElement(Panel, { appliedHistory: initial })), /Kopyayı önizle/);
  } finally { await vite.close(); }
});
