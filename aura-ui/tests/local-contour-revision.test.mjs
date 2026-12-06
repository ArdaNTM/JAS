import { reviewContourVertexCommand } from "../src/spatial/contourVertexCommand.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { reviewContourPlate } from "../src/spatial/localContourPlate.ts";
import { applyContourVertex, reviewContourVertex, startContourRevision, stepContourRevision } from "../src/spatial/localContourRevision.ts";

const initial = () => startContourRevision(reviewContourPlate("0; 0\n40,25; 0\n40,25; 30\n20; 12\n0; 30", "4,5").plate);

test("only explicit current-revision edits move the selected coordinate, with stable order and bounded undo", () => {
  const base = initial();
  assert.equal(reviewContourVertex(base, 2, "40,25", "30").kind, "unchanged");
  assert.equal(reviewContourVertex(base, 2, "0", "0").kind, "invalid");
  assert.equal(reviewContourVertex(base, 2, "1; 2", "30").kind, "invalid");
  assert.equal(reviewContourVertex(base, 2, "40,251", "30").kind, "invalid");
  assert.equal(reviewContourVertex(base, 2, "25", "-15").kind, "invalid");
  const triangle = startContourRevision(reviewContourPlate("0; 0\n10; 0\n0; 10", "4").plate);
  assert.equal(reviewContourVertex(triangle, 2, "0", "−10").kind, "invalid"); // don't silently reorder vertices
  const proposed = reviewContourVertex(base, 2, "50,25", "34,75");
  assert.deepEqual(base.current.points[2], [4025, 3000]);
  const applied = applyContourVertex(base, proposed);
  assert.deepEqual(applied.current.points[2], [5025, 3475]);
  assert.equal(applyContourVertex(applied, proposed), applied);
  const undone = stepContourRevision(applied, "undo");
  assert.equal(undone.current, base.current);
  assert.equal(applyContourVertex(undone, proposed), undone);
  assert.equal(stepContourRevision(undone, "redo").current, applied.current);
  assert.equal(applyContourVertex(undone, reviewContourVertex(undone, 2, "51", "33")).future.length, 0);
  let many = base;
  for (let x = 41; x < 58; x++) many = applyContourVertex(many, reviewContourVertex(many, 2, String(x), "30"));
  assert.equal(many.past.length, 12);
});

test("Turkish command requires one explicit selected corner and one bounded X/Y operation", () => {
  const base = initial();
  const raw = "Seçili köşeyi X elli virgül yirmi beş Y otuz dört virgül yetmiş beş milimetreye taşı.";
  const parsed = reviewContourVertexCommand(base, 2, raw);
  assert.equal(parsed.kind, "coordinates");
  assert.deepEqual(parsed.review.plate.points[2], [5025, 3475]);
  assert.equal(reviewContourVertexCommand(base, 1, "3. köşeyi X 50,25 Y 34,75 mm ayarla").kind, "target");
  assert.equal(reviewContourVertexCommand(base, 2, "Seçili köşeyi X 999 Y 10 mm ayarla").review.kind, "invalid");
  assert.equal(reviewContourVertexCommand(base, 2, "Seçili köşeyi X eksi sıfır virgül beş Y 34,75 mm ayarla").x, "-0,5");
  for (const bad of [raw + " ve gönder", raw.replace("milimetreye", "santimetreye"), raw.replace("X", "Y"),
    raw.replace("Seçili", "Her"), raw.replace(" Y ", "\n Y "), raw.replace("X", "X\u200b")]) {
    assert.equal(reviewContourVertexCommand(base, 2, bad).kind, "format");
  }
});

test("production vertex controls show the selected Turkish coordinates and require a separate apply", async () => {
  const [{ createElement: h }, { renderToStaticMarkup }, { createServer }] =
    await Promise.all([import("react"), import("react-dom/server"), import("vite")]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { ContourVertexControls } = await vite.ssrLoadModule("/src/components/LocalContourPlate.tsx");
    const base = initial(), proposed = reviewContourVertex(base, 2, "50,25", "34,75");
    const common = { plate: base.current, vertex: 2, vertexX: "50,25", vertexY: "34,75", revisionNote: "",
      canUndo: false, canRedo: false, command: "Seçili köşeyi X 50,25 Y 34,75 mm ayarla",
      onCommand() {}, onCommandPreview() {} };
    const cold = renderToStaticMarkup(h(ContourVertexControls, { ...common, vertexPreview: null }));
    assert.match(cold, /Köşe değişikliğini önizle/);
    assert.match(cold, /Türkçe komutla köşe konumu/);
    assert.match(cold, /Komutu önizle/);
    assert.doesNotMatch(cold, />Köşe değişikliğini uygula</);
    assert.match(cold, /disabled="">Köşe değişikliğini geri al/);
    const review = renderToStaticMarkup(h(ContourVertexControls, { ...common, vertexPreview: proposed }));
    assert.match(review, /Kontur henüz değişmedi/);
    assert.match(review, /X 50,25 mm, Y 34,75 mm/);
    assert.match(review, /Köşe değişikliğini uygula/);
    assert.match(review, /<circle cx="5025" cy="-3475"/);
    assert.doesNotMatch(review, /<video/);
  } finally { await vite.close(); }
});
