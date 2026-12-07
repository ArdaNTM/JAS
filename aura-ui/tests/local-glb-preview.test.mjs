import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { checkPrimitiveQuarterTurnHistory } from "../benchmarks/primitive-assembly-evidence.mjs";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";
import * as decoder from "../src/spatial/localGlbPreview.ts";
const { readLocalGlb, readLocalGlbModel, projectLocalPart } = decoder;

function fixture(change = () => {}, update = () => {}, binSize = 44) {
  const root = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: 42 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    meshes: [{ name: "Deneme", primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
  };
  change(root);
  let json = JSON.stringify(root);
  json += " ".repeat((4 - new TextEncoder().encode(json).length % 4) % 4);
  const encoded = new TextEncoder().encode(json);
  const bytes = new ArrayBuffer(28 + encoded.length + binSize);
  const view = new DataView(bytes);
  const set = (offset, x) => view.setUint32(offset, x, true);
  set(0, 0x46546c67); set(4, 2); set(8, bytes.byteLength);
  set(12, encoded.length); set(16, 0x4e4f534a);
  new Uint8Array(bytes, 20, encoded.length).set(encoded);
  set(20 + encoded.length, binSize);
  set(24 + encoded.length, 0x004e4942);
  const start = 28 + encoded.length;
  [0, 0, 0, 1, 0, 0, 0, 1, 1].forEach((value, i) => view.setFloat32(start + 4 * i, value, true));
  [0, 1, 2].forEach((value, i) => view.setUint16(start + 36 + i * 2, value, true));
  update(view, start);
  return bytes;
}

test("decodes a local indexed triangle and projects rotations without WebGL", () => {
  const [part] = readLocalGlb(fixture());
  assert.equal(part.label, "Parça 1: Deneme");
  assert.deepEqual(part.points, [[0, 0, 0], [1, 0, 0], [0, 1, 1]]);
  assert.equal(part.totalTriangles, 1);
  assert.match(projectLocalPart(part, 0, 0), /^M[0-9. ]+L[0-9. ]+L[0-9. ]+Z$/);
  assert.notEqual(projectLocalPart(part, 90, 25), projectLocalPart(part, 0, 0));
});

test("supports a non-indexed triangle independently of node transforms", () => {
  const [part] = readLocalGlb(fixture(root => {
    delete root.meshes[0].primitives[0].indices;
    root.nodes = [{ mesh: 0, translation: [1000, 1000, 1000] }];
  }));
  assert.deepEqual(part.points[0], [0, 0, 0]);
});

test("rejects resources, additional features and invalid binary spans", () => {
  for (const change of [
    root => { root.buffers[0].uri = "https://example.invalid/part.bin"; },
    root => { root.extensionsUsed = ["KHR_draco_mesh_compression"]; },
    root => { root.textures = [{}]; },
    root => { root.accessors[0].sparse = {}; },
    root => { root.accessors[0].count = 2000000; },
    root => { root.bufferViews[0].byteLength = 12; },
    root => { root.meshes[0].primitives[0].mode = 1; },
  ]) assert.throws(() => readLocalGlb(fixture(change)), /GLB geçersiz/);
  assert.throws(() => readLocalGlb(fixture(undefined, (view, offset) => view.setUint16(offset + 36, 3, true))), /GLB geçersiz/);
  assert.throws(() => readLocalGlb(fixture(undefined, (view, offset) => view.setFloat32(offset, NaN, true))), /GLB geçersiz/);
  assert.throws(() => readLocalGlb(fixture().slice(0, -4)), /GLB geçersiz/);
});

test("assembles nested TRS and affine matrices while preserving raw local parts", () => {
  const model = readLocalGlbModel(fixture(root => {
    root.nodes = [
      { translation:[10,0,0], rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2], children:[1] },
      { mesh:0, scale:[2,1,1], translation:[3,0,0] },
      { mesh:0, matrix:[1,0,0,0, 0,1,0,0, 0,0,1,0, -2,5,0,1] },
    ];
    root.scenes = [{ nodes: [2] }, { nodes: [0,2] }];
    root.scene = 1;
  }));
  assert.deepEqual(model.parts[0].points[1], [1,0,0]);
  assert.equal(model.assembly.totalTriangles, 2);
  assert.deepEqual(model.assembly.points.map(v => v.map(Math.round)),
    [[10,3,0],[10,5,0],[9,3,1],[-2,5,0],[-1,5,0],[-2,6,1]]);
});

