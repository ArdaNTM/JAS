import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from "three";
import { reviewCreativePartMesh } from "../src/components/creativeMeshReview.ts";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { engineeringTasks } from "./engineering-studio.v1.mjs";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { exportCreativeStl } from "../src/components/creativeStl.ts";
import { measureAssembledScene } from "../src/components/creativeSceneExtents.ts";
import { lampDesignTitle, changeLamp, parseLampDesign } from "../src/components/lampDesign.ts";
import { toyRobotTitle, changeToyRobot, parseToyRobotDesign } from "../src/components/toyRobotDesign.ts";
import { readLocalGlbModel } from "../src/spatial/localGlbPreview.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6);
const lamp = () => makeCreativeScene("lamp-v1", "Masa lambası · mavi · ölçek %100");
const robot = state => makeCreativeScene("toy-robot-v1", toyRobotTitle(state.current));
const areaSet = new Set(["metin", "ses", "düzenleme", "montaj", "geometri", "görüntü", "biçim", "yeniden-oluşturma", "hareket", "sınırlar"]);
const evidenceSet = new Set(["otomatik", "üretim-girişi", "donanım"]);

const cases = {
  "ES-001": () => {
    const state = changeLamp(null, parseLampDesign("Bir mavi masa lambası tasarla"));
    const scene = makeCreativeScene("lamp-v1", lampDesignTitle(state.current));
    const groups = scene.children.map(part => part.name);
    assert.deepEqual(groups, ["Abajur", "Gövde", "Taban"]);
    const material = scene.getObjectByName("Abajur").children[0].material.color.getHex();
    assert.equal(material, 0x327cc3);
    return { groups, material };
  },
  "ES-002": () => {
    const original = changeToyRobot(null, parseToyRobotDesign("Bir sarı oyuncak robot tasarla"));
    const revised = changeToyRobot(original, parseToyRobotDesign("Robotu yüzde 20 büyüt"));
    const [before, after] = [original, revised].map(state => measureAssembledScene(robot(state), []).whole.height);
    near(after / before, 1.2);
    return { before, after };
  },
  "ES-006": () => {
    const fixture = stageVoiceReview(null, "Bir mavi oyuncak robut tasarla", "microphone");
    const reviewed = appendReviewedText("", fixture.text.replace("robut", "robot"));
    const parts = text => {
      const state = changeToyRobot(null, parseToyRobotDesign(text));
      return { title: toyRobotTitle(state.current), groups: robot(state).children.map(part => part.name) };
    };
    const throughVoiceDraft = parts(reviewed);
    assert.deepEqual(throughVoiceDraft, parts("Bir mavi oyuncak robot tasarla"));
    return throughVoiceDraft;
  },
  "ES-011": () => {
    const before = changeLamp(null, parseLampDesign("Bir masa lambası tasarla"));
    const after = changeLamp(before, parseLampDesign("Abajur genişliğini 1,40 model birimi yap"));
    const undo = changeLamp(after, parseLampDesign("Geri al"));
    const redo = changeLamp(undo, parseLampDesign("Yinele"));
    const scene = makeCreativeScene("lamp-v1", lampDesignTitle(redo.current));
    const width = measureAssembledScene(scene, ["Abajur"]).parts.get("Abajur").width;
    near(width, 1.4);
    assert.deepEqual(undo.current, before.current);
    assert.deepEqual(redo.current, after.current);
    return { width, undo: lampDesignTitle(undo.current), redo: lampDesignTitle(redo.current) };
  },
  "ES-031": async () => {
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => {
          this.result = value;
          this.onloadend?.();
        });
      }
    };
    try {
      const bytes = await exportCreativeGlb(lamp());
      const { assembly, parts } = readLocalGlbModel(bytes);
      assert.ok(assembly && assembly.totalTriangles > 0);
      const header = new DataView(bytes);
      assert.equal(header.getUint32(16, true), 0x4e4f534a);
      const asset = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, header.getUint32(12, true))));
      const groups = asset.nodes.map(n => n.name).filter(name => ["Abajur", "Gövde", "Taban"].includes(name));
      assert.deepEqual(groups.sort(), ["Abajur", "Gövde", "Taban"]);
      return { bytes: bytes.byteLength, triangles: assembly.totalTriangles, meshPartCount: parts.length, namedGlbGroups: groups };
    } finally {
      if (previous === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previous;
    }
  },
  "ES-032": async () => {
    const source = lamp();
    const planned = measureAssembledScene(source, []).whole;
    const bytes = await exportCreativeStl(source);
    const reopened = new STLLoader().parse(bytes);
    try {
      const triangles = reopened.getAttribute("position").count / 3;
      assert.ok(triangles > 0);
      reopened.computeBoundingBox();
      const { min, max } = reopened.boundingBox;
      [max.x - min.x, max.y - min.y, max.z - min.z].forEach((value, i) =>
        near(value, [planned.width, planned.height, planned.depth][i]));
      return { triangles, bounds: planned, units: "model birimi" };
    } finally { reopened.dispose(); }
  },
  "ES-046": () => {
    const state = changeLamp(null, parseLampDesign("Bir masa lambası tasarla"));
    const verdict = parseLampDesign("Rengini mavi yap\ndosya aç");
    assert.equal(verdict, null);
    return { verdict: "reddedildi", title: lampDesignTitle(state.current) };
  },
  "ES-051": () => {
    const source = lamp();
    const openFixture = new Group();
    const part = new Group();
    part.name = "Açık örnek";
    openFixture.add(part);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    const mesh = new Mesh(geometry);
    part.add(mesh);
    try {
      const lampshade = reviewCreativePartMesh(source, "Abajur");
      const openSurface = reviewCreativePartMesh(openFixture, part.name);
      assert.equal(lampshade.status, "measured");
      assert.ok(lampshade.triangles > 0);
      assert.equal(lampshade.open, 0);
      assert.equal(openSurface.status, "measured");
      assert.equal(openSurface.open, 3);
      return { lampshade, openSurface };
    } finally {
      geometry.dispose();
      mesh.material.dispose();
      source.traverse(object => {
        if (object.isMesh) { object.geometry.dispose(); object.material.dispose(); }
      });
    }
  },
};

