import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { FURNITURE_CONTACT_TOLERANCE, makeFurnitureContact, parseFurnitureOffset, reviewFurnitureContact } from "../src/spatial/furnitureContact.ts";

test("the two authored solid stands use signed surfaces and a bounded symmetric tolerance", () => {
  for (const offset of [0, .0009, -.0009, .001, -.001]) assert.equal(reviewFurnitureContact(offset).state, "contact");
  for (const [offset, state] of [[.0011, "gap"], [-.0011, "overlap"], [.1, "gap"], [-.1, "overlap"]]) {
    const report = reviewFurnitureContact(offset);
    assert.ok(Math.abs(report.distance - offset) < 1e-10);
    assert.equal(report.state, state);
    assert.equal(report.tolerance, FURNITURE_CONTACT_TOLERANCE);
  }
  assert.equal(parseFurnitureOffset("Eksi sıfır virgül bir"), -.1);
  assert.equal(parseFurnitureOffset("−0,25"), -.25);
  assert.equal(parseFurnitureOffset("0,001"), .001);
  for (const input of ["", "NaN", "1e-1", "−0,26", "0,51", "0,1234", "0\n0,1", "0,1 mm"]) {
    assert.equal(parseFurnitureOffset(input), null);
  }
  assert.equal(makeFurnitureContact(Infinity), null);
  assert.equal(reviewFurnitureContact(-.3), null);
});

test("production Studio supplies a Turkish local measurement with visible tolerance and a signed result", async () => {
  const [{ createElement: h }, { renderToStaticMarkup: render }, { createServer }] =
    await Promise.all([import("react"), import("react-dom/server"), import("vite")]);
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Studio } = await server.ssrLoadModule("/src/components/LocalImageStudio.tsx");
    const { default: Panel, FurnitureContactReading } = await server.ssrLoadModule("/src/components/LocalFurnitureContact.tsx");
    assert.match(render(h(Studio)), /İki kürsünün temasını ölç/);
    const blocked = render(h(Panel, { blocked: true }));
    assert.match(blocked, /disabled="">Temas ölçümünü yap/);
    assert.doesNotMatch(blocked, /İşaretli yatay uzaklık/);
    const report = render(h(FurnitureContactReading, { report: reviewFurnitureContact(-.1) }));
    assert.match(report, /Çakışma/);
    assert.match(report, /-0,1 model birimi/);
    assert.match(report, /±0,001 model birimi/);
  } finally { await server.close(); }
});
