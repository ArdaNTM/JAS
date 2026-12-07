import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { preview } from "vite";

// Serve only a completed local production build; no Core, account, token or proxy.
const root = fileURLToPath(new URL("../", import.meta.url));
const dir = new URL("../dist/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL(".vite/manifest.json", dir), "utf8"));
const server = await preview({
  root, configFile: false, preview: { host: "127.0.0.1", port: 0, strictPort: true },
});
try {
  const address = server.httpServer.address();
  assert.ok(address && typeof address !== "string" && address.address === "127.0.0.1");
  const base = "http://127.0.0.1:" + address.port + "/";
  const request = async resource => {
    const reply = await fetch(new URL(resource, base), { signal: AbortSignal.timeout(3000), redirect: "error" });
    assert.equal(reply.status, 200);
    return reply;
  };
  const page = await request("/");
  assert.match(page.headers.get("content-type") ?? "", /^text\/html/u);
  const html = await page.text();
  assert.match(html, /<html lang="tr-TR">/u);
  const entry = manifest["index.html"];
  assert.ok(html.includes('src="/' + entry.file + '"'));
  const keys = [entry, manifest["src/components/DynamicHologram3D.tsx"], manifest["src/components/LocalImageStudio.tsx"]];
  for (const [index, artifact] of keys.entries()) {
    assert.ok(artifact && /^assets\/[0-9A-Za-z_-]+\.js$/u.test(artifact.file));
    if (index) {
      assert.equal(artifact.isDynamicEntry, true);
      assert.ok(!html.includes("/" + artifact.file), "isteğe bağlı araç başlangıç HTML’ine eklenmemeli");
    }
    const asset = await request(artifact.file);
    assert.match(asset.headers.get("content-type") ?? "", /javascript/u);
    assert.deepEqual(Buffer.from(await asset.arrayBuffer()), await readFile(new URL(artifact.file, dir)));
  }
  console.log("Üretim HTML dili: tr-TR; ana JavaScript ve iki isteğe bağlı parça sunuldu.");
} finally {
  await server.close();
}
