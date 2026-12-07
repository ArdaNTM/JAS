import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import * as projection from "../src/components/roomProjection.ts";

test("the mounted Turkish room controls switch real projected shapes and keep scene inventory separate", () => {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/components/RoomProjectionReview.tsx", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const jsx = (type, props) => ({ type, props });
  const deps = { react:{ useMemo: fn => fn() }, "react/jsx-runtime": { jsx, jsxs:jsx },
    "./creativeScenes": { makeCreativeScene }, "./roomProjection": projection };
  const mod = { exports:{} };
  new Function("require", "module", "exports", outputText)(path => { assert.ok(deps[path], path); return deps[path]; }, mod, mod.exports);
  const scene = makeCreativeScene("room-v1", "Modern çalışma odası");
  const snapshot = projection.readRoomProjection(scene);
  let group = "", view = "front";
  const render = () => mod.exports.RoomProjectionControls({ snapshot, group, view,
    onView(next) { view = next; }, onGroup(next) { group = next; } });
  const text = n => Array.isArray(n) ? n.map(text).join("") : n?.props ? text(n.props.children)
    : (typeof n === "number" || typeof n === "string" ? String(n) : "");
  const nodes = (n, check) => Array.isArray(n) ? n.flatMap(c => nodes(c, check))
    : n?.props ? [...(check(n) ? [n] : []), ...nodes(n.props.children, check)] : [];
  function frame(tree) {
    return nodes(tree, n => n.type === "polyline").map(n => [n.props.points, n.props.opacity]);
  }
  const front = render(), initial = frame(front);
  assert.match(text(front), /Ön görünüş \(X × Y\): 3,7 × 2,04 model birimi/);
  assert.equal(initial.length, 53);
  nodes(front, n => n.type === "button" && text(n) === "Sağ yan görünüş")[0].props.onClick();
  const side = render();
  assert.equal(nodes(side, n => n.type === "button" && n.props["aria-pressed"]).map(text).join(), "Sağ yan görünüş");
  assert.match(text(side), /Sağ yan görünüş \(Z × Y\): 2,95 × 2,04/);
  assert.notDeepEqual(frame(side), initial);
  nodes(side, n => n.type === "button" && text(n) === "Üst görünüş")[0].props.onClick();
  const top = render();
  assert.match(text(top), /Üst görünüş \(X × Z\): 3,7 × 2,95/);
  assert.match(text(top), /4 grup, toplam 53 ağ/);
  assert.match(text(top), /görünür yüzleri veya gerçek dünya ölçeğini doğrulamaz/);
  const select = nodes(top, n => n.type === "select")[0];
  select.props.onChange({ currentTarget:{ value:"oda-mobilya" } });
  const highlighted = frame(render());
  assert.equal(highlighted.filter(row => row[1] === .85).length, 18);
  assert.deepEqual(highlighted.map(row => row[0]), frame(top).map(row => row[0]));
  select.props.onChange({ currentTarget:{ value:"unknown" } });
  assert.equal(group, "");
  const integration = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(integration, /creative === "room-v1"[\s\S]*?roomProjectionScope === sceneKey[\s\S]*?deskSide=\{deskRevision.side\}/);
});

test("projection needs all distinct semantic groups and finite bounded vertices", () => {
  for (const change of [
    scene => { delete scene.children[1].userData.roomProjectionGroup; },
    scene => { scene.children[1].userData.roomProjectionGroup = scene.children[0].userData.roomProjectionGroup; },
    scene => { scene.children[1].scale.setScalar(1e9); },
    scene => { scene.children[1].position.x = Infinity; },
  ]) {
    const scene = makeCreativeScene("room-v1", "Modern çalışma odası");
    change(scene);
    assert.equal(projection.readRoomProjection(scene), null);
  }
  assert.equal(projection.readRoomProjection(makeCreativeScene("house-v1", "Mavi ev")), null);
});