test("rejects cyclic graphs, repeated parents, invalid transforms and unknown nodes", () => {
  for (const nodes of [
    [{ mesh:0, children:[0] }],
    [{ children:[1,1] }, { mesh:0 }],
    [{ mesh:0, rotation:[0,0,0,0] }],
    [{ mesh:0, matrix:[1,0,0,1, 0,1,0,0, 0,0,1,0, 0,0,0,1] }],
    [{ mesh:0, children:[42] }],
  ]) {
    assert.throws(() => readLocalGlbModel(fixture(root => {
      root.nodes = nodes; root.scenes = [{nodes:[0]}];
    })), /GLB geçersiz/);
  }
  assert.equal(readLocalGlbModel(fixture()).assembly, null);
});


function placedFixture() {
  return fixture(root => {
    root.nodes = [
      { translation:[10,0,0], rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2], children:[1] },
      { name:"Taşıyıcı", mesh:0, scale:[2,1,1], translation:[3,0,0] },
      { name:"Öteki taşıyıcı", mesh:0, matrix:[1,0,0,0, 0,1,0,0, 0,0,1,0, -2,5,0,1] },
      { name:"Seçilmeyen", mesh:0 },
    ];
    root.scenes = [{ nodes: [3] }, { nodes: [0,2] }];
    root.scene = 1;
  });
}

test("binary reused mesh has separate selected scene-world IDs, origins and bounds", () => {
  const { parts, instances, assembly } = readLocalGlbModel(placedFixture());
  const round = values => values.map(v => Math.round(v));
  assert.equal(parts.length, 1);
  assert.deepEqual(instances.map(p => p.id), ["1:0", "2:0"]);
  assert.deepEqual(instances.map(p => [round(p.origin), round(p.bounds.min), round(p.bounds.max)]), [
    [[10,3,0],[9,3,0],[10,5,1]], [[-2,5,0],[-2,5,0],[-1,6,1]],
  ]);
  assert.equal(assembly.totalTriangles, 2);
});

test("instance bounds include an unsampled indexed triangle and not unused vertices", () => {
  const count = 902 * 3, pos = 60, rawSize = pos + count * 2;
  const bytes = fixture(root => {
    root.buffers[0].byteLength = rawSize;
    root.bufferViews[0].byteLength = pos;
    root.bufferViews[1].byteOffset = pos;
    root.bufferViews[1].byteLength = count * 2;
    root.accessors[0].count = 5;
    root.accessors[1].count = count;
    root.scenes = [{ nodes: [0] }]; root.nodes = [{ mesh: 0, translation: [10,0,0] }];
  }, (view, start) => {
    [7,0,0, 100,0,0].forEach((value,i) => view.setFloat32(start+36+i*4,value,true));
    for (let i=0;i<count;i++) view.setUint16(start+pos+i*2, i===count-3 ? 3 : i%3, true);
  }, Math.ceil(rawSize/4)*4);
  const [instance] = readLocalGlbModel(bytes).instances;
  assert.equal(instance.bounds.max[0],17);
  assert.ok(instance.points.every(point => point[0] <= 11));
});

