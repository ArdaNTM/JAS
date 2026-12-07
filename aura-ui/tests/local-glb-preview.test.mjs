import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { checkPrimitiveQuarterTurnHistory } from "../benchmarks/primitive-assembly-evidence.mjs";
import { mountVoice, flush } from "./local-voice-hook-fixture.mjs";
import { mountPreview, content, all, checkScopedGlbCopy } from "../benchmarks/placed-glb-copy-evidence.mjs";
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

test("instance bounds and exported binary include an unsampled indexed triangle, not unused vertices", async () => {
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
  const { scene } = await new GLTFLoader().parseAsync(decoder.exportLocalGlbPlacement(instance), "");
  scene.updateMatrixWorld(true);
  const mesh = scene.children[0];
  const positions = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.getIndex();
  assert.equal(positions.count, 4);
  assert.equal(index.count, count);
  assert.equal(new Vector3().fromBufferAttribute(positions, index.getX(count - 3)).applyMatrix4(mesh.matrixWorld).x, 17);
});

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

test("production download reopens only the exact separately selected binary GLB placement", async () => {
  const local = placedFixture(), sourceBefore = local.slice(0);
  const downloads = [], render = mountPreview(downloads), node = type => all(render(), n => n.type === type);
  const file = new File([local], "tasiyici.glb");
  node("input")[0].props.onChange({ currentTarget: { files: [file], value: "seçildi" } });
  node("button")[0].props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  const select = id => node("select")[0].props.onChange({ currentTarget: { value: id } });
  const control = n => n.type === "button" && content(n) === "Seçili yerleşimi ayrı GLB olarak indir";
  assert.equal(all(render(), control).length, 0);
  select("2:0");
  assert.equal(downloads.length, 0);
  const retired = all(render(), control)[0].props.onClick;
  select("1:0");
  retired();
  assert.equal(downloads.length, 0);
  const hidden = all(render(), control)[0].props.onClick;
  assert.equal(all(render(false), control)[0].props.disabled, true);
  hidden();
  assert.equal(downloads.length, 0);
  assert.equal(all(render(true, true), control)[0].props.disabled, true);
  const download = all(render(), control)[0].props.onClick;
  download();
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].name, "aura-yerlesim-2-1.glb");
  assert.equal(downloads[0].blob.type, "model/gltf-binary");
  const contentBytes = await downloads[0].blob.arrayBuffer();
  const actual = await new GLTFLoader().parseAsync(contentBytes, "");
  const meshes = [];
  actual.scene.updateMatrixWorld(true);
  actual.scene.traverse(n => { if (n.isMesh) meshes.push(n); });
  assert.equal(meshes.length, 1);
  const [mesh] = meshes;
  near(mesh.getWorldPosition(new Vector3()).toArray(), [10,3,0]);
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.getIndex();
  assert.equal(index.count, 3);
  const expected = [[10,3,0],[10,5,0],[9,3,1]];
  for (let i=0;i<index.count;i++) {
    near(new Vector3().fromBufferAttribute(position, index.getX(i)).applyMatrix4(mesh.matrixWorld).toArray(), expected[i]);
  }
  assert.deepEqual(local, sourceBefore);
  assert.deepEqual(await file.arrayBuffer(), sourceBefore);
  node("button").find(value => content(value) === "Önizlemeyi temizle").props.onClick();
  download();
  assert.equal(downloads.length, 1);
});

function near(actual, expected) {
  actual.forEach((value,i) => assert.ok(Math.abs(value-expected[i]) < 1e-6, `${actual} ≠ ${expected}`));
}

test("negative or sheared static transforms retain placed vertices and ignore metadata", async () => {
  const model = readLocalGlbModel(fixture(root => {
    root.nodes = [{name: "Gizli kaynak etiketi", mesh: 0, matrix: [-2,0,0,0, 0.5,2,0,0, 0,0,1,0, 4,5,6,1]}];
    root.scenes = [{ nodes: [0] }];
  }));
  const placement = model.instances[0];
  const bytes = decoder.exportLocalGlbPlacement(placement);
  const json = new TextDecoder().decode(new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12,true)));
  assert.doesNotMatch(json, /Gizli kaynak etiketi|Deneme/);
  const actual = await new GLTFLoader().parseAsync(bytes, "");
  const mesh = actual.scene.children[0];
  actual.scene.updateMatrixWorld(true);
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.getIndex();
  // Mirrored baked placement retains the source front face by swapping corners.
  const expected = [[4,5,6],[4.5,7,7],[2,5,6]];
  for (let i=0;i<index.count;i++) {
    near(new Vector3().fromBufferAttribute(position,index.getX(i)).applyMatrix4(mesh.matrixWorld).toArray(), expected[i]);
  }
  assert.throws(() => decoder.exportLocalGlbPlacement({ ...placement }), /desteklenen sınır/u);
});

