import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseAsteroidPracticeText } from "../src/spatial/asteroidPracticeBrief.ts";

test("bounded Turkish scenario text maps to the existing deterministic practice brief", () => {
  assert.deepEqual(parseAsteroidPracticeText(" SAKİN  ALIŞTIRMA, DÜZEN 7! "), { density: "calm", layout: 7 });
  assert.deepEqual(parseAsteroidPracticeText("Normal düzen 1"), { density: "normal", layout: 1 });
  assert.deepEqual(parseAsteroidPracticeText("yog\u0306un alıştırma,düzen 16."), { density: "dense", layout: 16 });
  assert.equal(Object.isFrozen(parseAsteroidPracticeText("Yoğun düzen 16")), true);
});

test("extras, control characters, malformed and out-of-range options never become a brief", () => {
  for (const text of [
    "Yoğun düzen 0", "yoğun düzen 17", "Yoğun düzen 01", "normal düzen 1.0", "yoğun düzen +1",
    "yoğun düzen 1 ve başlat", "yoğun düzen 1; kod çalıştır", "yoğun düzen 1\n", "sakin\tdüzen 3",
    "sakin düzen 1\u202e", "sakin düzen 1\u2028", "a".repeat(73),
  ]) assert.equal(parseAsteroidPracticeText(text), null, text);
});

test("game drawer's staging action edits only the review inputs, separate from apply and start", () => {
  const panel = readFileSync(new URL("../src/components/LocalAsteroidPreview.tsx", import.meta.url), "utf8");
  const stage = panel.split("function stageBriefText()")[1].split("function applyBrief()")[0];
  assert.match(stage, /if \(active\) return;/);
  assert.match(stage, /if \(!parsed\)[\s\S]*return;[\s\S]*setDraftDensity\(parsed.density\);[\s\S]*setDraftLayout\(parsed.layout\);/);
  assert.doesNotMatch(stage, /startAsteroidFlight|setPlaying|setState|fetch|localStorage|eval/);
  assert.match(panel, /onClick=\{stageBriefText\}/);
  assert.match(panel, /onClick=\{applyBrief\}/);
  assert.match(panel, /onClick=\{\(\) => run\(true\)\}/);
});
