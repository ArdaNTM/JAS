import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

test("the actual Owner readiness panel never advertises mobile activation", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  const windowBefore = globalThis.window;
  try {
    globalThis.window = { location: { hostname: "localhost", origin: "http://localhost" } };
    const { default: Panel } = await server.ssrLoadModule("/src/components/ActivationReadinessPanel.tsx");
    const { default: Boundary } = await server.ssrLoadModule("/src/components/MobileReadinessBoundary.tsx");
    const initial = renderToStaticMarkup(React.createElement(Panel));
    assert.match(initial, /Henüz geçerli bir yerel Core raporu gösterilmiyor/);
    const received = renderToStaticMarkup(React.createElement(Boundary, { localReportReceived: true }));
    assert.match(received, /Yerel Core raporu alındı/);
    for (const html of [initial, received]) {
      assert.match(html, /Telefon ve tablet erişimi · doğrulanmadı/);
      assert.equal((html.match(/Bu kontrolde doğrulanmadı/g) ?? []).length, 4);
      assert.match(html, /Şifreli bağlantı.*Kısa ömürlü oturum.*Cihaza özel Owner izni.*Erişimi geri alma/);
      assert.doesNotMatch(html, />Eşleştir<|>Bağlan<|>Bilet üret</);
    }
    const source = readFileSync(new URL("../src/components/ActivationReadinessPanel.tsx", import.meta.url), "utf8");
    assert.match(source, /<MobileReadinessBoundary localReportReceived=\{results !== null\}/);
    assert.equal((source.match(/await getActivationReadiness/g) ?? []).length, 1);
  } finally {
    if (windowBefore === undefined) delete globalThis.window;
    else globalThis.window = windowBefore;
    await server.close();
  }
});
