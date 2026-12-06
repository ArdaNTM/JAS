import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

test("production transfer has a labeled Turkish keyboard select and requires explicit submit", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Control } = await server.ssrLoadModule("/src/components/HudPanelDisplayTransfer.tsx");
    const html = renderToStaticMarkup(createElement(Control, {
      title: "Mavi ev", topology: { revision: 5, targets: [{ id: 12, index: 2, total: 2, primary: true }] },
      move: () => assert.fail("Rendering must not move anything"),
    }));
    assert.match(html, /aria-label="Ekran seçimi: Mavi ev"/);
    const [, id] = /<label for="([^"]+)">Hedef ekran<\/label>/.exec(html);
    assert.ok(html.includes(`<select id="${id}"`));
    assert.match(html, /<option value="12">Ana ekran · 2\/2<\/option>/);
    assert.match(html, /<button type="submit" aria-disabled="true">Seçilen ekrana taşı<\/button>/);
    const overlay = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(overlay, /HudPanelDisplayTransfer key=|placementTopology\?\.targets\.length/);
    assert.match(overlay, /hudTransferPanel\?\.\(panel\.id, target, revision\)/);
    assert.doesNotMatch(readFileSync(new URL("../src/components/HudPanelDisplayTransfer.tsx", import.meta.url), "utf8"), /\.focus\(/);
  } finally { await server.close(); }
});

test("same owned chooser retains its controls and invalidates a choice after the display metrics change", async () => {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/components/HudPanelDisplayTransfer.tsx", import.meta.url), "utf8").replace("import.meta.env.SSR", "false"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const slots = [];
  let i = 0;
  const jsx = (type, props, key) => ({ type, props, key });
  let effect, oldRevision, cleanup;
  const react = {
    useLayoutEffect(fn, [revision]) { if (oldRevision !== revision) effect = () => { cleanup?.(); cleanup = fn(); oldRevision = revision; }; },
    useId: () => "ekran",
    useRef(initial) { const j = i++; return slots[j] ??= { current: initial }; },
    useState(initial) { const j = i++; if (!(j in slots)) slots[j] = initial; return [slots[j], value => { slots[j] = value; }]; },
  };
  const require = name => ({ react, "react/jsx-runtime": { jsx, jsxs: jsx } })[name] ?? assert.fail(name);
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(require, module, module.exports);
  const Control = module.exports.default;
  const actions = [], replies = [];
  const screen = { id: 12, index: 2, total: 2, primary: false };
  const render = (revision, targets) => {
    i = 0;
    const form = Control({ title: "Mavi ev", topology: { revision, targets }, move: (id, rev) => {
      actions.push([id, rev]);
      return new Promise(resolve => { replies.push(resolve); });
    } });
    if (effect) { effect(); effect = null; }
    const children = [...form.props.children];
    const select = children.find(node => node.type === "select");
    const button = children.find(node => node.type === "button");
    const status = children.find(node => node.props.role === "status");
    const feedback = children.filter(node => node.props.role === "status").at(-1);
    return { select, button, status, feedback, submit: () => form.props.onSubmit({ preventDefault() {} }) };
  };
  const choose = view => view.select.props.onChange({ currentTarget: { value: "12" } });

  choose(render(5, [screen]));
  const before = render(5, [screen]);
  assert.equal(before.select.props.value, 12);
  assert.equal(before.button.props["aria-disabled"], false);

  const resized = render(6, [screen]);
  assert.equal(resized.select.type, before.select.type);
  assert.equal(resized.select.key, before.select.key);
  assert.equal(resized.select.props.id, before.select.props.id);
  assert.equal(resized.select.props.disabled, undefined);
  assert.equal(resized.select.props.value, "");
  assert.match(resized.status.props.children, /Ekran düzeni değişti/);
  resized.submit();
  assert.deepEqual(actions, []);

  const disconnected = render(7, []);
  assert.equal(disconnected.select.props.id, before.select.props.id);
  assert.equal(disconnected.select.props["aria-disabled"], true);
  assert.match(disconnected.status.props.children, /başka ekran yok/);
  disconnected.submit();
  assert.deepEqual(actions, []);

  const reconnected = render(8, [screen]);
  assert.equal(reconnected.select.props.value, "");
  choose(reconnected);
  render(8, [screen]).submit();
  const waiting = render(8, [screen]);
  assert.equal(waiting.button.props["aria-disabled"], true);
  waiting.submit();
  assert.deepEqual(actions, [[12, 8]]);
  const replacement = render(9, [screen]);
  waiting.submit(); // A stale event closure cannot request a transfer.
  assert.deepEqual(actions, [[12, 8]]);
  choose(replacement);
  render(9, [screen]).submit(); // The previous reply has not arrived.
  assert.deepEqual(actions, [[12, 8], [12, 9]]);
  replies[0]("stale");
  await Promise.resolve();
  const afterLate = render(9, [screen]);
  assert.equal(afterLate.feedback.props.children, "");
  assert.equal(afterLate.select.props.value, 12);
  assert.equal(afterLate.button.props["aria-disabled"], true);
  replies[1]("stale");
  await Promise.resolve();
  assert.match(render(9, [screen]).feedback.props.children, /yeniden seç/);
  assert.equal(render(9, [screen]).select.props.value, "");
  choose(render(9, [screen]));
  render(9, [screen]).submit();
  cleanup(); // The owner vanished or interaction ended.
  const beforeUnmountResult = slots.slice();
  replies[2]("moved");
  await Promise.resolve();
  assert.deepEqual(slots, beforeUnmountResult, "A removed chooser cannot publish a result.");
});
