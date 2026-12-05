import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { applyLampRecipe, lampRecipeText, parseLampRecipe } from "../src/components/lampRecipe.ts";
import { changeLamp, lampDesignTitle, parseLampDesign } from "../src/components/lampDesign.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { measureAssembledScene } from "../src/components/creativeSceneExtents.ts";
import { prepareCreativeExport } from "../src/components/prepareCreativeExport.ts";

const standard = changeLamp(null, parseLampDesign("Bir masa lambası tasarla"));
const revised = [
  "Rengini mavi yap", "Modeli yüzde 20 büyüt", "Abajur genişliğini 1,10 model birimi yap",
  "Gövde yüksekliğini 1,50 model birimi yap", "Taban genişliğini 1,30 model birimi yap",
].reduce((state,text) => changeLamp(state, parseLampDesign(text)), standard);

test("recipe roundtrip is an editable local lamp matching mesh and actual export bytes", async () => {
  const reopened = applyLampRecipe(null, parseLampRecipe(lampRecipeText(revised.current)));
  assert.deepEqual(reopened.current, revised.current);
  assert.deepEqual(reopened.past, []);
  const extents = state => measureAssembledScene(makeCreativeScene("lamp-v1", lampDesignTitle(state.current)), ["Taban", "Gövde", "Abajur"]);
  assert.deepEqual(extents(reopened), extents(revised));
  const exports = await Promise.all([reopened,revised].map(state => prepareCreativeExport("lamp-v1", lampDesignTitle(state.current), "stl")));
  assert.deepEqual(exports[0].bytes, exports[1].bytes);
  const updated = applyLampRecipe(standard, reopened.current);
  assert.deepEqual(changeLamp(updated, {kind:"undo"}).current, standard.current);
  assert.equal(applyLampRecipe(updated, reopened.current), updated);
});

test("data-only allowlist rejects paths, commands, wrong schemas and out-of-range controls", () => {
  const fields = JSON.parse(lampRecipeText(revised.current));
  for (const patch of [{path:"x"}, {script:"x"}, {prototype:{}}, {format:"aura.v2"}, {color:"__proto__"},
    {scale:"120"}, {scale:201}, {shadeWidth:79}, {stemHeight:161}, {baseWidth:140.5}, {baseWidth:null}]) {
    assert.equal(parseLampRecipe(JSON.stringify({...fields,...patch})), null);
  }
  for (const input of ["[]", "123", "null", "{", " ".repeat(1100) + JSON.stringify(fields)]) assert.equal(parseLampRecipe(input), null);
});

test("actual drawer component shows copy/paste entry; a scene is opened only after separate review", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile:false, server:{middlewareMode:true,ws:false},
    appType:"custom", esbuild:{jsx:"automatic"},
  });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/LocalLampRecipe.tsx");
    const html = renderToStaticMarkup(React.createElement(Panel, {current: revised.current, blocked:false, onApply:() => assert.fail()}));
    assert.match(html, /Açık lambanın kopyalanabilir tasarım metni[\s\S]*aura.decorative-lamp.v1/);
    assert.match(html, /Lamba tasarım metnini yapıştır/);
    assert.doesNotMatch(html, /İncelenen tasarımı aç/);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /tools: <>\s*<LocalLampRecipe[\s\S]*?onApply=\{openReviewedLampRecipe\}/);
    assert.match(app, /function openReviewedLampRecipe[^\n]*\n\s*if \(blocked\) return false/);
  } finally { await server.close(); }
});
