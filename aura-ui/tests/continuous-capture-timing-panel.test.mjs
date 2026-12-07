import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("the production continuous listening panel separates local browser phases from assistant reply latency", async () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<ContinuousCaptureTimingPanel active=\{continuousVoice.active\} timing=\{continuousVoice.captureTiming\}/);
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/ContinuousCaptureTimingPanel.tsx");
    const timing = { capture: "wav", selectedBy: "silence", endDetectionMs: 650, recordingFinalizeMs: 45,
      localRecognitionRoundTripMs: 321, totalMs: 1016 };
    const render = (active, sample) => renderToStaticMarkup(createElement(Panel, { active, timing: sample }));
    const html = render(true, timing);
    assert.match(html, /Yerel WAV yakalama · Duraklamada ayrılan parça/);
    assert.match(html, /Son algılanan sesten parçanın seçilmesine<\/dt><dd>650 ms<\/dd>/);
    assert.match(html, /Ses parçasını hazırlama<\/dt><dd>45 ms<\/dd>/);
    assert.match(html, /Yerel ses tanıma isteği ve yanıtı<\/dt><dd>321 ms<\/dd>/);
    assert.match(html, /Son algılanan sesten metin sonucuna<\/dt><dd>1016 ms<\/dd>/);
    assert.match(html, /önceki parça işlenirken oluşan beklemeyi de içerebilir/);
    assert.match(html, /AURA yanıtını veya ilk duyulan sesi içermez/);
    assert.match(render(true, { ...timing, capture: "legacy", selectedBy: "limit" }), /Önceki yerel kayıt yolu · Süre sınırında ayrılan parça/);
    assert.equal(render(false, timing), "");
    assert.equal(render(true, null), "");
  } finally { await server.close(); }
});
