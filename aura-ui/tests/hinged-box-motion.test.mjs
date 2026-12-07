import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as plan from "../src/spatial/hingeMotionPlan.ts";

test("bounded motion plan rejects invalid angles and accepts Turkish decimal duration without clipping", () => {
  for (const [angle, duration, kind] of [["76","1,8","angle"], ["-1","1,8","angle"], ["75","0,5","ready"],
    ["0","4","ready"], ["4e1","1,8","angle"], ["45","1,8","ready"], ["45","4,1","duration"], ["45","1,,8","duration"]]) {
    assert.equal(plan.reviewHingeMotion(angle, duration).kind, kind);
  }
  const motion = plan.reviewHingeMotion("45", "1,8").plan;
  assert.equal(plan.hingeAngleAt(motion, -1), null);
  assert.equal(plan.hingeAngleAt(motion, Infinity), null);
  assert.equal(plan.hingeAngleAt(motion, 900), 45);
  assert.equal(plan.hingeAngleAt(motion, 1350), 22.5);
});

test("production panel rejects excess angles before an explicit export and cancels stale work when hidden", async () => {
  const name = "../src/components/LocalHingedBoxMotion.tsx";
  const { outputText } = ts.transpileModule(readFileSync(new URL(name, import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  let visible = true, cursor, changed, layout, cleanup, key;
  const slots = [], downloads = [], exports = [];
  const react = {
    useContext: () => visible,
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial;
      return [slots[i], value => { if (!Object.is(slots[i], value)) { slots[i] = value; changed = true; } }];
    },
    useLayoutEffect(effect, deps) {
      const current = String(deps);
      if (current !== key) layout = () => { cleanup?.(); cleanup = effect(); key = current; };
    },
  };
  const jsx = (type, props) => ({ type, props });
  const deps = { react, "react/jsx-runtime": { jsx, jsxs: jsx }, "./drawerImageVisibility": {}, "../spatial/hingeMotionPlan": plan,
    "../spatial/hingedBoxScene": { exportHingedBoxMotion: active => new Promise(resolve => {
      exports.push({ degrees: active.keyframes[1].degrees, finish: () => resolve(new ArrayBuffer(24)) });
    }) },
  };
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    path => { assert.ok(deps[path], path); return deps[path]; }, mod, mod.exports);
  function render(next = visible, blocked = false) {
    visible = next;
    let node, spins = 0;
    do {
      assert.ok(spins++ < 10);
      cursor = 0; changed = false; layout = undefined;
      node = mod.exports.default({ blocked });
      node.props.ref.current ??= { open: true };
      layout?.();
    } while (changed);
    return node;
  }
  const all = (n, check) => Array.isArray(n) ? n.flatMap(c => all(c, check))
    : n?.props ? [...(check(n) ? [n] : []), ...all(n.props.children, check)] : [];
  const find = (n, type) => all(n, node => node.type === type);
  const text = n => Array.isArray(n) ? n.map(text).join("") : n?.props ? text(n.props.children)
    : (["string","number"].includes(typeof n) ? String(n) : "");
  const submit = n => find(n,"form")[0].props.onSubmit({ preventDefault() {} });
  const angle = (n,value) => find(n,"input")[0].props.onChange({ currentTarget:{ value } });
  const exportControl = n => find(n,"button").find(button => text(button) === "İncelenen hareketi GLB olarak indir");
  const motions = () => new Promise(resolve => setImmediate(resolve));
  const oldDoc = globalThis.document, oldWindow = globalThis.window;
  globalThis.document = { createElement: () => ({ click() { downloads.push(this.download); } }) };
  globalThis.window = { setTimeout(call) { call(); } };
  try {
    assert.equal(exportControl(render()), undefined);
    angle(render(), "76"); submit(render());
    assert.match(text(render()), /Açı 0 ile 75 derece arasında tam sayı olmalı\. Hareket hazırlanmadı/);
    assert.equal(exportControl(render()), undefined);
    assert.deepEqual(exports, []);
    angle(render(), "45"); submit(render());
    const review = render();
    const reading = all(review, node => typeof node.type === "function" && node.props.plan)[0];
    const section = reading.type(reading.props);
    assert.match(text(section), /kapalı, 45°, kapalı/);
    find(section, "button")[0].props.onClick();
    assert.equal(all(render(), node => typeof node.type === "function" && node.props.plan)[0].props.ms, 1000);
    const old = exportControl(render()).props.onClick;
    old(); old(); await motions();
    assert.deepEqual(exports.map(item => item.degrees), [45]);
    render(false);
    exports[0].finish(); await motions();
    assert.deepEqual(downloads, []);
    const reopened = render(true);
    assert.equal(exportControl(reopened), undefined);
    old(); await motions(); assert.equal(exports.length, 1);
    angle(reopened, "60"); submit(render());
    exportControl(render()).props.onClick(); await motions();
    assert.deepEqual(exports.map(item => item.degrees), [45, 60]);
    exports[1].finish(); await motions();
    assert.deepEqual(downloads, ["aura-ahsap-kapak-hareketi.glb"]);
    assert.match(text(render()), /İncelenen menteşe hareketi GLB olarak hazırlandı/);
  } finally {
    cleanup?.();
    if (oldDoc === undefined) delete globalThis.document; else globalThis.document = oldDoc;
    if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
  }
});
