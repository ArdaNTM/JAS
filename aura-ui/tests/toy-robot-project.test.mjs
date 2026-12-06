import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { changeToyRobot, parseToyRobotDesign } from "../src/components/toyRobotDesign.ts";
import { TOY_ARM_IDS, parseToyArmOperation } from "../src/components/toyArmOperation.ts";
import { MAX_TOY_PROJECT_BYTES, readToyRobotProject, serializeToyRobotProject } from "../src/components/toyRobotProject.ts";

const initial = () => changeToyRobot(null, parseToyRobotDesign("Bir mavi oyuncak robot tasarla"));
const file = data => new File([data], "test.json", { type: "application/json" });
const editable = () => {
  let history = initial();
  history = changeToyRobot(history, parseToyArmOperation("Sol kolu otuz derece kaldır"));
  history = changeToyRobot(history, parseToyRobotDesign("Robotu yüzde 20 büyüt"));
  return changeToyRobot(history, { kind: "undo" });
};

test("a local file reopens typed design and stable IDs with both undo and redo", async () => {
  const prior = editable();
  const data = serializeToyRobotProject(prior);
  assert.ok(data && new TextEncoder().encode(data).length <= MAX_TOY_PROJECT_BYTES);
  const reopened = await readToyRobotProject(file(data));
  assert.equal(reopened.kind, "ready");
  assert.deepEqual(reopened.history, prior);
  assert.notEqual(reopened.history, prior);
  assert.equal(serializeToyRobotProject(reopened.history), data);
  assert.deepEqual(Object.keys(reopened.history.current.arms), TOY_ARM_IDS);
  const scene = makeCreativeScene("toy-robot-v1", "Bu başlık tasarım verisi değil", {
    modelId: "toy-robot-v1", design: reopened.history.current,
  });
  const pivots = TOY_ARM_IDS.map(id => {
    let match;
    scene.traverse(object => { if (object.userData.partId === id) match = object; });
    return match;
  });
  assert.ok(pivots.every(Boolean));
  assert.ok(Math.abs(Math.abs(pivots[0].rotation.z) - Math.PI / 6) < 1e-10);
  assert.equal(Math.abs(pivots[1].rotation.z), 0);
  assert.equal(changeToyRobot(reopened.history, { kind: "undo" }).current.arms[TOY_ARM_IDS[0]], 0);
  assert.equal(changeToyRobot(reopened.history, { kind: "redo" }).current.scale, 120);
});

test("rejects foreign versions, unrecognized fields, bad bounds, excess history and non-UTF-8", async () => {
  const bad = [
    value => { value.version = 2; },
    value => { value.revision.current.note = "sohbet"; },
    value => { value.revision.current.arms[TOY_ARM_IDS[0]] = 61; },
    value => { delete value.revision.current.arms[TOY_ARM_IDS[1]]; },
    value => { value.revision.current.scale = 49; },
    value => { value.revision.current.color = "unknown"; },
    value => { value.revision.future = Array(13).fill(value.revision.current); },
    value => { Object.defineProperty(value.revision, "__proto__", { value: {}, enumerable: true }); },
  ];
  for (const change of bad) {
    const value = JSON.parse(serializeToyRobotProject(editable()));
    change(value);
    assert.deepEqual(await readToyRobotProject(file(JSON.stringify(value))), { kind: "invalid" });
  }
  assert.deepEqual(await readToyRobotProject(file(Uint8Array.of(0xff))), { kind: "invalid" });
  assert.equal(serializeToyRobotProject({ ...initial(), current: { ...initial().current, scale: Infinity } }), null);
  const sizeRejected = { size: MAX_TOY_PROJECT_BYTES + 1, arrayBuffer() { assert.fail("must not read excess bytes"); } };
  assert.deepEqual(await readToyRobotProject(sizeRejected), { kind: "size" });
  assert.deepEqual(await readToyRobotProject({ size: 2, arrayBuffer() { throw Error("not available"); } }), { kind: "read-error" });
});

test("production HUD entry offers a Turkish chooser without opening anything", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
    // The existing animated core has a browser-only useSyncExternalStore.
    // Replace only that unrelated background element for this SSR check.
    plugins: [{
      name: "test-astral-core-background",
      enforce: "pre",
      load(id) { return id.endsWith("/components/AstralCore.tsx") ? "export default function AstralCore() { return null; }" : null; },
    }],
  });
  const priorWindow = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }), location: { search: "", hostname: "localhost", port: "5178" } };
    const { default: App } = await server.ssrLoadModule("/src/App.tsx");
    const html = renderToStaticMarkup(React.createElement(App));
    assert.match(html, /Düzenlenebilir robot taslağı/);
    assert.match(html, /Yerel robot taslağı dosyasını seç/);
    assert.doesNotMatch(html, /Bu taslağı aç|Taslak dosyasını indir|Taslak dosyası okunuyor/);
    const { default: Project } = await server.ssrLoadModule("/src/components/LocalToyRobotProject.tsx");
    const withProject = renderToStaticMarkup(React.createElement(Project, {history: editable(), busy: true, onOpen: assert.fail}));
    assert.match(withProject, /disabled="">Taslak dosyasını indir/);
    assert.match(withProject, /type="file"[^>]+disabled=""/);
    const { default: ShoulderReview } = await server.ssrLoadModule("/src/components/ToyShoulderReview.tsx");
    const shoulder = renderToStaticMarkup(React.createElement(ShoulderReview,
      { history: editable(), busy: true, onApply: assert.fail, onStep: assert.fail }));
    assert.match(shoulder, /Omuz bağlantılarını düzenle/);
    assert.match(shoulder, /Omuzlar arası uzaklık \(model birimi\)/);
    assert.match(shoulder, /disabled="">Yerleşimi önizle/);
    assert.doesNotMatch(shoulder, /Bu yerleşimi uygula/);
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    await server.close();
  }
});