test("large inspected placements cannot become world-geometry downloads", () => {
  const count = (decoder.MAX_PLACEMENT_EXPORT_TRIANGLES + 1) * 3, rawSize = 36 + count * 2;
  const bytes = fixture(root => {
    root.buffers[0].byteLength = rawSize;
    root.bufferViews[1].byteLength = count * 2;
    root.accessors[1].count = count;
    root.scenes = [{ nodes: [0] }]; root.nodes = [{ mesh: 0 }];
  }, (view, start) => {
    for (let i=0;i<count;i++) view.setUint16(start+36+i*2,i%3,true);
  }, Math.ceil(rawSize/4)*4);
  const [big] = readLocalGlbModel(bytes).instances;
  assert.equal(big.totalTriangles, decoder.MAX_PLACEMENT_EXPORT_TRIANGLES + 1);
  assert.throws(() => decoder.exportLocalGlbPlacement(big), /desteklenen sınır/u);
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


test("a separate copy from an applied 3D project keeps only its chosen current placement", checkScopedGlbCopy);

test("a reviewed signed millimetre offset moves only a newly downloaded placement", async () => {
  const local = placedFixture(), original = local.slice(0);
  const downloads = [], render = mountPreview(downloads), nodes = type => all(render(), n => n.type === type);
  const button = title => nodes("button").find(value => content(value) === title)?.props.onClick;
  const select = id => nodes("select")[0].props.onChange({ currentTarget: { value: id } });
  const input = value => nodes("input").find(n => n.props.inputMode === "decimal").props.onChange({ currentTarget: { value } });
  const preview = "Yeni konumu önizle", download = "Taşınmış kopyayı GLB olarak indir";
  const file = new File([local], "iki-yerlesim.glb");
  nodes("input")[0].props.onChange({ currentTarget: { files: [file], value: "seçildi" } });
  button("Seçtiğim GLB’yi yerelde aç")();
  await new Promise(resolve => setImmediate(resolve));
  select("1:0");
  assert.equal(button(download), undefined);
  input("0");
  button(preview)();
  assert.equal(button(download), undefined);
  nodes("select")[1].props.onChange({ currentTarget: { value: "Y" } });
  input("-125,50");
  button(preview)();
  assert.match(content(render()), /Yeni başlangıç noktası: 10 \/ 2,8745 \/ 0 m/u);
  assert.equal(downloads.length, 0);
  const stale = button(download);
  input("-200");
  stale();
  assert.equal(downloads.length, 0);
  assert.equal(button(download), undefined);
  input("-125,50");
  button(preview)();
  const retired = button(download);
  select("2:0");
  retired();
  assert.equal(downloads.length, 0);
  select("1:0");
  nodes("select")[1].props.onChange({ currentTarget: { value: "Y" } });
  input("-125,50");
  button(preview)();
  const hidden = button(download);
  render(false);
  hidden();
  assert.equal(downloads.length, 0);
  button(preview)();
  button(download)();
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].name, "aura-yerlesim-tasinmis-2-1.glb");
  const { scene } = await new GLTFLoader().parseAsync(await downloads[0].blob.arrayBuffer(), "");
  scene.updateMatrixWorld(true);
  assert.equal(scene.children.length, 1);
  const mesh = scene.children[0];
  const positions = mesh.geometry.getAttribute("position"), index = mesh.geometry.getIndex();
  near(mesh.getWorldPosition(new Vector3()).toArray(), [10, 2.8745, 0]);
  const expected = [[10, 2.8745, 0], [10, 4.8745, 0], [9, 2.8745, 1]];
  for (let i=0; i<index.count; i++) near(new Vector3().fromBufferAttribute(positions, index.getX(i)).applyMatrix4(mesh.matrixWorld).toArray(), expected[i]);
  assert.deepEqual(await file.arrayBuffer(), original);
  assert.equal(readLocalGlbModel(original).instances.length, 2);
});

test("translation refuses forged or cross-placement review and unbounded values", () => {
  const [a,b] = readLocalGlbModel(placedFixture()).instances;
  for (const n of ["0", "5000.01", "-5001", "1e2", "5.555", " 3", "10001"])
    assert.equal(decoder.reviewLocalGlbCopy(a, "Y", n), null);
  const proposal = decoder.reviewLocalGlbCopy(a, "Y", "-125,50");
  assert.ok(proposal);
  assert.throws(() => decoder.exportReviewedGlbCopy(a, {...proposal}), /önizleme/u);
  assert.throws(() => decoder.exportReviewedGlbCopy(b, proposal), /önizleme/u);
});

