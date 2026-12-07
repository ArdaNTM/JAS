import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { stageVoiceReview } from "../src/voice/reviewTranscript.ts";
import { canonicalReviewedPrimitivePlan } from "../src/spatial/primitiveVoicePlan.ts";
import { applyPrimitivePlan, emptyPlanHistory, makePrimitivePlan, reviewPrimitivePlan, undoPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";

const spoken = "AURA, parça planı: Mavi kutu kırk çarpı yirmi çarpı otuz milimetre, merkez sıfır çarpı on çarpı sıfır milimetre. Sonraki parça: sarı silindir yirmi çarpı yirmi beş milimetre, merkez eksi beş çarpı otuz iki virgül beş çarpı sıfır milimetre.";
const canonical = "mavi kutu 40 × 20 × 30 mm; merkez 0 × 10 × 0 mm\nsarı silindir 20 × 25 mm; merkez -5 × 32,5 × 0 mm";
const named = "AURA, parça planı: Mavi kutunun genişliği kırk, yüksekliği yirmi, derinliği otuz milimetre; merkezi X sıfır, Y on, Z sıfır milimetre. Sonraki parça: sarı silindirin çapı yirmi, yüksekliği yirmi beş milimetre; merkezi X eksi beş, Y otuz iki virgül beş, Z sıfır milimetre.";
const misheard = spoken.replace("milimetre", "santimetre");

test("reviewed plans require one bounded Turkish instruction and explicit units/centers", () => {
  assert.equal(canonicalReviewedPrimitivePlan(spoken), canonical);
  assert.equal(canonicalReviewedPrimitivePlan(canonical), canonical);
  assert.equal(canonicalReviewedPrimitivePlan(spoken.replace("otuz iki virgül beş", "32 virgül elli")), canonical.replace("32,5", "32,50"));
  assert.equal(canonicalReviewedPrimitivePlan(spoken.replace("otuz iki virgül beş", "otuz üç virgül sıfır beş")), canonical.replace("32,5", "33,05"));
  assert.equal(canonicalReviewedPrimitivePlan(spoken.replace("kırk", "yüz yirmi bir")), canonical.replace("40 ×", "121 ×"));
  for (const bad of [misheard, spoken + " Sonra dosyayı aç.", spoken.replace("merkez ", ""),
    spoken.replace("Parça planı:", "").replace("parça planı:", ""), spoken.replace("kırk", "iki yüz bir"),
    spoken.replace("otuz iki virgül beş", "on"), spoken.replace("eksi beş", "iki yüz elli bir"),
    spoken.replace("otuz iki virgül beş", "otuz iki virgül beş altı yedi"), spoken.replace("merkez", "mer\u202ekez"),
    spoken.replace("milimetre,", "milimetre,\t"), spoken.replace("Sonraki parça:", "ve ayrıca:"),
    spoken.split(". Sonraki")[0], "a".repeat(851)]) assert.equal(canonicalReviewedPrimitivePlan(bad), null, bad);
});

test("spoken physical dimensions and labeled centers keep natural Turkish briefs bounded", () => {
  assert.equal(canonicalReviewedPrimitivePlan(named), canonical);
  assert.equal(canonicalReviewedPrimitivePlan(named.replaceAll(",", " ").replaceAll(";", " ")), canonical);
  assert.equal(canonicalReviewedPrimitivePlan(named.replace("eksi beş", "eksi sıfır virgül sıfır beş")), canonical.replace("-5", "-0,05"));
  assert.equal(canonicalReviewedPrimitivePlan(named.split(". Sonraki")[0] + ". Sonraki" + spoken.split(". Sonraki")[1]), canonical);
  for (const bad of [named.replace("yüksekliği yirmi,", ""),
    named.replace("Y on, Z sıfır", "Z sıfır, Y on"), named.replace("Y on, Z sıfır", "Y on, Y sıfır"),
    named.replace("X sıfır, Y on, Z sıfır", "X sıfır, Y on"), named.replace("X sıfır", "X eksi üç yüz"),
    named.replace("derinliği otuz milimetre", "derinliği otuz santimetre"),
    named.replace("genişliği kırk", "genişliği eksi kırk"),
    named.replace("derinliği otuz", "derinliği otuz, derinliği iki"),
    named.replace("yüksekliği yirmi,", "yüksekliği yirmi milimetre,"),
    named + " Sonra dışa aktar.", named.replace("X sıfır", "X sıfır\t"),
    named + named]) assert.equal(canonicalReviewedPrimitivePlan(bad), null, bad);
});

test("synthetic capture correction reaches preview, explicit application, real GLB reopen and undo", async () => {
  const review = stageVoiceReview(null, named.replace("milimetre", "santimetre"), "microphone");
  assert.equal(canonicalReviewedPrimitivePlan(review.text), null);
  const normalized = canonicalReviewedPrimitivePlan(review.text.replace("santimetre", "milimetre"));
  const blank = emptyPlanHistory();
  const baseline = applyPrimitivePlan(blank, reviewPrimitivePlan(blank, canonical.replace("40 ×", "50 ×")));
  const pending = reviewPrimitivePlan(baseline, normalized);
  assert.equal(baseline.current[0].dimensions[0], 50);
  assert.equal(pending.next[0].dimensions[0], 40);
  const applied = applyPrimitivePlan(baseline, pending);
  const undo = undoPrimitivePlan(applied);
  assert.equal(applyPrimitivePlan(undo, pending), undo);
  const previous = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    const loader = new GLTFLoader();
    const measure = dims => dims.toArray().map(value => Math.round(value * 10000) / 10);
    for (const [history, width] of [[applied, 40], [undo, 50]]) {
      const bytes = await exportCreativeGlb(makePrimitivePlan(history.current));
      const root = (await loader.parseAsync(bytes, "")).scene.children[0];
      assert.equal(root.children.length, 2);
      assert.deepEqual(measure(new Box3().setFromObject(root, true).getSize(new Vector3())), [width, 45, 30]);
      assert.deepEqual(measure(new Box3().setFromObject(root.children[1], true).getCenter(new Vector3())), [-5, 32.5, 0]);
    }
  } finally { if (previous === undefined) delete globalThis.FileReader; else globalThis.FileReader = previous; }
});

