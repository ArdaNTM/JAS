import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { reviewContourPlate } from "../src/spatial/localContourPlate.ts";
import { startContourRevision } from "../src/spatial/localContourRevision.ts";
import { applyContourSpeech, reviewContourSpeech } from "../src/spatial/contourSpeechReview.ts";

const initial = () => ({
  base: startContourRevision(reviewContourPlate("0; 0\n40,25; 0\n40,25; 30\n20; 12\n0; 30", "4,5").plate),
  index: 2,
  source: { source: "microphone", text: "Seçili köşeyi X 54 Y 36 santimetreye taşı." },
});

test("corrected speech creates only a current source and vertex scoped proposal", () => {
  const scope = initial();
  assert.equal(reviewContourSpeech(scope, scope, scope.source.text), null);
  const words = scope.source.text.replace("santimetreye", "milimetreye");
  assert.equal(reviewContourSpeech(scope, scope, "2. köşeyi X 54 Y 36 mm ayarla"), null);
  assert.equal(reviewContourSpeech(scope, scope, words + "\nSohbete gönder"), null);
  const review = reviewContourSpeech(scope, scope, words);
  assert.deepEqual(review.review.plate.points[2], [5400, 3600]);
  assert.deepEqual(scope.base.current.points[2], [4025, 3000]);
  for (const replacement of [{ source: { ...scope.source } }, { index: 1 }, { base: initial().base }]) {
    const changed = { ...scope, ...replacement };
    assert.equal(reviewContourSpeech(changed, scope, words), null);
    assert.equal(applyContourSpeech(changed, review), changed.base);
  }
  assert.deepEqual(applyContourSpeech(scope, review).current.points[2], [5400, 3600]);
});

test("the product exposes opt-in Turkish copy only, with existing source, visible studio and independent apply", async () => {
  const [{ createElement: h }, { renderToStaticMarkup: render }, { createServer }] =
    await Promise.all([import("react"), import("react-dom/server"), import("vite")]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Review, ContourSpeechApproval: Approval } = await vite.ssrLoadModule("/src/components/ContourSpeechReview.tsx");
    const scope = initial(), onApply = () => assert.fail("Rendering must not apply anything");
    const html = render(h(Review, { scope, blocked: false, onApply }));
    assert.match(html, /Bekleyen ses metnini seçili köşe için incele/);
    assert.doesNotMatch(html, /santimetreye|<textarea|>Ses metnindeki köşe değişikliğini uygula|<video/);
    assert.match(render(h(Review, { scope, blocked: true, onApply })), /disabled="">Bekleyen ses metnini/);
    const approved = [], proposal = reviewContourSpeech(scope, scope, scope.source.text.replace("santimetreye", "milimetreye"));
    const approvalProps = { preview: proposal, onApply: value => approved.push(value) };
    const locked = Approval({ ...approvalProps, blocked: true });
    assert.equal(locked.props.children[1].props.disabled, true);
    locked.props.children[1].props.onClick();
    assert.deepEqual(approved, []);
    const active = Approval({ ...approvalProps, blocked: false });
    assert.match(render(active), /Kontur henüz değişmedi/);
    active.props.children[1].props.onClick();
    assert.deepEqual(approved, [proposal]);
    const rd = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
    assert.match(rd("App.tsx"), /contourVoiceSource=\{voiceReview\}/);
    assert.match(rd("components/SystemDrawer.tsx"), /DrawerImageVisibility\.Provider value=\{section === "image"\}/);
    assert.match(rd("components/LocalContourPlate.tsx"), /studioVisible && voiceSource && revision\.current && <ContourSpeechReview key=\{vertex\}/);
    assert.match(rd("components/LocalContourPlate.tsx"), /if \(!current \|\| !voiceSource \|\| !studioVisible \|\| blocked\) return false/);
    assert.match(rd("components/ContourSpeechReview.tsx"), /if \(!blocked\) onApply\(preview\)/);
    assert.doesNotMatch(rd("components/ContourSpeechReview.tsx"), /getUserMedia|fetch\(|clipboard|type="submit"/);
  } finally { await vite.close(); }
});
