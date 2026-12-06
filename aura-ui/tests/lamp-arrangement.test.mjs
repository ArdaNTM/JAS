import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { changeLamp, lampDesignTitle, parseLampDesign } from "../src/components/lampDesign.ts";

test("specific Turkish arrangement commands only change this lamp revision", () => {
  const command = parseLampDesign("Hey Aura, lambanın parçalarını ayır!");
  assert.equal(parseLampDesign("Lambanın parçalarını ayır ve yükle"), null);
  assert.equal(changeLamp(null, command), null);
  const base = changeLamp(null, parseLampDesign("Bir sarı masa lambası tasarla"));
  const separated = changeLamp(base, command);
  assert.match(lampDesignTitle(separated.current), /parçalar ayrı$/);
  assert.equal(changeLamp(separated, command), separated);
  const blue = changeLamp(separated, parseLampDesign("Rengini mavi yap"));
  assert.equal(blue.current.arrangement, "separated");
  const joined = changeLamp(blue, parseLampDesign("Lambanın parçalarını birleştir"));
  assert.equal(joined.current.color, "mavi");
  assert.doesNotMatch(lampDesignTitle(joined.current), /parçalar ayrı/);
  assert.equal(changeLamp(joined, { kind: "undo" }).current, blue.current);
});

test("production arrangement controls gate both non-submit Turkish operations", async () => {
  const [{ createServer }, { createElement }, { renderToStaticMarkup }] = await Promise.all([
    import("vite"), import("react"), import("react-dom/server"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Controls } = await vite.ssrLoadModule("/src/components/LampArrangementControls.tsx");
    const calls = [];
    const props = { arrangement: "assembled", blocked: false, onChange: value => calls.push(value) };
    const assembled = renderToStaticMarkup(createElement(Controls, props));
    assert.match(assembled, /Parçalar başlangıç konumunda/);
    const separated = renderToStaticMarkup(createElement(Controls, { ...props, arrangement: "separated" }));
    assert.match(separated, /Parçalar ayrı konumda/);
    assert.match(separated, /type="button" disabled="">Lambanın parçalarını ayır/);
    for (const [options, buttons] of [[props, [1,2]], [{ ...props, blocked: true }, [1,2]],
      [{ ...props, arrangement: "separated" }, [1,2]]]) {
      for (const button of buttons) Controls(options).props.children[button].props.onClick();
    }
    assert.deepEqual(calls, ["separated", "assembled"]);
    const src = file => readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
    assert.match(src("App.tsx"), /lampAction\?\.kind === "arrangement" && \(!lampOpen \|\| !lampHistory\)[\s\S]*?return;/);
    assert.match(src("App.tsx"), /<LampArrangementControls arrangement=\{lampHistory.current.arrangement/);
    assert.match(src("components/DynamicHologram3D.tsx"), /creative === "lamp-v1" && !lampIsSeparated &&/);
  } finally { await vite.close(); }
});