test("actual Turkish transcript review button is opt-in and disabled during busy states", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Review } = await server.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const { default: Plan } = await server.ssrLoadModule("/src/components/LocalPrimitivePlan.tsx");
    const render = (text, blocked) => renderToStaticMarkup(createElement(Review, {
      pending: stageVoiceReview(null, text, "microphone"), blocked, chatDraft: "", taskDraft: "", onChat() {}, onTask() {},
      onDiscard() {}, onShortcut() {}, onPrimitivePreview() { assert.fail("SSR cannot hand off"); },
    }));
    assert.doesNotMatch(render(misheard, false), /3B parça planını önizle/);
    assert.match(render(named, false), /class="astral-pill">3B parça planını önizle/);
    assert.match(render(named, true), /disabled="">3B parça planını önizle/);
    assert.match(render(spoken, false), /class="astral-pill">3B parça planını önizle/);
    assert.match(render(spoken, true), /disabled="">3B parça planını önizle/);
    const html = renderToStaticMarkup(createElement(Plan, { voiceInput: canonical, onVoiceInputUsed() {} }));
    assert.doesNotMatch(html, /Parça planını uygula|GLB olarak indir/);
    assert.match(html, /Sesle parça planı örneği/);
  } finally { await server.close(); }
});

test("App fences the explicit handoff, keeps chat/task untouched and discards the drawer inbox", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const callback = app.slice(app.indexOf("onPrimitivePreview="), app.indexOf("onShelfPreview="));
  assert.match(callback, /if \(!voiceReview \|\| blocked \|\| drawer\) return;/);
  assert.match(callback, /canonicalReviewedPrimitivePlan\(reviewed\)/);
  assert.match(callback, /setPrimitiveVoiceInput\(plan\); setVoiceReview\(null\); showDrawer\("image"\)/);
  assert.doesNotMatch(callback, /executeDirective|sendConversation|setCommand\(|setChatDraft\(|applyPrimitivePlan/);
  assert.match(app, /closeDrawer = useCallback\(\(\) => \{[^}]*setPrimitiveVoiceInput\(null\);\s*setPrimitiveVoicePart\(null\);\s*setFaceGapText\(null\);\s*setDrawer\(false\);\s*\}/);
  const plan = readFileSync(new URL("../src/components/LocalPrimitivePlan.tsx", import.meta.url), "utf8");
  assert.match(plan, /plan = blocked \? null : reviewPrimitivePlan\(history, voiceInput\)/);
  assert.match(plan, /onVoiceInputUsed\(voiceInput\)/);
  assert.match(plan, /const canApply = !blocked && review\?\.plan\.base === history/);
});