test("the Turkish panel reviews a signed scene-axis rotation and explicitly saves only the current placement", async () => {
  const local = placedFixture(), original = local.slice(0);
  const downloads = [], render = mountPreview(downloads), nodes = type => all(render(), n => n.type === type);
  const button = title => nodes("button").find(value => content(value) === title)?.props.onClick;
  const select = id => nodes("select")[0].props.onChange({ currentTarget: { value: id } });
  const input = value => nodes("input").find(n => n.props["aria-label"] === "Dönüş açısı (derece)").props.onChange({ currentTarget: { value } });
  const preview = "Dönüşü önizle", download = "Döndürülmüş kopyayı GLB olarak indir";
  function pick(file) { nodes("input")[0].props.onChange({ currentTarget: { files: [file], value: "seçildi" } }); }
  const file = new File([local], "iki-yerlesim.glb");
  async function load() { pick(file); button("Seçtiğim GLB’yi yerelde aç")(); await flush(); }
  await load();
  select("1:0");
  assert.equal(button(download), undefined);
  const sourceProjection = nodes("path").map(n => n.props.d);
  const oldPreview = button(preview);
  nodes("select")[2].props.onChange({ currentTarget: { value: "Z" } });
  input("0");
  button(preview)();
  assert.equal(button(download), undefined);
  input("-30,00");
  oldPreview();
  assert.equal(button(download), undefined);
  button(preview)();
  assert.match(content(render()), /Sabit başlangıç noktası: 10 \/ 3 \/ 0 m/u);
  assert.match(content(render()), /Dönüş sonrası sınır kutusu: 9,133975 \/ 3 \/ 0 – 11 \/ 4,732051 \/ 1 m/u);
  assert.deepEqual(nodes("path").map(n => n.props.d), sourceProjection);
  assert.equal(downloads.length, 0);
  const obsoleteInput = button(download);
  input("83,4");
  obsoleteInput();
  assert.equal(button(download), undefined);
  input("-30,00");
  button(preview)();
  const obsoleteSelection = button(download);
  select("2:0");
  select("1:0");
  obsoleteSelection();
  assert.equal(downloads.length, 0);
  nodes("select")[2].props.onChange({ currentTarget: { value: "Z" } });
  input("-30,00");
  button(preview)();
  const hidden = button(download);
  render(false);
  hidden();
  assert.equal(downloads.length, 0);
  button(preview)();
  const obsoleteFile = button(download);
  await load();
  obsoleteFile();
  assert.equal(downloads.length, 0);
  select("1:0");
  nodes("select")[2].props.onChange({ currentTarget: { value: "Z" } });
  input("-30,00");
  button(preview)();
  button(download)();
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].name, "aura-yerlesim-dondurulmus-2-1.glb");
  const { scene } = await new GLTFLoader().parseAsync(await downloads[0].blob.arrayBuffer(), "");
  scene.updateMatrixWorld(true);
  assert.equal(scene.children.length, 1);
  const mesh = scene.children[0];
  const positions = mesh.geometry.getAttribute("position"), index = mesh.geometry.getIndex();
  near(mesh.getWorldPosition(new Vector3()).toArray(), [10, 3, 0]);
  const expected = [[10, 3, 0], [11, 3 + Math.sqrt(3), 0], [10 - Math.sqrt(3) / 2, 3.5, 1]];
  for (let i = 0; i < index.count; i++) {
    near(new Vector3().fromBufferAttribute(positions, index.getX(i)).applyMatrix4(mesh.matrixWorld).toArray(), expected[i]);
  }
  assert.deepEqual(await file.arrayBuffer(), original);
  assert.equal(readLocalGlbModel(original).instances.length, 2);
});

test("rotation refuses invalid angle or authority and cannot leak a mutable reviewed buffer", () => {
  const [a, b] = readLocalGlbModel(placedFixture()).instances;
  for (const n of ["-0", "180.01", "-180.01", "30e1", "3,333", " 30", "1.20.1", "Infinity"])
    assert.equal(decoder.reviewLocalGlbRotation(a, "Y", n), null);
  assert.equal(decoder.reviewLocalGlbRotation(a, "R", "30"), null);
  const proposal = decoder.reviewLocalGlbRotation(a, "Y", "+30,15");
  assert.ok(proposal);
  assert.equal(proposal.kind, "rotation");
  assert.throws(() => decoder.exportReviewedGlbCopy(a, {...proposal}), /önizleme/u);
  assert.throws(() => decoder.exportReviewedGlbCopy(b, proposal), /önizleme/u);
  const disposable = decoder.exportReviewedGlbCopy(a, proposal);
  new Uint8Array(disposable).fill(0);
  const good = decoder.exportReviewedGlbCopy(a, proposal);
  const [reopened] = readLocalGlbModel(good).instances;
  near(reopened.bounds.min, proposal.min);
  near(reopened.bounds.max, proposal.max);
});