function mountPreview() {
  const source = readFileSync(new URL("../src/components/LocalGlbPreview.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } });
  const state = [], refs = [], mod = { exports: {} };
  let s, r;
  const jsx = (type, props) => ({ type, props });
  new Function("require", "module", "exports", outputText)(id => ({
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: Symbol("Fragment") },
    react: {
      useEffect() {}, useMemo: fn => fn(),
      useRef(initial) { return refs[r++] ??= { current: initial }; },
      useState(initial) { const i = s++; if (!(i in state)) state[i] = initial; return [state[i], value => { state[i] = value; }]; },
    },
    "../spatial/localGlbPreview": decoder,
  })[id], mod, mod.exports);
  return () => { s = r = 0; return mod.exports.default(); };
}
const content = n => Array.isArray(n) ? n.map(content).join("") : n?.props
  ? content(n.props.children) : (typeof n === "number" || typeof n === "string") ? String(n) : "";
function all(n, predicate) {
  return Array.isArray(n) ? n.flatMap(e => all(e, predicate)) : n?.props
    ? [...(predicate(n) ? [n] : []), ...all(n.props.children, predicate)] : [];
}

test("production preview explicitly opens a real local GLB and compares separately highlighted transformed uses", async () => {
  const render = mountPreview(), node = (type) => all(render(), n => n.type === type);
  const file = new File([placedFixture()], "tasiyici.glb");
  node("input")[0].props.onChange({ currentTarget: { files: [file], value: "seçildi" } });
  assert.equal(node("select").length, 0);
  node("button")[0].props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(node("option").map(value => value.props.value), ["sahne", "1:0", "2:0", "parca-0"]);
  assert.equal(node("dl").length, 0);
  const select = id => node("select")[0].props.onChange({ currentTarget: { value: id } });
  select("1:0");
  assert.deepEqual(node("dd").map(content), ["10 / 3 / 0 m", "9 / 3 / 0 m", "10 / 5 / 1 m"]);
  const paths = node("path").map(value => value.props.d);
  assert.equal(paths.length, 2);
  assert.equal(node("path")[0].props.opacity, 0.25);
  select("2:0");
  assert.deepEqual(node("dd").map(content), ["-2 / 5 / 0 m", "-2 / 5 / 0 m", "-1 / 6 / 1 m"]);
  assert.equal(node("path")[0].props.d, paths[0], "the context retains a shared projection");
  assert.notEqual(node("path")[1].props.d, paths[1]);
  select("parca-0");
  assert.equal(node("dl").length, 0);
  assert.equal(node("path").length, 1);
  node("button").find(value => content(value) === "Önizlemeyi temizle").props.onClick();
  assert.equal(node("select").length, 0);
});

test("late microphone permission cannot replace the voice or geometry being reviewed in a restored GLB", async () => {
  const voice = mountVoice();
  const render = mountPreview(), node = type => all(render(), n => n.type === type);
  const started = () => voice.requests.filter(req => req.method === "POST" && req.path === "/api/speech/sessions");
  const deleted = () => voice.requests.filter(req => req.method === "DELETE").map(req => req.path);
  const centreAndSize = rows => {
    const [origin, min, max] = rows.map(value =>
      content(value).replace(/ m$/u, "").split(" / ").map(n => Math.round(Number(n.replace(",", ".")) * 100000) / 100));
    return [origin, min.map((v, i) => Math.round((max[i] - v) * 100) / 100)];
  };
  voice.stream.onopen();
  const held = voice.holdMedia();
  const retired = voice.render().start();
  await flush();
  const first = started()[0].body.session_id;
  assert.equal(voice.render().starting, true);
  let replacement;
  const variants = new Map();
  try {
    const evidence = await checkPrimitiveQuarterTurnHistory({
      async whileTurnPreviewed() {
        await voice.render().stop();
        assert.equal(voice.render().message, "Ses oturumu başlatma iptal edildi.");
        assert.deepEqual(deleted(), ["/api/speech/sessions/" + first]);
      },
      async whileRestorePreviewed() {
        await voice.render().start();
        replacement = voice.render().sessionId;
        assert.notEqual(replacement, first);
        held.resolve();
        await retired;
        await flush();
        assert.equal(voice.render().sessionId, replacement);
        assert.deepEqual(voice.capture(), [2, 1, 0]);
        assert.deepEqual(deleted(), ["/api/speech/sessions/" + first]);
        assert.equal(voice.buffers.length, 0, "retired microphone cannot produce a voice reply");
      },
      async inspectGlb(blob, key) {
        const file = new File([blob], key + ".glb");
        node("input")[0].props.onChange({ currentTarget: { files: [file], value: "seçildi" } });
        assert.equal(node("dd").length, 0, "old placement selection resets when another local file is chosen");
        assert.equal(node("select").length, 0, "no automatic file intake");
        node("button").find(value => content(value) === "Seçtiğim GLB’yi yerelde aç").props.onClick();
        await flush();
        const glb = readLocalGlbModel(await file.arrayBuffer());
        const findByCenter = glb.instances.find(instance => Math.round(instance.origin[0] * 100000) === 625 && Math.round(instance.origin[1] * 1000) === 1);
        assert.ok(findByCenter);
        assert.equal(glb.instances.length, 3);
        node("select")[0].props.onChange({ currentTarget: { value: findByCenter.id } });
        assert.equal(node("path").length, 2);
        variants.set(key, centreAndSize(node("dd")));
        assert.equal(voice.render().sessionId, replacement);
      },
    });
    assert.equal(evidence.neighborsUnchanged, true);
    assert.deepEqual(variants.get("applied"), [[6.25, 1, 0], [20, 14, 30]]);
    assert.deepEqual(variants.get("undone"), [[6.25, 1, 0], [30, 14, 20]]);
    voice.microphoneFrame(.1);
    assert.deepEqual(voice.recorderStreams, [voice.capturedStreams[0]]);
  } finally {
    await voice.render().stop();
    voice.dispose();
  }
});
