import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hologramIntentStatus, parseHologramIntent } from "../src/components/hologramIntent.ts";

test("natural Turkish expressions resolve to explicit scene actions", () => {
  assert.deepEqual(parseHologramIntent("Hey AURA, lütfen motoru parçalarına ayır!"), { action: "split", subject: "motor" });
  assert.deepEqual(parseHologramIntent("Odayı parçalarına ayırır mısın?"), { action: "split", subject: "room" });
  assert.deepEqual(parseHologramIntent("Modeli eski haline getir."), { action: "assemble", subject: null });
  assert.deepEqual(parseHologramIntent("Enerji akışını göster"), { action: "show-flow", subject: null });
  assert.deepEqual(parseHologramIntent("Motor animasyonunu duraklat"), { action: "pause-animation", subject: null });
});

test("questions about other features, quoted or compound demands never become scene controls", () => {
  for (const input of ["Bugün ne yapacağım?", "Sistemi tara", "Motoru çalıştır", "motoru parçalarına ayırma",
    '"motoru parçalarına ayır"', "motoru parçalarına ayır ve uygulamayı kapat",
    "motoru parçalarına ayır\nve sonra devam et", "bana motoru nasıl parçalara ayıracağımı anlat"]) {
    assert.equal(parseHologramIntent(input), null, input);
  }
});

test("model and renderer scope resist stale or mismatched intent", () => {
  const split = parseHologramIntent("Motoru parçalarına ayır");
  assert.equal(hologramIntentStatus(split, null), "no-scene");
  assert.equal(hologramIntentStatus(split, "room-v1"), "wrong-scene");
  assert.equal(hologramIntentStatus(split, "motor-v1"), "ready");
  assert.equal(hologramIntentStatus(parseHologramIntent("Akışı göster"), "house-v1"), "requires-engine");
});

test("scene intent enters only the explicit submit route and the 3D component", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const submit = app.slice(app.indexOf("  function handleSubmit("), app.indexOf("  const coreStatus"));
  assert.match(submit, /parseHologramIntent\(text\)/);
  assert.match(submit, /hologramControls\.current\?\.perform/);
  assert.match(submit, /\} else \{\s+void executeDirective\(text\)/);
});

test("Turkish zoom and rotation commands are exact, scoped scene shortcuts", () => {
  for (const [phrase, action, subject] of [
    ["Modeli biraz yakınlaştır", "zoom-in", null],
    ["Evi uzaklaştırır mısın?", "zoom-out", "house"],
    ["Motoru sola çevir", "rotate-left", "motor"],
    ["Hey AURA, karakteri sağa döndürür müsün?", "rotate-right", "character"],
  ]) assert.deepEqual(parseHologramIntent(phrase), {action,subject});
  for (const phrase of ["Kamerayı yakınlaştır", "Sağa döndürme", "Modeli sağa döndür ve notu kaydet", "Modeli nasıl yakınlaştırırım?"]) {
    assert.equal(parseHologramIntent(phrase),null);
  }
  assert.equal(hologramIntentStatus(parseHologramIntent("Evi biraz yakınlaştır"),"motor-v1"),"wrong-scene");
});

test("standard Turkish view requests stay scoped to the named scene", () => {
  for (const [phrase, action, subject] of [
    ["Modeli önden göster", "view-front", null],
    ["Hey AURA, evi yandan göster!", "view-side", "house"],
    ["Robotu üstten göster", "view-top", "character"],
    ["Lambayı üstten göster", "view-top", "lamp"],
  ]) assert.deepEqual(parseHologramIntent(phrase), { action, subject });
  assert.equal(parseHologramIntent("Önden göster ve dosyayı aç"), null);
  assert.equal(hologramIntentStatus(parseHologramIntent("Üstten göster"), "motor-v1"), "requires-design");
  assert.equal(hologramIntentStatus(parseHologramIntent("Lambayı üstten göster"), "toy-robot-v1"), "wrong-scene");
  assert.equal(hologramIntentStatus(parseHologramIntent("Robotu üstten göster"), "toy-robot-v1"), "ready");
});

test("view buttons and submitted commands share scene-only orientation, with guarded disposal", async () => {
  const { creativeViewPresets } = await import("../src/components/creativeViewPreset.ts");
  assert.deepEqual(Object.values(creativeViewPresets).map(({x,y}) => [x,y]), [[0,0],[0,-Math.PI/2],[Math.PI/2,0]]);
  const component = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(component, /case "view-front": case "view-side": case "view-top": return applyCreativeView.current\(action\)/);
  assert.match(component, /applyCreativeView.current = view => \{\n\s+if \(disposed \|\| !active \|\| !creative\) return false;[\s\S]*?model.rotation.set\(x, y, 0\);\s+return true;/);
  assert.match(component, /onClick=\{\(\) => applyCreativeView.current\(view\)\}/);
});

test("Turkish case-aware scene phrases resolve without treating nouns as interchangeable", () => {
  for (const [phrase, action, subject] of [
    ["Hey AURA, lütfen eve biraz yaklaşır mısın?", "zoom-in", "house"],
    ["MODELİN ÖN GÖRÜNÜŞÜNÜ GÖSTER", "view-front", null],
    ["Odanın yan görünüşünü açar mısın?", "view-side", "room"],
    ["Lambadan biraz uzaklaş, lütfen.", "zoom-out", "lamp"],
    ["Rölyefin üst görünüşünü göster", "view-top", "relief"],
    ["Rölyefi sağa çevir", "rotate-right", "relief"],
    ["Robotun üst görünüşünü aç", "view-top", "character"],
  ]) assert.deepEqual(parseHologramIntent(phrase), { action, subject });
  assert.equal(hologramIntentStatus(parseHologramIntent("Rölyefin üst görünüşünü göster"), "house-v1"), "wrong-scene");
  assert.equal(hologramIntentStatus(parseHologramIntent("Rölyefin üst görünüşünü göster"), "relief-v1"), "ready");
  assert.equal(hologramIntentStatus(parseHologramIntent("Robotun üst görünüşünü aç"), "toy-robot-v1"), "ready");
  assert.equal(hologramIntentStatus(parseHologramIntent("Motorun ön görünüşünü aç"), "motor-v1"), "requires-design");
  assert.equal(hologramIntentStatus(parseHologramIntent("Eve yaklaş"), null), "no-scene");
});

test("inflected scene commands reject ambiguity, physical requests and extra directives", () => {
  for (const phrase of [
    "Eve uzaklaş", "Evden yaklaş", "Evin görüşünü aç", "Evin ön görünüşünü ya da üst görünüşünü aç",
    "Kameraya yaklaş", "Arabaya yaklaş", "Lambaya yaklaşma", "Lambanın ön görünüşünü açma",
    "Lambanın ön görünüşünü aç ve mikrofona eriş", "Modelin görünüşünü aç", "Rölyefin üst görünüşünü açınca ne olur?",
    '"modelin üst görünüşünü aç"', "Lambadan uzaklaş\nve modeli kapat",
  ]) assert.equal(parseHologramIntent(phrase), null, phrase);
});
