import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("the production drawer and attestor card distinguish Turkish health, stale evidence and unreadable timestamps", async () => {
  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  try {
    const { default: Drawer } = await vite.ssrLoadModule("/src/components/SystemDrawer.tsx");
    const { default: Card } = await vite.ssrLoadModule("/src/components/AstralAttestorHealth.tsx");
    const drawer = renderToStaticMarkup(createElement(Drawer, { open: true, startSection: "system", sections: {}, onClose() {} }));
    assert.match(drawer, /BAĞIMSIZ DOĞRULAYICI.*Durum bilinmiyor.*Evrim durumu alınamadı/);
    const status = (state, last_error = "", heartbeat = 1700000010) => ({
      active_count: 2, queued_packages: 1,
      attestor_health: { state, last_error, heartbeat, last_success: 1700000000, last_renewal: 0 },
    });
    const markup = value => renderToStaticMarkup(createElement(Card, { status: value }));
    assert.match(markup(status("IDLE")), /data-healthy="true"[^>]+>Yeni tarama bekleniyor/);
    const stale = markup(status("STALE"));
    assert.match(stale, /data-healthy="false"[^>]+>Yaşam sinyali gecikti/);
    assert.match(stale, /Son yaşam sinyali<\/dt><dd><time dateTime="2023-11-14T22:13:30.000Z"/);
    assert.match(stale, /Son başarılı tarama<\/dt><dd><time dateTime="2023-11-14T22:13:20.000Z"/);
    assert.match(stale, /Son yenileme<\/dt><dd>Kayıt yok/);
    assert.match(stale, /işlem izni göstermez/);
    assert.match(markup(status("DEGRADED")), /Tarama beklenenden uzun sürüyor/);
    const error = markup(status("SCANNING", "PermissionError", "1700000010"));
    assert.match(error, /data-healthy="false"[^>]+>Tarama yapılıyor/);
    assert.match(error, /son işlemde bir hata bildirdi/);
    assert.match(error, /Son yaşam sinyali<\/dt><dd>Kayıt yok/);
    assert.doesNotMatch(error, /PermissionError/);
    assert.match(markup(status("constructor")), /data-healthy="false"[^>]+>Durum bilinmiyor/);
    assert.match(markup(status("STOPPED", "", -10)), /Durduruldu.*Son yaşam sinyali<\/dt><dd>Kayıt yok/);
  } finally {
    await vite.close();
  }
});
