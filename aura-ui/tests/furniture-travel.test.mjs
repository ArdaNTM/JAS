import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as travel from "../src/spatial/furnitureTravel.ts";

test("the swept box study detects the middle interval and exact first-contact pose", () => {
  for (const [input, result] of [["−1,60",-1.6],["0.17",.17],["2,41",null],["1e0",null],["1,234",null],["1 2",null]]) {
    assert.equal(travel.parseFurnitureTravelCoordinate(input), result);
  }
  const swept = travel.reviewFurnitureTravel({ start:-1.6, end:1.6, z:.17 });
  assert.equal(swept.chair.length, 6);
  assert.equal(swept.table.length, 5);
  assert.deepEqual([0, swept.impacts[0].start, .5, swept.merged[0].end, 1]
    .map(progress => travel.sampleFurnitureTravel(swept, progress).state), ["clear","contact","overlap","contact","clear"]);
  assert.equal(travel.sampleFurnitureTravel(swept, .5).contacts.some(pair => pair.chair === "Sandalye sırtı" &&
    pair.table === "Masa tablası" && pair.state === "overlap"), true);
  assert.equal(travel.sampleFurnitureTravel(swept, -1), null);
  assert.equal(travel.reviewFurnitureTravel({ start:0,end:0,z:0 }), null);
  assert.equal(travel.reviewFurnitureTravel({ start:-3,end:1,z:0 }), null);
  const a = travel.makeFurnitureTravel(0,0);
  try {
    a.chair.rotation.y = Math.PI / 3;
    assert.equal(travel.readSolidBounds(a.chair), null);
  } finally { a.dispose(); }
});

test("production panel requires a visible review, replays a contact and discards obsolete controls", () => {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/components/LocalFurnitureTravel.tsx", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  let visible = true, planned, layout, cleanup, cursor, changed;
  const slots = [];
  const react = {
    useContext: () => visible,
    useRef(initial) { const i = cursor++; return slots[i] ??= { current:initial }; },
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], next => {
      if (!Object.is(slots[i], next)) { changed = true; slots[i] = next; }
    }]; },
    useLayoutEffect(effect, [show, blocked]) {
      const key = show + ":" + blocked;
      if (key !== planned) layout = () => { cleanup?.(); cleanup = effect(); planned = key; };
    },
  };
  const jsx = (type, props) => ({ type, props });
  const deps = { react, "react/jsx-runtime": { jsx, jsxs:jsx }, "./drawerImageVisibility": {},
    "../spatial/furnitureTravel":travel };
  const mod = { exports:{} };
  new Function("require", "module", "exports", outputText)(path => { assert.ok(deps[path], path); return deps[path]; }, mod, mod.exports);
  function render(active = visible, blocked = false) {
    visible = active;
    let node, spins = 0;
    do {
      assert.ok(spins++ < 10);
      cursor = 0; changed = false; layout = undefined;
      node = mod.exports.default({ blocked });
      node.props.ref.current ??= { open:true };
      layout?.();
    } while (changed);
    return node;
  }
  const all = (n, check) => Array.isArray(n) ? n.flatMap(c => all(c, check))
    : n?.props ? [...(check(n) ? [n] : []), ...all(n.props.children, check)] : [];
  const text = n => Array.isArray(n) ? n.map(text).join("") : n?.props ? text(n.props.children)
    : (["string","number"].includes(typeof n) ? String(n) : "");
  const submit = view => all(view, n => n.type === "form")[0].props.onSubmit;
  const reading = view => all(view, n => n.type === mod.exports.FurnitureTravelReading)[0];
  const event = { preventDefault() {} };
  try {
    const initial = render();
    assert.equal(reading(initial), undefined);
    submit(initial)(event);
    let result = reading(render());
    let controls = result.type(result.props);
    assert.match(text(controls), /Başlangıç: Açık\. Bitiş: Açık/);
    const jump = all(controls, n => n.type === "button" && text(n) === "İlk temas sınırına git")[0].props.onClick;
    jump();
    result = reading(render());
    controls = result.type(result.props);
    assert.match(text(controls), /Bu konum: Temas/);
    assert.match(text(controls), /Sandalye sırtı \/ Masa tablası: Temas/);
    const previousSubmit = submit(render());
    render(false);
    const returned = render(true);
    previousSubmit(event);
    assert.equal(reading(render()), undefined);
    all(returned, n => n.type === "input")[2].props.onChange({currentTarget:{value:"0,9"}});
    submit(render())(event);
    result = reading(render());
    controls = result.type(result.props);
    assert.match(text(controls), /pozitif hacimli çakışma bulunmadı/);
    assert.equal(all(controls, n => n.type === "button").length, 0);
    const issued = submit(render());
    const closed = render();
    closed.props.ref.current.open = false;
    closed.props.onToggle({currentTarget:{open:false}});
    closed.props.ref.current.open = true;
    issued(event);
    assert.equal(reading(render()), undefined);
    const source = readFileSync(new URL("../src/components/LocalImageStudio.tsx", import.meta.url), "utf8");
    assert.match(source, /<LocalFurnitureTravel blocked=\{plan.blocked\}/);
  } finally { cleanup?.(); }
});