export function validateEngineeringTasks(tasks = engineeringTasks, adapters = cases) {
  assert.ok(tasks.length >= 50, "En az 50 görev gerekir.");
  const ids = new Set(), inputs = new Set(), usedAreas = new Set();
  for (const task of tasks) {
    assert.match(task.id, /^ES-\d{3}$/);
    assert.ok(!ids.has(task.id), "Yinelenen görev kimliği: " + task.id);
    assert.ok(areaSet.has(task.area) && evidenceSet.has(task.evidence), "Geçersiz kapsam veya kanıt türü.");
    for (const field of ["fixture", "input", "check", "artifact"]) {
      assert.ok(typeof task[field] === "string" && task[field].trim().length >= 5, "Eksik görev alanı: " + field);
    }
    assert.ok(!inputs.has(task.input), "Yinelenen görev girdisi.");
    ids.add(task.id);
    inputs.add(task.input);
    usedAreas.add(task.area);
    assert.equal(typeof adapters[task.id] === "function", task.evidence === "otomatik",
      "Otomatik görev ve çalıştırıcı uyuşmuyor: " + task.id);
  }
  assert.equal(usedAreas.size, areaSet.size, "Bir iş alanı eksik.");
  for (const id of Object.keys(adapters)) assert.ok(ids.has(id), "Tanımsız çalıştırıcı: " + id);
}

export async function runEngineeringStudio() {
  validateEngineeringTasks();
  const results = [];
  for (const task of engineeringTasks) {
    if (task.evidence !== "otomatik") {
      results.push({ ...task, result: "çalıştırılmadı", durationMs: null });
      continue;
    }
    const start = performance.now();
    try {
      const actual = await cases[task.id]();
      results.push({ ...task, result: "geçti", durationMs: performance.now() - start, actual });
    } catch (reason) {
      // Preserve remaining outcomes even when one deterministic check fails.
      results.push({ ...task, result: "başarısız", durationMs: performance.now() - start,
        detail: reason instanceof Error ? reason.message : "Beklenmeyen kıyas hatası." });
    }
  }
  return { schema: "aura-engineering-benchmark-v1", comparedToAstra: false, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await runEngineeringStudio();
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (report.results.some(row => row.result === "başarısız")) process.exitCode = 1;
}
