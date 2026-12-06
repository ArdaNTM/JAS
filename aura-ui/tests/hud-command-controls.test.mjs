import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { activeHudCaptureSession, describeHudBriefingRows, hudRequestError, HudRequestFailure } from "../src/components/hudCommandState.ts";

test("the native HUD no longer treats a depleted or expired explicit capture session as active", () => {
  const armed = { token: "never rendered", remaining: 3, until: 1000 };
  assert.equal(activeHudCaptureSession(armed, 999), armed);
  assert.equal(activeHudCaptureSession(armed, 1000), null);
  assert.equal(activeHudCaptureSession({ ...armed, remaining: 0 }, 999), null);
  assert.equal(activeHudCaptureSession(null, 999), null);
  assert.equal(activeHudCaptureSession({ ...armed, until: NaN }, 999), null);
  for (const [status, message] of [
    [403, "Bu işleme izin verilmedi."],
    [503, "AURA Çekirdeği bu işlemi şu anda yapamıyor."],
    [422, "İşlem tamamlanamadı. Yeniden deneyebilirsin."],
  ]) {
    const error = hudRequestError(status);
    assert.ok(error instanceof HudRequestFailure);
    assert.equal(error.message, message);
  }
  const overlay = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
  assert.match(overlay, /window.setTimeout\(\s*\(\) => setTrusted\(current => current === trusted \? null : current\)/);
  assert.match(overlay, /window.clearTimeout\(timer\)/);
  assert.match(overlay, /isPrimary && scene\?\.interactive && <HudCommandControls/);
  assert.doesNotMatch(overlay, /attestor_health\?\.last_error|payload\.detail|ScreenRead HTTP|TRUSTED CAPTURE ACTIVE/);
});

test("production HUD renders natural Turkish distinctions for both states, and only explicit controls dispatch", async () => {
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Status } = await server.ssrLoadModule("/src/components/HudDisplayStatus.tsx");
    const display = (index, total, primary, layerAvailable = true) => renderToStaticMarkup(createElement(Status,
      { layerAvailable, position: { index, total }, primary }));
    assert.match(display(2, 2, true), /Ana ekran · 2\/2/);
    assert.match(display(1, 2, false), /Ek ekran · 1\/2/);
    assert.match(display(1, 2, false), /Bu sayı Windows ekran numarası değildir/);
    assert.doesNotMatch(display(3, 2, true) + display(0, 0, false) + display(1, 2, undefined), /Ana ekran|Ek ekran/);
    assert.match(display(1, 2, true, false), /ÇEKİRDEK BEKLENİYOR/);
    assert.doesNotMatch(display(1, 2, true, false), /Ana ekran/);
    const overlay = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
    assert.match(overlay, /<HudDisplayStatus[^>]+position=\{scene\?\.displayPosition\}/);
    assert.doesNotMatch(overlay, /EKRAN " \+ scene\.displayId/);
    const { default: Controls } = await server.ssrLoadModule("/src/components/HudCommandControls.tsx");
    const { astralAttestorLabel } = await server.ssrLoadModule("/src/components/AstralAttestorHealth.tsx");
    assert.equal(astralAttestorLabel("STALE"), "Yaşam sinyali gecikti");
    assert.equal(astralAttestorLabel("constructor"), "Durum bilinmiyor");
    const actions = [];
    const props = { topic: "Mavi ev", question: "Pencere nerede?", scanning: false, recording: false, wakeActive: false, error: "",
      ...Object.fromEntries(["Close","Topic","Question","Image","Hologram","Game","Briefing","Read","Session","Record","Wake"]
        .map(name => ["on"+name, (...args) => actions.push([name,...args])])) };
    const reset = renderToStaticMarkup(createElement(Controls, props));
    assert.match(reset, /Onayla ve ekranı oku/);
    assert.match(reset, /Ekran okuma oturumu aç \(90 saniye, en fazla 3 okuma\)/);
    assert.match(reset, /Ekran okuma için ayrı onay gerekir/);
    const armed = renderToStaticMarkup(createElement(Controls, { ...props, scanning: true, sessionRemaining: 2,
      recording: true, wakeActive: true, error: hudRequestError(403).message }));
    assert.match(armed, /<button[^>]+disabled=""[^>]*>Ekran inceleniyor…/);
    assert.match(armed, /oturumunu bitir \(2 okuma kaldı\)/);
    assert.match(armed, /Uyandırma dinlemesi açık; ses yerelde tanınıyor/);
    assert.match(armed, /role="alert"[^>]*>Bu işleme izin verilmedi/);
    assert.doesNotMatch(armed + reset, /SCREENREAD|TRUSTED SESSION|SPATIAL CONTROL|MIC OFF|SCANNING/);
    assert.deepEqual(actions, []);
    function all(value, type) {
      if (Array.isArray(value)) return value.flatMap(item => all(item, type));
      if (!isValidElement(value)) return [];
      return [...(value.type === type ? [value] : []), ...all(value.props.children, type)];
    }
    const model = Controls(props);
    all(model, "button").forEach(button => button.props.onClick());
    all(model, "input")[1].props.onChange({ currentTarget: { value: "Ekrandaki çizgi nerede?" } });
    assert.deepEqual(actions.map(action => action[0]), ["Close","Image","Hologram","Game","Briefing","Read","Session","Record","Wake","Question"]);
    assert.equal(actions.at(-1)[1], "Ekrandaki çizgi nerede?");
  } finally { await server.close(); }
});


test("native briefing translates authoritative states and reasons without rewriting user goals", () => {
  const rows = [
    { goal: "Keep API task in English", state: "running" },
    { goal: "Dosyayı incele", state: "blocked", reason: "dependency" },
    { goal: "Raporu yaz", state: "failed", reason: "failed" },
    { goal: "Toplantıya hazırlan", state: "ready", reason: "overdue" },
    { goal: "Gözden geçir", state: "constructor", reason: "INTERNAL_TRACE" },
    {},
  ];
  assert.equal(describeHudBriefingRows(rows), [
    "Keep API task in English · Sürüyor",
    "Dosyayı incele · Engellendi · Başka bir görev bekleniyor",
    "Raporu yaz · Başarısız",
    "Toplantıya hazırlan · Başlamaya hazır · Son tarih geçti",
    "Gözden geçir · Görev durumu bilinmiyor · Uyarı nedeni bilinmiyor",
  ].join("\n"));
  assert.equal(describeHudBriefingRows(Array(13).fill(rows[0])).split("\n").length, 12);
  assert.equal(describeHudBriefingRows([]), "Kayıt yok.");
});
