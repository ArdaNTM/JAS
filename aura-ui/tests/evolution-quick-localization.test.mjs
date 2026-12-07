import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("desktop and spatial HUD share Turkish quick status and never reflect raw evolution errors", async () => {
  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  try {
    const { default: Status, evolutionPermissionHint, evolutionQuickError } =
      await vite.ssrLoadModule("/src/components/EvolutionQuickStatus.tsx");
    const { AuraApiError } = await vite.ssrLoadModule("/src/api/client.ts");
    const status = (state) => ({
      state: "RUNNING", scanned_candidates: 14, queued_packages: 3, active_count: 2,
      attestor_health: { state, last_error: "RAW_BACKEND_DETAIL" },
    });
    const markup = (value, busy) => renderToStaticMarkup(createElement("div", { title: evolutionPermissionHint },
      createElement(Status, { status: value, busy })));
    assert.match(markup(status("SCANNING")), /14 taranan · 3 kuyrukta · 2 etkin.*Doğrulayıcı: Tarama yapılıyor/);
    assert.match(markup(status("ERROR")), /Doğrulayıcı: Tarama hatası/);
    assert.match(markup(status("TOO_MANY_ERRORS")), /Doğrulayıcı: Durum bilinmiyor/);
    assert.match(markup(null), /Durum bilgisi yok/);
    assert.match(markup(status("SCANNING"), true), /Değişiklik bekleniyor/);
    assert.doesNotMatch(markup(status("SCANNING"), true), /14 taranan/);
    assert.match(markup(status("IDLE")), /AURA sahibinin izni ve bağımsız doğrulama gerekir/);
    assert.match(markup(status("IDLE")), /işlem izni göstermez/);
    assert.doesNotMatch(markup(status("SCANNING")) + markup(status("TOO_MANY_ERRORS")),
      /SCANNING|TOO_MANY_ERRORS|RAW_BACKEND_DETAIL|Owner|attestasyon/);
    for (const [cause, expected] of [
      [new AuraApiError("permission denied", 403), "Bu değişiklik için yetkin yok."],
      [new AuraApiError("core not ready", 503), "Kendini geliştirme şu anda kullanılamıyor."],
      [new Error("Failed to fetch"), "Kendini geliştirme durumu değiştirilemedi. Yeniden deneyebilirsin."],
    ]) assert.equal(evolutionQuickError(cause), expected);
    for (const path of ["src/App.tsx", "src/HudOverlay.tsx"]) {
      const entry = read(path);
      assert.match(entry, /<EvolutionQuickStatus status=\{/);
      assert.match(entry, /title=\{evolutionPermissionHint\}/);
      assert.match(entry, /setError\(evolutionQuickError\(cause\)\)/);
    }
  } finally { await vite.close(); }
});

test("HUD scan announcement is Turkish and scene styling is independent of translated names", () => {
  const overlay = read("src/HudOverlay.tsx");
  assert.match(overlay, /isPrimary && <span role="status" className="sr-only">\{scanning \? "Ekran inceleniyor…"/);
  assert.match(overlay, /className="hud-sweep" aria-hidden="true"/);
  const css = read("src/hud.css");
  assert.match(css, /\.hud-hologram \.astral-hologram-viewport/);
  assert.doesNotMatch(css, /\.hud-hologram \[aria-label/);
  assert.match(read("src/components/DynamicHologram3D.tsx"),
    /className="astral-hologram-host" role="region"\s+aria-label=\{`Etkileşimli 3B model:/);
});
