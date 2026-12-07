import { checkScopedGlbCopy, checkTranslatedProjectCopy } from "./placed-glb-copy-evidence.mjs";
import { checkPrimitiveMirroredAssembly, checkPrimitivePortableAssembly, checkPrimitiveRelativeAxis, checkPrimitiveQuarterTurnHistory } from "./primitive-assembly-evidence.mjs";
import { checkContourProjectGuard, checkContourRetiredExport } from "./contour-project-guard-evidence.mjs";
import { checkToyArmLength } from "./toy-arm-length-evidence.mjs";
import { checkToyArmAmbiguity } from "./toy-arm-ambiguity-evidence.mjs";
import { checkStackedShelfHistory } from "./stacked-shelf-history-evidence.mjs";
import { checkHingeMotion } from "./hinge-motion-evidence.mjs";
import { checkUnsupportedSceneFile } from "./unsupported-scene-file-evidence.mjs";
import { checkLampExportCancellation } from "./lamp-export-cancellation-evidence.mjs";
import { makeFurnitureTravel, reviewFurnitureTravel, sampleFurnitureTravel } from "../src/spatial/furnitureTravel.ts";
import { projectRoomView, readRoomProjection, ROOM_VIEWS } from "../src/components/roomProjection.ts";
import { exportToyArmClip } from "../src/components/toyArmAnimation.ts";
import { planToyArmClip, previewToyArmAngle } from "../src/components/toyArmMotion.ts";
import { readSilhouetteProject, serializeSilhouetteProject } from "../src/spatial/silhouetteVolumeProject.ts";
import { measureFrontSilhouette, parseSilhouetteScale, readSilhouettePng, reconstructSilhouettes, trimSilhouetteVolume } from "../src/spatial/orthographicSilhouette.ts";
import { makeSilhouetteVolumeMesh } from "../src/spatial/silhouetteVolumeMesh.ts";
import { decodeSilhouetteFixture, silhouetteFixturePng, silhouetteFixtureSet } from "./silhouette-png-fixture.mjs";
import { confirmLampFinish, parseLampFinishBrief, previewLampFinish } from "../src/components/lampFinishBrief.ts";
import { readLampProject, serializeLampProject } from "../src/components/lampProject.ts";
import { formatStackedShelfBrief } from "../src/spatial/stackedShelfBrief.ts";
import { readStackedShelfFile, saveStackedShelfFile } from "../src/spatial/stackedShelfFile.ts";
import { applyStackedShelf, makeStackedShelf, parseStackedShelfBrief, previewStackedShelf, STACKED_SHELF_SAMPLE } from "../src/spatial/stackedShelfPlan.ts";
import { applyDeskPlacement, parseDeskPlacementIntent, reviewDeskPlacement, undoDeskPlacement, ORIGINAL_DESK, ROOM_DESK_ID } from "../src/components/officeDeskRevision.ts";
import { prepareLampCameraPath } from "../src/components/lampCameraPath.ts";
import { applyBookmarkCorner, beginBookmarkVariants, makeBookmarkVariant, previewBookmarkCorner } from "../src/spatial/bookmarkVariant.ts";
import { FURNITURE_IDS, makeFurnitureContact, reviewFurnitureContact } from "../src/spatial/furnitureContact.ts";
import { previewShoulderWidth, applyShoulderWidth } from "../src/components/toyShoulderAssembly.ts";
import { decorativeTurntableFrame } from "../src/spatial/decorativeTurntable.ts";
import { createLocalMotionTimeline } from "../src/spatial/localMotionTimeline.ts";
import { applyShelfRemoval, makeBoxedBookshelf, previewShelfRemoval, startBoxedBookshelf } from "../src/spatial/boxedBookshelf.ts";
import { createSceneExportGate } from "../src/spatial/sceneExportGate.ts";
import { reviewCreativeGlb } from "../src/components/reviewedCreativeGlb.ts";
import { encodePerforatedPlateProject, readPerforatedPlateProject } from "../src/spatial/perforatedPlateProject.ts";
import { applyContourSpeech, reviewContourSpeech } from "../src/spatial/contourSpeechReview.ts";
import { reviewContourVertexCommand } from "../src/spatial/contourVertexCommand.ts";
import { applyContourVertex, reviewContourVertex, startContourRevision, stepContourRevision } from "../src/spatial/localContourRevision.ts";
import { encodeContourProject, readContourProject } from "../src/spatial/localContourProject.ts";
import { makeContourPlate, makePerforatedContourPlate, reviewContourPlate, reviewPerforatedContourPlate } from "../src/spatial/localContourPlate.ts";
import { inspectPlateSurface } from "../src/spatial/plateSurfaceReport.ts";
import { completeViewportPick, scopeViewportEditTarget, viewportEditPart } from "../src/spatial/primitiveViewportPick.ts";
import { appliedPrimitiveWireframes } from "../src/spatial/primitiveInteractiveView.ts";
import { projectLocalParts, projectLocalVertices } from "../src/spatial/localGlbPreview.ts";
import { inspectPrimitivePair } from "../src/spatial/primitivePairInspection.ts";
import { parsePrimitiveFaceGapText, canonicalReviewedPrimitivePlan, scopeReviewedPrimitiveVoicePart, previewScopedPrimitiveVoicePart } from "../src/spatial/primitiveVoicePlan.ts";
import { anchorFromAppliedFaceGap, applyPrimitivePlan, emptyPlanHistory, makePrimitivePlan, reviewPrimitiveDuplicate, reviewPrimitivePart, reviewPrimitivePlan, undoPrimitivePlan, reviewPrimitiveBaseRow, reviewPrimitiveFaceGap, reviewPrimitiveAnchoredResize } from "../src/spatial/localPrimitivePlan.ts";
import { encodePrimitivePlanProject, readPrimitivePlanProject } from "../src/spatial/primitivePlanProject.ts";
import { confirmReliefWidth, previewReliefWidth, startReliefWidth, undoReliefWidth } from "../src/components/reliefWidthEdit.ts";
import { naturalReliefWidth, parseDecorativeReliefBrief, reliefOutline, reliefTitle } from "../src/components/decorativeRelief.ts";
import { reviewExtrusionCaps } from "../src/components/extrusionCapReview.ts";
import { confirmPedestalMargin, parsePedestalMarginCommand, previewPedestalMargin } from "../src/spatial/envelopePedestalCommand.ts";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { AnimationMixer, Euler, LoopOnce, Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, Quaternion, Raycaster, Vector3 } from "three";
import { designDeskShelf, makeDeskShelf, reviewDeskShelfDimensions, SAMPLE_SHELF } from "../src/spatial/deskShelf.ts";
import { confirmShelfDimensionCommand, parseShelfDimensionCommand, previewShelfDimensionCommand } from "../src/spatial/deskShelfCommand.ts";
import { applyDeskShelfProject, previewDeskShelfProject, saveDeskShelfProject } from "../src/spatial/deskShelfProject.ts";
import { startGeometryHistory, stepGeometryRevision } from "../src/spatial/geometryRevisionHistory.ts";
import { inspectAssemblyEnvelope, inspectAssemblyOrientations } from "../src/spatial/assemblyEnvelopeFit.ts";
import { reviewCreativePartMesh } from "../src/components/creativeMeshReview.ts";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { DEMO_REFERENCE_MM, DEMO_VIEWS, estimateOrthographicEnvelope, projectEnvelope } from "../src/spatial/orthographicEnvelope.ts";
import { createEnvelopeMockup, makeEnvelopeMockupMesh } from "../src/spatial/envelopeMockup.ts";
import { readEnvelopeMockupProject, saveEnvelopeMockupProject } from "../src/spatial/envelopeMockupProject.ts";
import { newPedestalHistory, reviewPedestalPlacement, stepPedestalHistory } from "../src/spatial/envelopePedestalHistory.ts";
import { readPedestalProject, readPedestalRevision, savePedestalRevision } from "../src/spatial/envelopePedestalProject.ts";
import { inspectEnvelopePedestal, makePedestalAssembly, parsePedestalNumber } from "../src/spatial/envelopePedestal.ts";
import { estimateOrthographicInputs, measureStillRegion, readOrthographicStill } from "../src/spatial/orthographicStill.ts";
import { engineeringTasks } from "./engineering-studio.v1.mjs";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportToyArmGlb } from "../src/components/toyArmGlb.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { exportCreativeStl } from "../src/components/creativeStl.ts";
import { compareCreativePartBoxes, PART_BOX_TOLERANCE } from "../src/components/creativePartRelationship.ts";
import { measureAssembledScene } from "../src/components/creativeSceneExtents.ts";
import { LAMP_PARTS, lampDesignTitle, changeLamp, parseLampDesign, resolveLampPartSelection } from "../src/components/lampDesign.ts";
import { toyRobotTitle, changeToyRobot, parseToyRobotDesign } from "../src/components/toyRobotDesign.ts";
import { inspectToyArmBrief, parseToyArmChoice, parseToyArmOperation, parseToyArmPitch, resolveToyArmChoice, TOY_ARM_IDS } from "../src/components/toyArmOperation.ts";
import { readToyRobotProject, serializeToyRobotProject } from "../src/components/toyRobotProject.ts";
import { readLocalGlbModel } from "../src/spatial/localGlbPreview.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";

import { withOrthographicPngFixture } from "./ortho-png-fixture.mjs";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6);
const lamp = () => makeCreativeScene("lamp-v1", "Masa lambası · mavi · ölçek %100");
const robot = state => makeCreativeScene("toy-robot-v1", toyRobotTitle(state.current), { modelId: "toy-robot-v1", design: state.current });
const areaSet = new Set(["metin", "ses", "düzenleme", "montaj", "geometri", "görüntü", "biçim", "yeniden-oluşturma", "hareket", "sınırlar"]);
const evidenceSet = new Set(["otomatik", "üretim-girişi", "donanım"]);

const cases = {
  async "ES-047"() {
    return { ...await checkContourProjectGuard(), ...await checkContourRetiredExport() };
  },
  "ES-094": checkToyArmLength,
  "ES-095": checkPrimitiveMirroredAssembly,
  "ES-096": () => checkPrimitivePortableAssembly(),
  "ES-097": () => checkPrimitiveRelativeAxis(),
  "ES-098": checkPrimitiveQuarterTurnHistory,
  "ES-099": checkScopedGlbCopy,
  "ES-100": checkTranslatedProjectCopy,
  "ES-005": checkToyArmAmbiguity,
  "ES-033": checkStackedShelfHistory,
  "ES-043": checkHingeMotion,
  "ES-050": checkUnsupportedSceneFile,
  "ES-048": checkLampExportCancellation,
  async "ES-044"() {
    const road = { start: -1.6, end: 1.6, z: .17 };
    const trace = reviewFurnitureTravel(road);
    const clear = reviewFurnitureTravel({ ...road, z: .9 });
    assert.ok(trace && clear);
    const round = n => Math.round(n * 1e6) / 1e6;
    assert.deepEqual(trace.merged.map(({ start, end }) => [round(start), round(end)]), [[.20625, .79375]]);
    assert.deepEqual(clear.merged, []);
    const states = [0, trace.impacts[0].start, .5, trace.merged[0].end, 1]
      .map(value => sampleFurnitureTravel(trace, value).state);
    assert.deepEqual(states, ["clear", "contact", "overlap", "contact", "clear"]);
    const first = [trace.impacts[0].chair, trace.impacts[0].table];
    assert.deepEqual(first, ["Sandalye sırtı", "Masa tablası"]);
    const reverse = reviewFurnitureTravel({ ...road, start: road.end, end: road.start });
    assert.deepEqual(reverse.merged.map(({ start, end }) => [round(start), round(end)]), [[.20625, .79375]]);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const samples = [];
      for (const phase of [0, .5, 1]) {
        const pose = sampleFurnitureTravel(trace, phase);
        const fixture = makeFurnitureTravel(pose.x, road.z);
        try {
          const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(fixture.scene), "");
          const chair = scene.getObjectByName("Sandalye"), table = scene.getObjectByName("Masa");
          assert.equal(chair.children.length, 6);
          assert.equal(table.children.length, 5);
          const overlap = chair.children.some(a => table.children.some(b => {
            const box = new Box3().setFromObject(a, true).intersect(new Box3().setFromObject(b, true));
            const dims = box.getSize(new Vector3());
            return dims.x > 1e-8 && dims.y > 1e-8 && dims.z > 1e-8;
          }));
          samples.push({ x: round(chair.position.x), overlap });
        } finally { fixture.dispose(); }
      }
      assert.deepEqual(samples, [{ x:-1.6, overlap:false }, { x:0, overlap:true }, { x:1.6, overlap:false }]);
      return { interval: [.20625,.79375], states, firstPair: first, samples, clearLaneZ: .9, reverseChecked: true, physicalSimulation: false };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },
  async "ES-030"() {
    const make = side => makeCreativeScene("room-v1", "Modern çalışma odası", undefined, undefined, undefined, side);
    const assembled = make("right"), moved = make("left");
    const snapshot = readRoomProjection(assembled), left = readRoomProjection(moved);
    assert.ok(snapshot && left);
    const ids = snapshot.counts.map(group => group.id), counts = snapshot.counts.map(group => group.count);
    assert.deepEqual(ids, ["oda-zemin", "oda-duvar", "oda-mobilya", "oda-aydinlatma"]);
    assert.deepEqual(counts, [14, 11, 18, 10]);
    assert.deepEqual(left.counts, snapshot.counts);
    assert.deepEqual(left.dimensions, snapshot.dimensions);
    const round = values => values.map(n => Math.round(n * 1000) / 1000);
    const projections = ROOM_VIEWS.map(view => projectRoomView(snapshot, view));
    assert.deepEqual(projections.map(view => view.shapes.length), [53, 53, 53]);
    assert.equal(new Set(projections.map(view => JSON.stringify(view.shapes))).size, 3);
    const spans = projections.map(view => round([view.width, view.height]));
    assert.deepEqual(spans, [[3.7, 2.04], [2.95, 2.04], [3.7, 2.95]]);
    const leftViews = ROOM_VIEWS.map(view => projectRoomView(left, view));
    assert.notDeepEqual(leftViews[0].shapes, projections[0].shapes);
    assert.deepEqual(leftViews[1].shapes, projections[1].shapes);
    assert.notDeepEqual(leftViews[2].shapes, projections[2].shapes);
    assert.deepEqual(leftViews.map(view => round([view.width, view.height])), spans);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(assembled), "");
      let meshes = 0;
      scene.traverse(node => { if (node.isMesh) meshes++; });
      assert.equal(meshes, snapshot.meshCount);
      const bounds = round(new Box3().setFromObject(scene, true).getSize(new Vector3()).toArray());
      assert.deepEqual(bounds, round(snapshot.dimensions));
      return { ids, counts, meshes, views: spans, assembledBounds: bounds, movedDeskShiftsProjectionIn: ["front", "top"],
        derivedFromModelVertices: true, independentlyReopenedGlb: true, estimatesVisibility: false };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },
  async "ES-041"() {
    const id = TOY_ARM_IDS[0], untouched = TOY_ARM_IDS[1];
    let design = changeToyRobot(null, { kind: "new", color: "mavi" });
    for (const command of [parseToyArmOperation("Sol kolu 20 derece kaldır"),
      parseToyArmOperation("Sağ kolu 35 derece kaldır"), parseToyArmPitch("Sol kolu X ekseninde 15 derece döndür; sağ kola dokunma.")]) {
      assert.ok(command);
      design = changeToyRobot(design, command);
    }
    const sceneState = { modelId: "toy-robot-v1", design: design.current };
    const channel = { end: 30, delay: 0, interior: { at: .5, angle: 55 } };
    const channels = { [id]: channel };
    const times = [0, .25, .5, .75, 1], expected = [20, 37.5, 55, 42.5, 30];
    assert.deepEqual(design.current.armPitch, { [id]: 15, [untouched]: 0 });
    const plan = planToyArmClip("", sceneState, channels, 1);
    assert.deepEqual(plan.map(t => t.id), [id]);
    assert.deepEqual(times.map(t => previewToyArmAngle(plan[0], t)), expected);
    for (const interior of [{ at: 0, angle: 55 }, { at: 1, angle: 55 }, { at: .5, angle: 61 }]) {
      assert.equal(planToyArmClip("", sceneState, { [id]: { ...channel, interior } }, 1), null);
    }
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { scene, animations } = await new GLTFLoader().parseAsync(await exportToyArmClip("", sceneState, channels, 1), "");
      const [clip] = animations;
      assert.equal(clip.duration, 1);
      assert.equal(clip.tracks.length, 1);
      assert.deepEqual([...clip.tracks[0].times], [0, .5, 1]);
      let selected, other;
      scene.traverse(node => { if (node.userData.partId === id) selected = node; if (node.userData.partId === untouched) other = node; });
      assert.ok(selected && other);
      const opposite = other.quaternion.clone();
      const pivot = selected.getWorldPosition(new Vector3());
      const mixer = new AnimationMixer(scene);
      const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      const sampled = [];
      for (const [i, t] of times.entries()) {
        mixer.update(i ? t - times[i-1] : 0);
        const q = new Quaternion().setFromEuler(new Euler(Math.PI / 12, 0, -expected[i] * Math.PI / 180, "XYZ"));
        assert.ok(selected.quaternion.angleTo(q) < .001);
        assert.ok(other.quaternion.angleTo(opposite) < .001);
        assert.ok(selected.getWorldPosition(new Vector3()).distanceTo(pivot) < 1e-6);
        const angle = new Euler().setFromQuaternion(selected.quaternion).z;
        sampled.push(Math.round(-angle * 1800 / Math.PI) / 10);
      }
      assert.deepEqual(sampled, expected);
      return { movedId: id, fixedId: untouched, keyframeSeconds: [0, .5, 1], sampledSeconds: times, observedDegrees: sampled,
        localXPitchDegrees: 15, pivotFixed: true, oppositeShoulderFixed: true };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },
  async "ES-037"() {
    // Two decorative cup profiles agree in X/Y but occupy different Z ranges.
    // Reconstruct neither: project source cells first, then feed only real PNGs to the product.
    const drawn = (x, row) => (x >= 1 && x <= 4 && row >= 1 && row <= 5)
      || (x === 5 && (row === 2 || row === 4)) || (x === 6 && row >= 2 && row <= 4);
    const cases = [];
    for (const zCells of [2, 5]) {
      const fixture = [];
      for (let row = 0; row < 7; row++) for (let x = 0; x < 8; x++) {
        if (drawn(x, row)) for (let z = 0; z < zCells; z++) fixture.push({ x, row, z });
      }
      const maxRearPlane = (Math.max(...fixture.map(cell => cell.z)) + 1) * 2.5;
      const photo = silhouetteFixturePng(8, 7, (x, row) => fixture.some(cell => cell.x === x && cell.row === row));
      const decoded = await readSilhouettePng(photo, new AbortController().signal, decodeSilhouetteFixture, bitmap => bitmap.rgba);
      assert.equal(decoded.kind, "ready");
      const report = measureFrontSilhouette(decoded.mask, parseSilhouetteScale("2,5"));
      assert.deepEqual(report, { source: "front-mask", pixels: { left: 1, top: 1, width: 6, height: 5 },
        scaleMmPerPixel: 2.5, projectedMm: { width: 15, height: 12.5 }, depthMm: null, backFace: null });
      assert.equal(measureFrontSilhouette(decoded.mask, null).projectedMm, null);
      cases.push({ report, maxRearPlane, photoBytes: new Uint8Array(await photo.arrayBuffer()) });
    }
    assert.deepEqual(cases[0].photoBytes, cases[1].photoBytes);
    assert.deepEqual(cases[0].report, cases[1].report);
    const rearPlanes = cases.map(fixture => fixture.maxRearPlane);
    assert.deepEqual(rearPlanes, [5, 12.5]);
    return { source: "front-mask", projectedPixels: [6, 5], projectedMm: [15, 12.5], scaleMmPerPixel: 2.5,
      identicalInputWithDifferentFixtureRearPlanesMm: rearPlanes, unknownBackAndDepth: true, noMmWithoutScale: true };
  },
  async "ES-093"() {
    const sources = {};
    for (const [view, file] of Object.entries(silhouetteFixtureSet())) {
      const result = await readSilhouettePng(file, new AbortController().signal, decodeSilhouetteFixture, bitmap => bitmap.rgba);
      assert.equal(result.kind, "ready"); sources[view] = result.mask;
    }
    const encoded = serializeSilhouetteProject(sources, 2.5, 2);
    assert.ok(encoded);
    const file = new Blob([encoded]);
    const opened = await readSilhouetteProject(file, new AbortController().signal);
    assert.equal(opened.kind, "ready");
    assert.deepEqual(opened.project.sources, sources);
    assert.equal(opened.project.cutLayers, 2);
    const revised = trimSilhouetteVolume(opened.project.original, 3);
    const restored = opened.project.original;
    assert.deepEqual([opened.project.applied.filled.length, revised.filled.length, restored.filled.length], [8,10,12]);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const models = [];
      for (const volume of [opened.project.applied, revised, restored]) {
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(makeSilhouetteVolumeMesh(volume)), "");
        const bounds = new Box3().setFromObject(scene).getSize(new Vector3()).toArray()
          .map(m => Math.round(m * 1e6) / 1000);
        let mesh; scene.traverse(node => { if (node.isMesh) mesh = node; });
        models.push({ bounds, triangles: mesh.geometry.index.count / 3 });
      }
      assert.deepEqual(models.map(model => model.bounds), [[10,5,7.5], [10,7.5,7.5], [10,10,7.5]]);
      assert.deepEqual(models.map(model => model.triangles), [64,76,88]);
      assert.equal(await file.text(), encoded);
      return { cellMm: opened.project.cellMm, fileBytes: file.size, unchangedSourceMasks: true,
        layers: [2,3,5], counts: [8,10,12], models };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },
  async "ES-036"() {
    const sources = {};
    for (const [view, file] of Object.entries(silhouetteFixtureSet())) {
      const result = await readSilhouettePng(file, new AbortController().signal, decodeSilhouetteFixture, bitmap => bitmap.rgba);
      assert.equal(result.kind, "ready");
      sources[view] = result.mask;
    }
    const estimate = reconstructSilhouettes(sources, parseSilhouetteScale("2,5"));
    assert.equal(estimate.kind, "ready");
    assert.equal(estimate.volume.filled.length, 12);
    const trimmed = trimSilhouetteVolume(estimate.volume, 2);
    assert.equal(trimmed.filled.length, 8);
    assert.equal(estimate.volume.filled.length, 12);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      async function inspect(volume) {
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(makeSilhouetteVolumeMesh(volume)), "");
        scene.updateMatrixWorld(true);
        const dimensionsMm = new Box3().setFromObject(scene).getSize(new Vector3()).toArray()
          .map(m => Math.round(m * 1e6) / 1000);
        let mesh;
        scene.traverse(node => { if (node.isMesh) mesh = node; });
        const positions = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
        const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3();
        let signedVolume = 0;
        for (let i = 0; i < index.count; i += 3) {
          a.fromBufferAttribute(positions, index.getX(i)).applyMatrix4(mesh.matrixWorld);
          b.fromBufferAttribute(positions, index.getX(i+1)).applyMatrix4(mesh.matrixWorld);
          c.fromBufferAttribute(positions, index.getX(i+2)).applyMatrix4(mesh.matrixWorld);
          signedVolume += a.dot(n.crossVectors(b, c)) / 6;
        }
        return { dimensionsMm, triangles: index.count / 3, volumeMm3: Math.round(signedVolume * 1e11) / 100 };
      }
      const baseline = await inspect(estimate.volume), edited = await inspect(trimmed), restored = await inspect(estimate.volume);
      assert.deepEqual(restored, baseline);
      assert.deepEqual(baseline, { dimensionsMm: [10,10,7.5], triangles: 88, volumeMm3: 187.5 });
      assert.deepEqual(edited, { dimensionsMm: [10,5,7.5], triangles: 64, volumeMm3: 125 });
      assert.ok(baseline.volumeMm3 < baseline.dimensionsMm.reduce((volume, mm) => volume * mm, 1));
      return { cellMm: 2.5, scaleSource: "elle girilen ortak piksel ölçüsü", occupied: [12,8],
        baseline, edited, unseenFacesAreEstimates: true, restoreReopened: true };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },
  async "ES-012"() {
    const input = "Sol kolu X ekseninde 15 derece döndür; sağ kola dokunma.";
    const command = parseToyArmPitch(input);
    assert.deepEqual(command, { kind: "set-shoulder-pitch", partId: TOY_ARM_IDS[0], angleDegrees: 15 });
    const first = changeToyRobot(null, { kind: "new", color: "mavi" });
    const prior = changeToyRobot(changeToyRobot(first, parseToyArmOperation("Sol kolu 20 derece kaldır")),
      parseToyArmOperation("Sağ kolu 35 derece kaldır"));
    const next = changeToyRobot(prior, command);
    assert.deepEqual(next.current.arms, prior.current.arms);
    assert.deepEqual(next.current.armPitch, { [TOY_ARM_IDS[0]]: 15, [TOY_ARM_IDS[1]]: 0 });
    const undone = changeToyRobot(next, { kind: "undo" });
    const project = serializeToyRobotProject(next);
    assert.equal(JSON.parse(project).version, 2);
    const reopened = await readToyRobotProject(new Blob([project]));
    assert.deepEqual(reopened, { kind: "ready", history: next });
    assert.equal(JSON.parse(serializeToyRobotProject(prior)).version, 1);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      async function snapshot(design) {
        const bytes = await exportCreativeGlb(makeCreativeScene("toy-robot-v1", "", { modelId: "toy-robot-v1", design }));
        const { scene } = await new GLTFLoader().parseAsync(bytes, "");
        const snapshot = {};
        const fixed = [];
        scene.updateMatrixWorld(true);
        scene.traverse(node => {
          const id = node.userData.partId;
          if (TOY_ARM_IDS.includes(id)) {
            snapshot[id] = {
              world: node.getWorldQuaternion(new Quaternion()), local: node.quaternion.clone(),
              pivot: node.getWorldPosition(new Vector3()).toArray(),
            };
          }
          if (node.isMesh && !TOY_ARM_IDS.includes(node.parent.userData.partId)) fixed.push(node.matrixWorld.toArray());
        });
        return { snapshot, fixed };
      }
      const baseline = await snapshot(prior.current);
      const edited = await snapshot(reopened.history.current);
      const restored = await snapshot(undone.current);
      assert.deepEqual(restored, baseline);
      const [left, right] = TOY_ARM_IDS;
      const delta = edited.snapshot[left].world.clone().multiply(baseline.snapshot[left].world.clone().invert());
      const expected = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 12);
      assert.ok(delta.angleTo(expected) < 1e-6);
      assert.deepEqual(edited.snapshot[right], baseline.snapshot[right]);
      assert.deepEqual(edited.snapshot[left].pivot, baseline.snapshot[left].pivot);
      assert.deepEqual(edited.fixed, baseline.fixed);
      return { movedId: left, unchangedId: right, worldAxis: "X", pitchDegrees: 15, fixedMeshes: baseline.fixed.length,
        priorSideRaise: [20, 35], sameShoulderPivot: true, undoRestoresGlb: true, editableVersion: 2 };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },
  async "ES-004"() {
    const intent = parseLampFinishBrief("Renkten söz etmeden mat gölgeli bir masa lambası tasarla.");
    assert.deepEqual(intent, { kind: "new", finish: "matte" });
    const empty = { kind: "empty" };
    const plan = previewLampFinish(empty, intent);
    assert.ok(plan);
    assert.equal(confirmLampFinish({ kind: "empty" }, plan), null);
    const matte = confirmLampFinish(empty, plan);
    const original = changeLamp(matte, { kind: "undo" });
    assert.equal(matte.current.color, "beyaz");
    const blue = changeLamp(original, { kind: "color", color: "mavi" });
    const open = { kind: "lamp", history: blue };
    const edit = previewLampFinish(open, parseLampFinishBrief("Lambanın dış yüzeyini mat yap."));
    const blueMatte = confirmLampFinish(open, edit);
    assert.equal(blueMatte.current.color, "mavi");
    assert.equal(previewLampFinish(open, intent), null);
    assert.equal(previewLampFinish(empty, edit.intent), null);
    const reopened = await readLampProject(new Blob([serializeLampProject(blueMatte.current)]));
    assert.deepEqual(reopened, { kind: "ready", design: blueMatte.current });
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      async function snapshot(design) {
        const bytes = await exportCreativeGlb(makeCreativeScene("lamp-v1", "", undefined, undefined, { modelId: "lamp-v1", design }));
        const { scene } = await new GLTFLoader().parseAsync(bytes, "");
        const data = [];
        scene.updateMatrixWorld(true);
        scene.traverse(mesh => {
          if (!mesh.isMesh) return;
          const material = mesh.material;
          data.push({
            part: mesh.parent.userData.lampPartId,
            vertices: Array.from(mesh.geometry.getAttribute("position").array),
            indices: Array.from(mesh.geometry.index.array),
            transform: mesh.matrixWorld.toArray(),
            color: material.color.toArray(),
            surface: [material.roughness, material.metalness],
          });
        });
        return data;
      }
      const baseline = await snapshot(original.current);
      const updated = await snapshot(matte.current);
      const undone = await snapshot(changeLamp(matte, { kind: "undo" }).current);
      assert.equal(baseline.length, 6);
      assert.deepEqual(undone, baseline);
      const withoutSurface = values => values.map(({ surface, ...data }) => data);
      assert.deepEqual(withoutSurface(updated), withoutSurface(baseline));
      const differences = updated.filter((mesh, i) => String(mesh.surface) !== String(baseline[i].surface));
      assert.deepEqual(differences.map(mesh => mesh.part), ["lamba-abajur", "lamba-govde", "lamba-taban"]);
      assert.ok(differences.every(mesh => mesh.surface[0] === .82 && mesh.surface[1] === 0));
      const blueBaseline = await snapshot(blue.current);
      const blueUpdated = await snapshot(reopened.design);
      assert.deepEqual(withoutSurface(blueUpdated), withoutSurface(blueBaseline));
      assert.deepEqual(blueUpdated.map(mesh => mesh.surface), updated.map(mesh => mesh.surface));
      return { changedParts: differences.map(mesh => mesh.part), matte: [.82, 0],
        original: [.48, .14], unchangedMeshes: 3, colorsKept: ["beyaz", "mavi"],
        undoRestoresGlb: true, staleProposalRejected: true, editableFinishRestored: true };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },
  async "ES-092"() {
    const brief = parseStackedShelfBrief(STACKED_SHELF_SAMPLE);
    assert.equal(brief.kind, "ready");
    const file = saveStackedShelfFile(brief.draft);
    assert.ok(file && file.size <= 1024);
    const json = JSON.parse(await file.text());
    assert.deepEqual(Object.keys(json), ["format", "version", "unit", "widths"]);
    const revised = await readStackedShelfFile(file);
    assert.deepEqual(revised, brief.draft);
    for (const bad of [{ unit: "cm" }, { version: 2 }, { name: "özel dosya" }, { widths: [300, 450.25, 600] }]) {
      assert.equal(await readStackedShelfFile(new Blob([JSON.stringify({ ...json, ...bad })])), null);
    }
    assert.equal(await readStackedShelfFile({ size: 1025, arrayBuffer() { assert.fail("size gate reads"); } }), null);
    assert.equal(await readStackedShelfFile(new Blob([new Uint8Array([0xC3, 0x28])])), null);
    const empty = startGeometryHistory();
    const proposal = previewStackedShelf(empty, revised);
    assert.equal(empty.current, null);
    const restored = applyStackedShelf(empty, proposal);
    const edit = parseStackedShelfBrief(formatStackedShelfBrief(restored.current).replace("450", "475"));
    assert.equal(edit.kind, "ready");
    const applied = applyStackedShelf(restored, previewStackedShelf(restored, edit.draft));
    assert.equal(applyStackedShelf(applied, proposal), applied);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const snapshots = [];
      for (const revision of [restored, applied, stepGeometryRevision(applied, "undo")]) {
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(makeStackedShelf(revision.current)), "");
        const saved = [];
        scene.traverse(node => {
          if (!node.isMesh) return;
          const extent = new Box3().setFromObject(node, true).getSize(new Vector3()).toArray().map(n => Math.round(n * 1000));
          saved.push([node.userData.stackedShelfPartId, ...extent]);
        });
        snapshots.push(saved);
      }
      const ids = snapshots[0].map(part => part[0]);
      const widthsMm = snapshots.map(frame => frame.map(part => part[1]));
      assert.deepEqual(ids, ["raf-kat-1", "raf-kat-2", "raf-kat-3"]);
      assert.deepEqual(widthsMm, [[300, 450, 600], [300, 475, 600], [300, 450, 600]]);
      assert.deepEqual(snapshots[0], snapshots[2]);
      assert.deepEqual(snapshots[1], [snapshots[0][0], [ids[1], 475, 18, 180], snapshots[0][2]]);
      return { ids, widthsMm, projectBytes: file.size, invalidFilesRejected: true, staleRejected: true };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },

  async "ES-003"() {
    const brief = parseStackedShelfBrief(STACKED_SHELF_SAMPLE);
    const transcript = stageVoiceReview(null,
      "Üç katlı duvar rafı oluştur; otuz, kırk beş ve altmış metre genişlikleri ayrı adlandır.", "microphone");
    assert.equal(parseStackedShelfBrief(transcript.text).kind, "syntax");
    const spoken = parseStackedShelfBrief(appendReviewedText("", transcript.text.replace("altmış metre", "altmış santimetre")));
    assert.equal(brief.kind, "ready");
    assert.deepEqual(spoken, brief);
    assert.equal(parseStackedShelfBrief("Üç katlı duvar rafı oluştur; 30 ve 60 cm genişlikleri ayrı adlandır.").kind, "count");
    const start = startGeometryHistory();
    const proposal = previewStackedShelf(start, brief.draft);
    assert.equal(start.current, null);
    const applied = applyStackedShelf(start, proposal);
    const second = parseStackedShelfBrief(STACKED_SHELF_SAMPLE.replace("45", "47,5"));
    assert.equal(second.kind, "ready");
    const edited = applyStackedShelf(applied, previewStackedShelf(applied, second.draft));
    const undone = stepGeometryRevision(edited, "undo");
    assert.equal(applyStackedShelf(undone, proposal), undone);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const mm = n => Math.round(n * 1000);
      async function reopened(history) {
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(makeStackedShelf(history.current)), "");
        const parts = [];
        scene.traverse(node => {
          if (!node.isMesh) return;
          const name = node.name, id = node.userData.stackedShelfPartId;
          const bounds = new Box3().setFromObject(node, true);
          parts.push({ name, id, size: bounds.getSize(new Vector3()).toArray().map(mm), y: mm(bounds.getCenter(new Vector3()).y) });
        });
        return parts;
      }
      const baseline = await reopened(applied), alternative = await reopened(edited), restored = await reopened(undone);
      assert.deepEqual(restored, baseline);
      const ids = baseline.map(part => part.id);
      const names = baseline.map(part => part.name);
      const widthsMm = baseline.map(part => part.size[0]);
      const heightsMm = baseline.map(part => part.y);
      assert.deepEqual(names, ["Kat_1", "Kat_2", "Kat_3"]);
      assert.deepEqual(ids, ["raf-kat-1", "raf-kat-2", "raf-kat-3"]);
      assert.deepEqual(widthsMm, [300, 450, 600]);
      assert.deepEqual(heightsMm, [9, 209, 409]);
      baseline.forEach(part => assert.deepEqual(part.size.slice(1), [18, 180]));
      assert.deepEqual(alternative, [baseline[0], { ...baseline[1], size: [475, 18, 180] }, baseline[2]]);
      return { names, ids, widthsMm, heightsMm, revisedMiddleMm: 475, restoredMiddleMm: 450, rejectsIncomplete: true };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },

  async "ES-088"() {
    const original = emptyPlanHistory();
    const base = applyPrimitivePlan(original, reviewPrimitivePlan(original, [
      "Mavi kutu 20 × 12 × 14 mm; merkez 0 × 0 × 0 mm",
      "Sarı kutu 10 × 12 × 10 mm; merkez 32 × 3 × -1 mm",
      "Yeşil kutu 10 × 10 × 10 mm; merkez 0 × 28 × 0 mm",
    ].join("\n")));
    const spoken = stageVoiceReview(null, "Seçili kutunun aralığını iki virgül otuz beş milimetre yay.", "microphone");
    assert.equal(parsePrimitiveFaceGapText(spoken.text), null);
    const reviewed = parsePrimitiveFaceGapText(appendReviewedText("", spoken.text.replace("yay.", "yap.")));
    assert.equal(reviewed, parsePrimitiveFaceGapText("Seçili kutunun aralığını 2,35 mm yap"));
    const preview = reviewPrimitiveFaceGap(base, "parca-2", "parca-1", "X", "positive", reviewed);
    assert.equal(preview.kind, "ready");
    assert.deepEqual(base.current[1].center, [32, 3, -1]);
    const placed = applyPrimitivePlan(base, preview.plan);
    assert.equal(applyPrimitivePlan(placed, preview.plan), placed);
    const negativeReview = reviewPrimitiveFaceGap(placed, "parca-2", "parca-1", "X", "negative", "0");
    assert.equal(negativeReview.kind, "ready");
    const contact = applyPrimitivePlan(placed, negativeReview.plan);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      async function snapshot(history) {
        const bytes = await exportCreativeGlb(makePrimitivePlan(history.current));
        const { scene } = await new GLTFLoader().parseAsync(bytes, "");
        const data = {};
        scene.traverse(node => {
          if (!node.isMesh) return;
          const box = new Box3().setFromObject(node, true);
          const mm = n => Math.round(n * 100000) / 100;
          data[node.userData.primitivePartId] = {
            at: node.position.toArray().map(mm), lo: box.min.toArray().map(mm), hi: box.max.toArray().map(mm),
          };
        });
        return data;
      }
      const initial = await snapshot(base), positive = await snapshot(placed), negative = await snapshot(contact);
      const restored = await snapshot(undoPrimitivePlan(contact));
      for (const result of [positive, negative, restored]) {
        assert.deepEqual(Object.keys(result), ["parca-1", "parca-2", "parca-3"]);
        assert.deepEqual(result["parca-1"], initial["parca-1"]);
        assert.deepEqual(result["parca-3"], initial["parca-3"]);
        assert.deepEqual(result["parca-2"].at.slice(1), [3, -1]);
      }
      assert.deepEqual(positive, restored);
      const rightGap = positive["parca-2"].lo[0] - positive["parca-1"].hi[0];
      const leftGap = negative["parca-1"].lo[0] - negative["parca-2"].hi[0];
      near(rightGap, 2.35);
      near(leftGap, 0);
      assert.deepEqual([initial, positive, negative, restored].map(item => item["parca-2"].at[0]), [32, 17.35, -15, 17.35]);
      return { movedId: "parca-2", centerXmm: [32, 17.35, -15, 17.35], faceGapsMm: [2.35, 0],
        fixedIds: ["parca-1", "parca-3"], staleRejected: true, typedAndReviewedSpeech: true };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },
  async "ES-013"() {
    const typed = parseDeskPlacementIntent("Masayı pencerenin soluna al.");
    const speech = stageVoiceReview(null, "Masayı pencerenin soluna alt.", "microphone");
    assert.equal(parseDeskPlacementIntent(speech.text), null);
    const reviewed = parseDeskPlacementIntent(appendReviewedText("", speech.text.replace("alt.", "al.")));
    assert.equal(typed, "left");
    assert.equal(reviewed, typed);
    const proposal = reviewDeskPlacement(ORIGINAL_DESK, reviewed);
    assert.ok(proposal);
    assert.equal(ORIGINAL_DESK.side, "right");
    const moved = applyDeskPlacement(ORIGINAL_DESK, proposal);
    assert.equal(applyDeskPlacement(moved, proposal), moved);
    const reverted = undoDeskPlacement(moved);
    assert.equal(reverted.side, "right");
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const snapshots = [];
      for (const rev of [ORIGINAL_DESK, moved, reverted]) {
        const bytes = await exportCreativeGlb(makeCreativeScene("room-v1", "Modern çalışma odası", undefined, undefined, undefined, rev.side));
        const { scene } = await new GLTFLoader().parseAsync(bytes, "");
        scene.updateMatrixWorld(true);
        const desk = [], fixed = [];
        let deskGroup;
        scene.traverse(node => { if (node.userData?.roomDeskId === ROOM_DESK_ID) { assert.equal(deskGroup, undefined); deskGroup = node; } });
        assert.ok(deskGroup);
        scene.traverse(node => {
          if (!node.isMesh) return;
          const values = { name: node.name, matrix: node.matrixWorld.toArray(), points: Array.from(node.geometry.attributes.position.array), index: Array.from(node.geometry.index.array), color: node.material.color.getHex() };
          (node.parent === deskGroup ? desk : fixed).push(values);
        });
        assert.equal(desk.length, 9);
        snapshots.push({ desk, fixed, id: deskGroup.userData.roomDeskId });
      }
      const [before, after, undo] = snapshots;
      assert.deepEqual(before, undo);
      assert.deepEqual(before.fixed, after.fixed);
      assert.equal(before.id, after.id);
      for (const [i, mesh] of after.desk.entries()) {
        const reference = before.desk[i];
        near(mesh.matrix[12] - reference.matrix[12], -1.09);
        mesh.matrix[12] = reference.matrix[12];
        assert.deepEqual(mesh, reference);
      }
      return { movedX: -1.09, fixed: before.fixed.length, deskMeshes: before.desk.length, id: before.id, undo: true, typedAndReviewedSpeech: true };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },
  async "ES-039"() {
    // Real small PNG of a synthetic front silhouette; decoder boundary is instrumented.
    const picture = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAMgAAACWCAAAAAC+t5jFAAAAx0lEQVR4nO3PQRHAIADAMOTMvx7EoGC/3RFYo6AdzyXG7oCvNKJpRNOIphFNI5pGNI1oGtE0omlE04imEU0jmkY07yOT1IimEU0jmkY0jWga0TSiaUTTiKYRTSOaRjSNaBrRNKJpRNOIphFNI5pGNI1oGtE0omlE04imEU0jmkY0jWga0TSiaUTTiKYRTSOaRjSNaBrRNKJpRNOIphFNI5pGNH8eOUwjmkY0jWga0TSiaUTTiKYRTSOaRjSNaBrRNKJpRHPNyALjhGbqjNGmpgAAAABJRU5ErkJggg==", "base64");
    const controller = new AbortController();
    const sources = {};
    let decoded = 0;
    for (const id of ["front", "side", "top"]) {
      const file = new File([picture], id + ".png", { type: "image/png" });
      const result = await readOrthographicStill(file, controller.signal, async () => ({
        width: 200, height: 150, close: () => { decoded++; },
      }));
      assert.equal(result.kind, "ready");
      sources[id] = result.source;
    }
    assert.equal(decoded, 3);
    assert.ok(sources.front.fingerprint);
    assert.equal(sources.front.fingerprint, sources.top.fingerprint);
    const rejected = estimateOrthographicInputs(DEMO_REFERENCE_MM, DEMO_VIEWS, {}, sources);
    assert.deepEqual(rejected, { kind: "duplicate-still", first: "front", repeated: "side" });
    assert.equal(estimateOrthographicInputs(DEMO_REFERENCE_MM, DEMO_VIEWS, {}, {}).kind, "envelope");
    const recoded = await withOrthographicPngFixture(async ({ first, sameView, differentView, decode }) => {
      const differentFiles = {};
      for (const [id, file] of [["front", first], ["side", sameView], ["top", differentView]]) {
        const result = await readOrthographicStill(file, controller.signal, decode);
        assert.equal(result.kind, "ready");
        differentFiles[id] = result.source;
      }
      assert.equal(new Set(Object.values(differentFiles).map(source => source.fingerprint)).size, 3);
      const verdict = estimateOrthographicInputs(DEMO_REFERENCE_MM, DEMO_VIEWS, {}, differentFiles);
      assert.deepEqual(verdict, { kind: "duplicate-still-pixels", first: "front", repeated: "side" });
      return [verdict.first, verdict.repeated];
    });
    return { selectedFiles: 3, uniqueFiles: 1, sameDecodedPicture: recoded, duplicate: [rejected.first, rejected.repeated], envelopeCreated: false,
      scope: "Birebir aynı dosya veya aynı görünür pikseller; açı tanıma değil." };
  },
  async "ES-045"() {
    const authored = changeLamp(null, parseLampDesign("Bir mavi masa lambası tasarla"));
    const design = { modelId: "lamp-v1", design: authored.current };
    const previousReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const glb = async () => {
        const { scene } = await new GLTFLoader().parseAsync(
          await exportCreativeGlb(makeCreativeScene("lamp-v1", "", undefined, undefined, design)), "");
        scene.updateMatrixWorld(true);
        const meshes = [];
        scene.traverse(node => { if (node.isMesh) meshes.push({
          matrix: node.matrixWorld.toArray(), points: Array.from(node.geometry.getAttribute("position").array),
        }); });
        return meshes;
      };
      const baseline = await glb();
      const path = prepareLampCameraPath(design);
      const frames = [0, 1500, 3000].map(time => path.preview(time));
      assert.ok(frames.every(frame => frame?.length === 6 && frame.every(mesh => mesh.path.startsWith("M"))));
      assert.equal(new Set(frames.map(frame => frame[0].path)).size, 3);
      assert.deepEqual(frames[1], path.preview(1500));
      const saved = JSON.parse(path.serialize());
      assert.deepEqual(saved.frames, [0,1500,3000].map(time => path.frameAt(time)));
      assert.ok(saved.frames.every(frame => frame.lookAt.every((coord, idx) => coord === saved.frames[0].lookAt[idx])));
      assert.equal(new Set(saved.frames.map(frame => frame.position.join(","))).size, 3);
      assert.ok(!("model" in saved) && !("meshes" in saved));
      assert.equal(path.preview(-1), null);
      const after = await glb();
      assert.equal(baseline.length, 6);
      assert.deepEqual(after, baseline);
      return { positionsMs: saved.frames.map(frame => frame.atMs), projectedFrames: frames.length,
        meshesUnchanged: baseline.length, pathStoredSeparately: true };
    } finally { if (previousReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = previousReader; }
  },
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
  async "ES-014"() {
    const source = changeLamp(null, parseLampDesign("Bir mavi masa lambası tasarla"));
    const before = changeLamp(source, parseLampDesign("Gövde çubuğunun uzunluğunu 1,20 model birimi yap"));
    const edit = parseLampDesign("Gövde uzunluğunu 1,20 yerine 1,40 model birimi yap");
    assert.equal(changeLamp(source, edit), source, "The expected source length must still match");
    const after = changeLamp(before, edit);
    const selection = parseLampDesign("Abajuru seç");
    const target = lampDesignTitle(after.current);
    const selected = resolveLampPartSelection(true, "lamp-v1", target, selection.partId, target);
    assert.equal(selected, "Abajur");
    assert.equal(changeLamp(after, selection), after, "Selection never changes geometry or history");
    assert.equal(resolveLampPartSelection(true, "lamp-v1", target, selection.partId, lampDesignTitle(before.current)), undefined);
    const undo = changeLamp(after, parseLampDesign("Geri al"));
    assert.deepEqual(undo.current, before.current);
    assert.deepEqual(changeLamp(undo, parseLampDesign("Yinele")).current, after.current);
    const previousReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const reopen = async state => {
        const { scene } = await new GLTFLoader().parseAsync(
          await exportCreativeGlb(makeCreativeScene("lamp-v1", lampDesignTitle(state.current))), "");
        scene.updateMatrixWorld(true);
        const groups = LAMP_PARTS.map(({ id, label }) => {
          const group = scene.getObjectByName(label);
          assert.equal(group.userData.lampPartId, id);
          return group;
        });
        const shaft = groups[1].children.find(child => child.userData.lampElementId === "lamba-govde-cubuk");
        assert.ok(shaft?.isMesh);
        const fixed = groups.flatMap(group => group.children).filter(child => child !== shaft).map(child => ({
          world: child.matrixWorld.toArray(), color: child.material.color.toArray(),
          positions: Array.from(child.geometry.getAttribute("position").array),
          indices: Array.from(child.geometry.index.array),
        }));
        return { groups, body: new Box3().setFromObject(shaft, true), fixed };
      };
      const [old, revised, restored] = await Promise.all([before, after, undo].map(reopen));
      assert.deepEqual(revised.fixed, old.fixed);
      assert.deepEqual(restored.fixed, old.fixed);
      const lengths = [old, revised, restored].map(({ body }) => body.getSize(new Vector3()).y);
      lengths.forEach((v, i) => near(v, [1.2, 1.4, 1.2][i]));
      [old, revised, restored].forEach(({ body }) => near(body.max.y, .52));
      near(old.body.min.x, revised.body.min.x);
      near(old.body.max.z, revised.body.max.z);
      assert.equal(revised.groups.find(group => group.name === selected)?.userData.lampPartId, selection.partId);
      return { lengths: lengths.map(length => Number(length.toFixed(2))), fixedTop: .52,
        ids: LAMP_PARTS.map(part => part.id), selectedId: selection.partId, unmodifiedMeshes: revised.fixed.length };
    } finally {
      if (previousReader === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previousReader;
    }
  },
  async "ES-015"() {
    const source = beginBookmarkVariants();
    const reviewed = previewBookmarkCorner(source, "2,5");
    assert.ok(reviewed);
    assert.equal(source.variant, null);
    const changed = applyBookmarkCorner(source, reviewed);
    assert.equal(changed.original, source.original);
    assert.equal(changed.variant.cornerMm, 2.5);
    assert.equal(applyBookmarkCorner(changed, reviewed), changed);
    const saved = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      async function reopen(variant) {
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(makeBookmarkVariant(variant)), "");
        const meshes = [];
        scene.traverse(part => { if (part.isMesh) meshes.push(part); });
        assert.equal(meshes.length, 1);
        const mesh = meshes[0], coordinates = mesh.geometry.getAttribute("position");
        const index = mesh.geometry.index;
        const spans = new Box3().setFromObject(mesh, true).getSize(new Vector3()).toArray();
        const extents = spans.map(x => Math.round(x * 1e6) / 1000);
        const abs = i => index?.getX(i) ?? i;
        let area = 0;
        for (let k = 0; k < (index?.count ?? coordinates.count); k += 3) {
          const points = [0,1,2].map(n => abs(k + n));
          if (!points.every(n => Math.abs(coordinates.getZ(n) - .002) < 1e-8)) continue;
          const [a, b, c] = points.map(n => [coordinates.getX(n), coordinates.getY(n)]);
          area += Math.abs((b[0]-a[0])*(c[1]-a[1]) - (c[0]-a[0])*(b[1]-a[1])) / 2;
        }
        const roundArea = Math.round(area * 1e9) / 1000;
        const result = { extents, area: roundArea, positions: [...coordinates.array], color: mesh.material.color.getHex() };
        mesh.geometry.dispose(); mesh.material.dispose();
        return result;
      }
      const before = await reopen(source.original), first = await reopen(changed.original), second = await reopen(changed.variant);
      assert.deepEqual(before, first);
      assert.deepEqual([first.extents, second.extents], [[30, 130, 2], [30, 130, 2]]);
      assert.equal(first.color, second.color);
      assert.notDeepEqual(first.positions, second.positions);
      assert.deepEqual([first.area, second.area], [3900, 3887.5]); // Four 2.5 × 2.5 / 2 corner triangles removed.
      return { extentsMm: [first.extents, second.extents], topCapMm2: [first.area, second.area], originalUnchanged: true };
    } finally {
      if (saved === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = saved;
    }
  },
  async "ES-017"() {
    const saved = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const distances = [], states = [];
      for (const offset of [0, .1, -.1]) {
        const report = reviewFurnitureContact(offset);
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(makeFurnitureContact(offset)), "");
        const parts = FURNITURE_IDS.map(id => scene.getObjectByName(id));
        assert.ok(parts.every(part => part?.isMesh));
        const [left, right] = parts.map(part => new Box3().setFromObject(part, true));
        for (const bounds of [left, right]) {
          const size = bounds.getSize(new Vector3());
          near(size.x, .5); near(size.y, .75); near(size.z, .5);
          near(bounds.min.y, 0); near(bounds.min.z, -.25);
        }
        const measured = right.min.x - left.max.x;
        near(measured, offset);
        near(measured, report.distance);
        distances.push(Math.round(measured * 1000) / 1000);
        states.push(report.state);
      }
      assert.deepEqual(states, ["contact", "gap", "overlap"]);
      return { distances, states, tolerance: reviewFurnitureContact(0).tolerance };
    } finally {
      if (saved === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = saved;
    }
  },
  async "ES-023"() {
    const { readLampPlanes, previewLampPlanes } = await import("../src/components/lampSectionProfile.ts");
    const title = "Masa lambası · mavi · ölçek %120 · abajur 1,40 model birimi";
    const live = previewLampPlanes(title);
    assert.ok(live);
    assert.equal(previewLampPlanes(title + " · parçalar ayrı"), null);
    const previousReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { scene } = await new GLTFLoader().parseAsync(
        await exportCreativeGlb(makeCreativeScene("lamp-v1", title)), "");
      const reopened = readLampPlanes(scene, 1.2);
      assert.ok(reopened);
      assert.deepEqual(reopened.map(row => row.id), ["lamba-taban", "lamba-govde", "lamba-abajur"]);
      const expectedRadii = [
        .48 + (.42 - .48) * (.055 / .13),
        .085 + (.06 - .085) * (.72 / 1.24),
        (.7 + .24 * 140 / 116) / 2,
      ].map(value => value * 1.2);
      const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
      for (const [i, row] of reopened.entries()) {
        near(row.y, live[i].y);
        near(row.profile.width, 2 * expectedRadii[i]);
        near(row.profile.depth, 2 * expectedRadii[i]);
        near(row.profile.area, 12 * expectedRadii[i] ** 2 * Math.sin(Math.PI / 12));
        near(row.profile.area, live[i].profile.area);
        near(row.profile.width, live[i].profile.width);
      }
      const round = value => Math.round(value * 1000) / 1000 || 0;
      return { ids: reopened.map(row => row.id), heights: reopened.map(row => round(row.y)),
        widths: reopened.map(row => round(row.profile.width)), areas: reopened.map(row => round(row.profile.area)),
        reopenedGlb: true };
    } finally {
      if (previousReader === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previousReader;
    }
  },
  async "ES-018"() {
    let source = changeLamp(null, parseLampDesign("Bir mavi masa lambası tasarla"));
    source = changeLamp(source, parseLampDesign("Modeli yüzde 20 büyüt"));
    source = changeLamp(source, parseLampDesign("Abajur genişliğini 1,40 model birimi yap"));
    const split = changeLamp(source, parseLampDesign("Lambanın parçalarını ayır"));
    const joined = changeLamp(split, parseLampDesign("Lambanın parçalarını birleştir"));
    assert.deepEqual(joined.current, source.current);
    const undone = changeLamp(joined, parseLampDesign("Geri al"));
    assert.deepEqual(undone.current, split.current);
    assert.deepEqual(changeLamp(undone, parseLampDesign("Yinele")).current, source.current);
    const previousReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const readTransforms = async state => {
        const { scene } = await new GLTFLoader().parseAsync(
          await exportCreativeGlb(makeCreativeScene("lamp-v1", lampDesignTitle(state.current))), "");
        const groups = LAMP_PARTS.map(({ id, label }) => {
          const group = scene.getObjectByName(label);
          assert.equal(group.userData.lampPartId, id);
          assert.equal(group.children.length, 2);
          assert.ok(group.children.every(child => child.isMesh));
          return group;
        });
        scene.updateMatrixWorld(true);
        return {
          matrices: groups.map(group => Array.from(group.matrixWorld.elements)),
          positions: groups.map(group => group.getWorldPosition(new Vector3()).toArray()
            .map(value => Math.round(value * 10000) / 10000 || 0)),
          bounds: groups.map(group => new Box3().setFromObject(group, true)),
        };
      };
      const [before, separated, restored] = await Promise.all([source, split, joined].map(readTransforms));
      assert.deepEqual(restored.matrices, before.matrices);
      assert.deepEqual(restored.bounds, before.bounds);
      assert.deepEqual(separated.positions, [[0, .648, 0], [.864, 0, 0], [0, -.384, 0]]);
      assert.ok(separated.bounds.every((box, i) =>
        separated.bounds.every((other, j) => i === j || !box.intersectsBox(other))));
      return { ids: LAMP_PARTS.map(part => part.id), positions: [before.positions, separated.positions, restored.positions],
        exactRestoration: true };
    } finally {
      if (previousReader === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previousReader;
    }
  },
  "ES-019": async () => {
    let source = changeToyRobot(null, parseToyRobotDesign("Bir mavi oyuncak robot tasarla"));
    source = changeToyRobot(source, parseToyArmOperation("Sağ kolu 30 derece kaldır"));
    const review = previewShoulderWidth(source, "bir virgül yirmi dört");
    assert.equal(review.before, 90);
    assert.equal(review.after, 124);
    assert.equal(source.current.shoulderWidth, undefined);
    const edited = applyShoulderWidth(source, review);
    assert.equal(applyShoulderWidth(edited, review), edited);
    const undo = changeToyRobot(edited, { kind: "undo" });
    const redo = changeToyRobot(undo, { kind: "redo" });
    const saved = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const samples = [], frameWidths = [];
      for (const history of [source, edited, undo, redo]) {
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(robot(history)), "");
        const groups = [["toy.shoulder.left", "toy.arm.left"], ["toy.shoulder.right", "toy.arm.right"]];
        const offsets = [];
        const frame = scene.getObjectByName("Gövde");
        assert.equal(frame.userData.shoulderFrameId, "toy.body");
        const frameMesh = frame.children.find(child => child.isMesh);
        frameWidths.push(Math.round(new Box3().setFromObject(frameMesh, true).getSize(new Vector3()).x * 100));
        for (const [socketId, armId] of groups) {
          let joint, arm;
          scene.traverse(object => {
            if (object.userData.shoulderSocketId === socketId) joint = object;
            if (object.userData.partId === armId) arm = object;
          });
          assert.ok(joint && arm);
          assert.equal(joint.parent, frame);
          assert.equal(arm.parent, joint);
          const world = arm.getWorldPosition(new Vector3());
          near(world.distanceTo(joint.getWorldPosition(new Vector3())), 0);
          near(world.y, .68);
          near(world.z, 0);
          near(arm.rotation.z, armId === "toy.arm.right" ? Math.PI / 6 : 0);
          offsets.push(Math.round(world.x * 100));
        }
        samples.push(offsets);
      }
      assert.deepEqual(samples, [[-45, 45], [-62, 62], [-45, 45], [-62, 62]]);
      assert.deepEqual(frameWidths, [73, 107, 73, 107]);
      return { appliedAndUndonePositions: samples, frameWidths, frameId: "toy.body", connectionIds: ["toy.shoulder.left", "toy.shoulder.right"],
        childIds: ["toy.arm.left", "toy.arm.right"], preservedPose: true, staleRejected: true };
    } finally {
      if (saved === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = saved;
    }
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
  "ES-052": async () => {
    const initial = changeToyRobot(null, parseToyRobotDesign("Bir mavi oyuncak robot tasarla"));
    const posed = changeToyRobot(initial, parseToyArmOperation("Sağ kolu otuz derece kaldır"));
    const scaled = changeToyRobot(posed, parseToyRobotDesign("Robotu yüzde 20 büyüt"));
    const saved = changeToyRobot(scaled, { kind: "undo" });
    const text = serializeToyRobotProject(saved);
    assert.ok(text);
    const file = new File([text], "aura-oyuncak-robot.json", { type: "application/json" });
    const project = await readToyRobotProject(file);
    assert.equal(project.kind, "ready");
    assert.deepEqual(project.history, saved);
    assert.deepEqual(changeToyRobot(project.history, { kind: "undo" }).current, initial.current);
    assert.deepEqual(changeToyRobot(project.history, { kind: "redo" }).current, scaled.current);

    const assembled = robot(project.history);
    const review = reviewCreativePartMesh(assembled, "Eklem ve uzuvlar");
    assert.equal(review.status, "measured");
    assert.ok(review.triangles > 0);
    assert.equal(review.invalid, 0);
    const expected = ["Sol kol", "Sağ kol"].map((name, i) => {
      const part = assembled.getObjectByName(name);
      assert.equal(part.userData.partId, TOY_ARM_IDS[i]);
      near(part.rotation.z, i === 1 ? Math.PI / 6 : 0);
      part.updateMatrix();
      return { name, id: TOY_ARM_IDS[i], local: part.matrix.toArray() };
    });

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
      const bytes = await exportCreativeGlb(assembled);
      const { assembly } = readLocalGlbModel(bytes);
      assert.ok(assembly && assembly.totalTriangles >= review.triangles);
      const header = new DataView(bytes);
      assert.equal(header.getUint32(16, true), 0x4e4f534a);
      const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, header.getUint32(12, true))));
      for (const { name, id, local } of expected) {
        const matches = gltf.nodes.filter(node => node.extras?.partId === id);
        assert.equal(matches.length, 1);
        const [node] = matches;
        assert.equal(node.name, name);
        const actual = node.matrix ?? new Matrix4().compose(
          new Vector3(...(node.translation ?? [0, 0, 0])),
          new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
          new Vector3(...(node.scale ?? [1, 1, 1])),
        ).toArray();
        local.forEach((value, i) => near(value, actual[i]));
      }
      return { projectBytes: file.size, glbBytes: bytes.byteLength, glbTriangles: assembly.totalTriangles,
        reviewedPart: "Eklem ve uzuvlar", reviewedTriangles: review.triangles, armIds: TOY_ARM_IDS,
        openedAngles: project.history.current.arms, redoScale: scaled.current.scale };
    } finally {
      if (previous === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previous;
    }
  },
  "ES-053": () => {
    const scene = new Group();
    const base = new Mesh(new BoxGeometry(1, 1, 1));
    const compared = new Mesh(new BoxGeometry(1, 1, 1));
    base.name = "Taban";
    compared.name = "Blok";
    scene.add(base, compared);
    try {
      const measured = [1.1, 1, 0.9].map(offset => {
        compared.position.set(offset, 0, 0);
        const snapshot = measureAssembledScene(scene, [base.name, compared.name]);
        return compareCreativePartBoxes(snapshot.partBoxes, base.name, compared.name);
      });
      assert.deepEqual(measured.map(row => row?.kind), ["separate", "within-tolerance", "overlap"]);
      near(measured[0].boxDistance, .1);
      near(measured[1].boxDistance, 0);
      near(measured[2].boxDistance, 0);
      return { tolerance: PART_BOX_TOLERANCE, measured };
    } finally {
      [base, compared].forEach(part => { part.geometry.dispose(); part.material.dispose(); });
    }
  },
  "ES-040": () => {
    const front = { lengthMm: 15, spanPx: 30 };
    const wrong = estimateOrthographicEnvelope(20, DEMO_VIEWS, { front, side: { lengthMm: 18, spanPx: 60 } });
    assert.equal(wrong.kind, "check-disagreement");
    assert.equal(wrong.view, "side");
    assert.equal("dimensions" in wrong, false);
    const missing = estimateOrthographicEnvelope(20, DEMO_VIEWS, { front, side: { lengthMm: NaN, spanPx: 60 } });
    assert.deepEqual(missing, { kind: "check-input", view: "side" });
    const good = estimateOrthographicEnvelope(20, DEMO_VIEWS, { front, side: { lengthMm: 30, spanPx: 90 } });
    assert.equal(good.kind, "envelope");
    assert.deepEqual(good.checkedViews, ["front", "side"]);
    assert.deepEqual(good.mmPerPixel, { front: .5, side: 1/3, top: .25 });
    assert.deepEqual(good.dimensions, { width: 80, height: 50, depth: 30 });
    return { checkedViews: good.checkedViews, rejectedView: wrong.view, missingView: missing.view,
      rejectedDifferencePercent: Math.round(wrong.differencePercent * 100) / 100, dimensionsMm: good.dimensions };
  },
  "ES-042": () => {
    const queue = new Map(), frames = [];
    let now = 100, id = 0;
    const timeline = createLocalMotionTimeline({ now: () => now,
      request(callback) { queue.set(++id, callback); return id; },
      cancel(handle) { queue.delete(handle); },
    }, 1000, state => frames.push(state));
    const at = stamp => {
      now = stamp;
      const [handle, callback] = [...queue][0];
      queue.delete(handle); callback(stamp);
    };
    assert.deepEqual(timeline.snapshot(), { positionMs: 0, playing: false });
    assert.equal(queue.size, 0);
    timeline.play(); at(350);
    const late = [...queue.values()][0];
    timeline.pause(); late(900);
    assert.deepEqual(timeline.snapshot(), { positionMs: 250, playing: false });
    const pauseMs = timeline.snapshot().positionMs;
    const still = decorativeTurntableFrame(pauseMs);
    assert.equal(still.yawDegrees, 45);
    timeline.seek(500);
    const scrubMs = timeline.snapshot().positionMs;
    const middle = decorativeTurntableFrame(scrubMs);
    assert.equal(middle.yawDegrees, 90);
    assert.deepEqual(middle.parts.map(part => part.totalTriangles), [96, 6, 6]);
    assert.deepEqual(middle.parts[1].points.find(([, y]) => y === .48).map(c => Math.round(c * 100) / 100), [0, .48, -.55]);
    assert.notEqual(still.wireframes[1], middle.wireframes[1]);
    assert.deepEqual(middle.wireframes, decorativeTurntableFrame(500).wireframes);
    timeline.play(); at(850);
    assert.deepEqual(timeline.snapshot(), { positionMs: 1000, playing: false });
    assert.equal(queue.size, 0);
    assert.equal(frames.length, 6);
    return { pauseMs, scrubMs, anglesDeg: [still.yawDegrees, middle.yawDegrees],
      markerXyz: [0, .48, -.55], deterministicWireframe: true, endMs: timeline.snapshot().positionMs };
  },
  "ES-054": () => {
    const measured = estimateOrthographicEnvelope(DEMO_REFERENCE_MM, DEMO_VIEWS);
    assert.equal(measured.kind, "envelope");
    assert.deepEqual(measured.dimensions, { width: 80, height: 50, depth: 30 });
    const faces = projectEnvelope(measured.dimensions);
    assert.equal(faces.length, 3);
    const rejected = estimateOrthographicEnvelope(DEMO_REFERENCE_MM, {
      ...DEMO_VIEWS, top: { ...DEMO_VIEWS.top, horizontalPx: 360 },
    });
    assert.equal(rejected.kind, "disagreement");
    assert.equal(rejected.axis, "width");
    assert.equal("dimensions" in rejected, false);
    return { dimensionsMm: measured.dimensions, mmPerPixel: measured.mmPerPixel,
      faces: faces.length, rejectedAxis: rejected.axis, rejectedDifferenceMm: rejected.estimate.delta };
  },
  "ES-055": () => {
    const sourcePixels = { width: 200, height: 150 };
    const manual = { x: 4, y: 8, width: 160, height: 100, refX: 10, refY: 120, refWidth: 40 };
    const front = measureStillRegion(sourcePixels, manual);
    assert.deepEqual(front, DEMO_VIEWS.front);
    const measured = estimateOrthographicEnvelope(DEMO_REFERENCE_MM, { ...DEMO_VIEWS, front });
    assert.equal(measured.kind, "envelope");
    assert.deepEqual(measured.dimensions, { width: 80, height: 50, depth: 30 });
    const outside = measureStillRegion(sourcePixels, { ...manual, x: 50 });
    assert.equal(outside, null);
    return { sourcePixels, front, dimensionsMm: measured.dimensions, outsideRejected: true };
  },
  "ES-056": () => {
    const initial = changeToyRobot(null, parseToyRobotDesign("Bir oyuncak robot tasarla"));
    const question = inspectToyArmBrief("Kolu otuz derece kaldır");
    assert.equal(question.kind, "choose-arm");
    const pending = { question, revision: initial };
    assert.deepEqual(initial.current.arms, { "toy.arm.left": 0, "toy.arm.right": 0 });
    const target = parseToyArmChoice("Sağ kolu");
    const operation = resolveToyArmChoice(pending, initial, target);
    const changed = changeToyRobot(initial, operation);
    assert.deepEqual(changed.current.arms, { "toy.arm.left": 0, "toy.arm.right": 30 });
    assert.equal(resolveToyArmChoice(pending, changed, "toy.arm.left"), null);
    const model = robot(changed);
    try {
      const arm = model.getObjectByName("Sağ kol");
      assert.equal(arm.userData.partId, target);
      near(arm.rotation.z, Math.PI / 6);
      return { initial: initial.current.arms, after: changed.current.arms, selectedId: target, rejectedStale: true };
    } finally {
      model.traverse(object => {
        if (object.isMesh) { object.geometry.dispose(); object.material.dispose(); }
      });
    }
  },
  "ES-057": async () => {
    const measured = estimateOrthographicEnvelope(DEMO_REFERENCE_MM, DEMO_VIEWS);
    assert.equal(measured.kind, "envelope");
    const initial = createEnvelopeMockup(measured.dimensions);
    assert.deepEqual(initial.dimensionsMm, { width: 80, height: 50, depth: 30 });
    const revised = createEnvelopeMockup({ ...initial.dimensionsMm, width: 90 });
    assert.equal(measured.dimensions.width, 80);
    assert.equal(createEnvelopeMockup({ ...initial.dimensionsMm, width: 0 }), null);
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
      const bytes = await exportCreativeGlb(makeEnvelopeMockupMesh(revised));
      const { assembly } = readLocalGlbModel(bytes);
      assert.equal(assembly.totalTriangles, 12);
      const extentM = [0, 1, 2].map(axis => {
        const coords = assembly.points.map(point => point[axis]);
        return Math.max(...coords) - Math.min(...coords);
      });
      [0.09, 0.05, 0.03].forEach((value, axis) => near(extentM[axis], value));
      return { measuredMm: measured.dimensions, draftMm: revised.dimensionsMm, extentM, triangles: assembly.totalTriangles };
    } finally {
      if (previous === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previous;
    }
  },
  "ES-058": async () => {
    const measured = estimateOrthographicEnvelope(DEMO_REFERENCE_MM, DEMO_VIEWS);
    assert.equal(measured.kind, "envelope");
    const saved = saveEnvelopeMockupProject(createEnvelopeMockup({ ...measured.dimensions, width: 90.125 }));
    const reopened = await readEnvelopeMockupProject(new File([saved], "taslak.json"));
    assert.deepEqual(reopened.dimensionsMm, { width: 90.125, height: 50, depth: 30 });
    const applied = createEnvelopeMockup({ ...reopened.dimensionsMm, height: 55 });
    const mesh = makeEnvelopeMockupMesh(applied);
    try {
      mesh.geometry.computeBoundingBox();
      const bounds = mesh.geometry.boundingBox;
      const extentM = ["x","y","z"].map(axis => bounds.max[axis] - bounds.min[axis]);
      [0.090125, 0.055, 0.03].forEach((value, axis) => near(extentM[axis], value));
      const future = new File([(await saved.text()).replace('"version":1', '"version":2')], "gelecek.json");
      assert.equal(await readEnvelopeMockupProject(future), null);
      assert.deepEqual(measured.dimensions, { width: 80, height: 50, depth: 30 });
      return { bytes: saved.size, measuredMm: measured.dimensions, reopenedMm: reopened.dimensionsMm, extentM, rejectedVersion: true };
    } finally { mesh.geometry.dispose(); mesh.material.dispose(); }
  },
  "ES-059": () => {
    const draft = createEnvelopeMockup({ width: 80, height: 50, depth: 30 });
    const centered = { width: 100, depth: 50, x: 0, z: 0, lift: 0 };
    const contact = inspectEnvelopePedestal(draft, centered);
    const gap = inspectEnvelopePedestal(draft, { ...centered, x: 15, lift: 2 });
    const intersection = inspectEnvelopePedestal(draft, { ...centered, x: 15, lift: -2 });
    const outside = inspectEnvelopePedestal(draft, { ...centered, x: 95 });
    assert.equal(contact.contact, "level");
    assert.equal(gap.contact, "gap");
    assert.equal(gap.clearance, 2);
    assert.deepEqual(gap.overhang, { left: 0, right: 5, front: 0, back: 0 });
    assert.equal(intersection.contact, "intersection");
    assert.equal(intersection.clearance, -2);
    assert.equal(outside.contact, "outside");
    assert.deepEqual(draft.dimensionsMm, { width: 80, height: 50, depth: 30 });
    assert.equal(inspectEnvelopePedestal(draft, { ...centered, depth: 0 }), null);
    return { contact, gap, intersection, outside, draft: draft.dimensionsMm };
  },
  "ES-060": async () => {
    const draft = createEnvelopeMockup({ width: 80, height: 50, depth: 30 });
    const placement = { width: 100, depth: 50, x: 12, z: -8, lift: 3 };
    assert.equal(inspectEnvelopePedestal(draft, placement).clearance, 3);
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
      const bytes = await exportCreativeGlb(makePedestalAssembly(draft, placement).assembly);
      const { parts, assembly } = readLocalGlbModel(bytes);
      assert.equal(parts.length, 2);
      assert.deepEqual(parts.map(part => part.totalTriangles), [12, 12]);
      assert.equal(assembly.totalTriangles, 24);
      const jsonLength = new DataView(bytes).getUint32(12, true);
      const { nodes } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)));
      const group = nodes.find(node => node.name === "Temsili kutu ve kaide");
      const [base, box] = group.children.map(index => nodes[index]);
      assert.deepEqual([base.name, box.name], ["Temsili kaide", "Temsili çevre kutusu"]);
      const translation = node => node.translation ?? node.matrix?.slice(12, 15) ?? [0, 0, 0];
      translation(base).forEach((value, i) => near(value, [0, 0.0025, 0][i]));
      translation(box).forEach((value, i) => near(value, [0.012, 0.033, -0.008][i]));
      const heights = assembly.points.map(point => point[1]);
      const split = parts[0].points.length;
      const gapM = Math.min(...heights.slice(split)) - Math.max(...heights.slice(0, split));
      near(gapM, 0.003);
      assert.deepEqual(draft.dimensionsMm, { width: 80, height: 50, depth: 30 });
      return { names: [base.name, box.name], translationsM: [translation(base), translation(box)],
        gapMm: Math.round(gapM * 1_000_000) / 1000, triangles: assembly.totalTriangles, bytes: bytes.byteLength };
    } finally {
      if (previous === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previous;
    }
  },
  "ES-061": () => {
    const draft = createEnvelopeMockup({ width: 80, height: 50, depth: 30 });
    const first = { width: 100, depth: 50, x: 0, z: 0, lift: 0 };
    const a = reviewPedestalPlacement(draft, newPedestalHistory(), first);
    const b = reviewPedestalPlacement(draft, a, { ...first, lift: 3, x: 12 });
    const previous = stepPedestalHistory(b, "undo");
    const restored = stepPedestalHistory(previous, "redo");
    const measured = [previous, restored].map(item => {
      const { base, box } = makePedestalAssembly(draft, item.current.placement);
      try {
        const baseBounds = new Box3().setFromObject(base, true);
        const boxBounds = new Box3().setFromObject(box, true);
        return (boxBounds.min.y - baseBounds.max.y) * 1000;
      } finally { base.geometry.dispose(); base.material.dispose(); box.geometry.dispose(); box.material.dispose(); }
    });
    near(measured[0], 0);
    near(measured[1], 3);
    assert.equal(reviewPedestalPlacement(draft, previous, { ...first, width: 0 }), null);
    const branch = reviewPedestalPlacement(draft, previous, { ...first, lift: -2 });
    assert.equal(branch.current.report.clearance, -2);
    assert.equal(stepPedestalHistory(branch, "redo"), branch);
    assert.deepEqual(draft.dimensionsMm, { width: 80, height: 50, depth: 30 });
    return { undoGapMm: Math.round(measured[0]), redoGapMm: Math.round(measured[1]), newGapMm: branch.current.report.clearance };
  },
  "ES-062": async () => {
    const draft = createEnvelopeMockup({ width: 80, height: 50, depth: 30 });
    const first = reviewPedestalPlacement(draft, newPedestalHistory(), { width: 100, depth: 50, x: 0, z: 0, lift: 0 });
    const second = reviewPedestalPlacement(draft, first, { width: 100, depth: 50, x: 3.125, z: -6, lift: 2.25 });
    const blob = savePedestalRevision(draft, second);
    const file = new File([blob], "fixture.json");
    const loaded = await readPedestalRevision(file, draft);
    assert.equal(loaded.kind, "ready");
    assert.deepEqual(loaded.history.current.placement, second.current.placement);
    assert.equal(loaded.history.past.length, 0);
    const wrong = await readPedestalRevision(file, createEnvelopeMockup({ width: 81, height: 50, depth: 30 }));
    assert.equal(wrong.kind, "different-box");
    const { box, base } = makePedestalAssembly(draft, loaded.history.current.placement);
    try {
      const a = new Box3().setFromObject(base, true), b = new Box3().setFromObject(box, true);
      const gapMm = (b.min.y - a.max.y) * 1000;
      near(gapMm, 2.25);
      near(box.position.x, .003125);
      near(box.position.z, -.006);
      return { fileBytes: file.size, gapMm: Math.round(gapMm * 1000) / 1000,
        boxCenterMm: [box.position.x * 1000, box.position.z * 1000], rejectsMismatchedSource: true };
    } finally { base.geometry.dispose(); base.material.dispose(); box.geometry.dispose(); box.material.dispose(); }
  },
  "ES-063": async () => {
    const original = designDeskShelf(SAMPLE_SHELF);
    const edited = designDeskShelf({ ...SAMPLE_SHELF, inset: 35 });
    assert.equal(original.opening, 330);
    assert.equal(edited.opening, 300);
    assert.equal(designDeskShelf({ ...SAMPLE_SHELF, inset: 184 }), null);
    const prior = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const bytes = await exportCreativeGlb(makeDeskShelf(edited));
      const { parts, assembly } = readLocalGlbModel(bytes);
      assert.equal(parts.length, 3);
      assert.equal(assembly.totalTriangles, 36);
      const jsonLength = new DataView(bytes).getUint32(12, true);
      const { nodes } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)));
      const names = nodes.find(node => node.name === "Temsili masa rafı").children.map(index => nodes[index].name);
      assert.deepEqual(names, ["Tabla", "Sol destek", "Sağ destek"]);
      let start = 0;
      const [top, left, right] = parts.map(part => {
        const points = assembly.points.slice(start, start + part.points.length);
        start += part.points.length;
        return { points };
      });
      const min = (part, axis) => Math.min(...part.points.map(point => point[axis]));
      const max = (part, axis) => Math.max(...part.points.map(point => point[axis]));
      const gap = min(right, 0) - max(left, 0);
      near(gap, .3);
      near(max(top, 0) - min(top, 0), .4);
      near(min(top, 1), .105);
      near(max(left, 1), min(top, 1));
      near(max(right, 1), min(top, 1));
      return { names, gapMm: Math.round(gap * 1000), originalGapMm: original.opening,
        triangles: assembly.totalTriangles, invalidInsetRejected: true };
    } finally {
      if (prior === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = prior;
    }
  },
  "ES-064": () => {
    const shelf = makeDeskShelf(designDeskShelf(SAMPLE_SHELF));
    const box = createEnvelopeMockup({ width: 80, height: 50, depth: 30 });
    const pedestal = makePedestalAssembly(box, { width: 90, depth: 40, x: 15, z: 0, lift: 3 }).assembly;
    try {
      const storage = inspectAssemblyEnvelope(shelf, { width: 400, height: 125, depth: 205 });
      const stand = inspectAssemblyEnvelope(pedestal, { width: 100, height: 58, depth: 40 });
      assert.equal(storage.fits, false);
      assert.equal(stand.fits, true);
      assert.deepEqual(storage.axes.map(a => Math.round(a.difference) || 0), [0, 5, -5]);
      assert.deepEqual(stand.axes.map(a => Math.round(a.required)), [100, 58, 40]);
      assert.equal(inspectAssemblyEnvelope(pedestal, { width: 100, height: 0, depth: 40 }), null);
      return { shelfMarginsMm: storage.axes.map(a => Math.round(a.difference) || 0),
        pedestalBoundsMm: stand.axes.map(a => Math.round(a.required)), invalidRejected: true };
    } finally {
      for (const assembly of [shelf, pedestal]) assembly.traverse(node => {
        if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); }
      });
    }
  },
  "ES-065": async () => {
    const original = reviewDeskShelfDimensions(startGeometryHistory(), SAMPLE_SHELF);
    const edited = reviewDeskShelfDimensions(original, { ...SAMPLE_SHELF, depth: 250, inset: 35 });
    assert.equal(reviewDeskShelfDimensions(edited, { ...SAMPLE_SHELF, inset: 180 }), null);
    const undone = stepGeometryRevision(edited, "undo");
    const redone = stepGeometryRevision(undone, "redo");
    const previousReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    const measure = async (revision) => {
      const { parts, assembly } = readLocalGlbModel(await exportCreativeGlb(makeDeskShelf(revision)));
      assert.equal(parts.length, 3);
      assert.equal(assembly.totalTriangles, 36);
      let offset = 0;
      const [top, left, right] = parts.map(part => {
        const points = assembly.points.slice(offset, offset + part.points.length);
        offset += part.points.length;
        return points;
      });
      const extent = (points, axis, select) => select(...points.map(point => point[axis]));
      return {
        depthMm: Math.round(1000 * (extent(top, 2, Math.max) - extent(top, 2, Math.min))),
        gapMm: Math.round(1000 * (extent(right, 0, Math.min) - extent(left, 0, Math.max))),
      };
    };
    try {
      const restored = await measure(undone.current);
      const reapplied = await measure(redone.current);
      assert.deepEqual(restored, { depthMm: 210, gapMm: 330 });
      assert.deepEqual(reapplied, { depthMm: 250, gapMm: 300 });
      return { restored, reapplied, invalidRejected: true };
    } finally {
      if (previousReader === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previousReader;
    }
  },
  "ES-066": async () => {
    const history = startGeometryHistory();
    const captured = stageVoiceReview(null, "Rafın derinliğini iki yüz el milimetre yap", "microphone");
    assert.equal(parseShelfDimensionCommand(captured.text), null);
    const reviewed = captured.text.replace("yüz el ", "yüz elli ");
    const voice = previewShelfDimensionCommand(history, parseShelfDimensionCommand(reviewed));
    const typed = previewShelfDimensionCommand(history, parseShelfDimensionCommand("Rafın derinliğini 250 mm yap"));
    assert.deepEqual(voice.geometry, typed.geometry);
    assert.equal(history.current, null);
    const applied = confirmShelfDimensionCommand(history, voice);
    assert.equal(confirmShelfDimensionCommand(applied, typed), null);
    assert.equal(stepGeometryRevision(applied, "undo").current.dimensions.depth, 210);
    const previousReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const { parts, assembly } = readLocalGlbModel(await exportCreativeGlb(makeDeskShelf(applied.current)));
      assert.equal(parts.length, 3);
      assert.equal(assembly.totalTriangles, 36);
      const positions = assembly.points.map(point => point[2]);
      const depthMm = Math.round(1000 * (Math.max(...positions) - Math.min(...positions)));
      assert.equal(depthMm, 250);
      return { depthMm, staleRejected: true, equivalent: true, untouchedUntilConfirmation: true };
    } finally {
      if (previousReader === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previousReader;
    }
  },
  "ES-067": async () => {
    const fresh = startGeometryHistory();
    const base = reviewDeskShelfDimensions(fresh, SAMPLE_SHELF);
    const other = { width: 440, clearHeight: 103, depth: 253, thickness: 17, inset: 39 };
    const blob = saveDeskShelfProject(reviewDeskShelfDimensions(base, other));
    assert.deepEqual(Object.keys(JSON.parse(await blob.text())), ["format", "version", "unit", "dimensions"]);
    const preview = await previewDeskShelfProject(new File([blob], "raftaki-olculer.json"), base);
    assert.deepEqual(base.current.dimensions, SAMPLE_SHELF);
    assert.deepEqual(preview.geometry.dimensions, other);
    const applied = applyDeskShelfProject(base, preview);
    assert.equal(applyDeskShelfProject(applied, preview), null);
    assert.equal(stepGeometryRevision(applied, "undo").current, base.current);
    const previousReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const loaded = readLocalGlbModel(await exportCreativeGlb(makeDeskShelf(applied.current)));
      assert.equal(loaded.assembly.totalTriangles, 36);
      const dimensionsMm = [0, 1, 2].map(axis => {
        const points = loaded.assembly.points.map(point => point[axis]);
        return Math.round((Math.max(...points) - Math.min(...points)) * 1000);
      });
      assert.deepEqual(dimensionsMm, [440, 120, 253]);
      return { bytes: blob.size, dimensionsMm, undoDepthMm: 210, staleRejected: true };
    } finally {
      if (previousReader === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previousReader;
    }
  },
  "ES-068": async () => {
    let history = changeToyRobot(null, parseToyRobotDesign("Bir mavi oyuncak robot tasarla"));
    history = changeToyRobot(history, parseToyRobotDesign("Robotu yüzde 20 büyüt"));
    history = changeToyRobot(history, parseToyArmOperation("Sağ kolu 30 derece kaldır"));
    const target = toyRobotTitle(history.current);
    const state = { modelId: "toy-robot-v1", design: history.current };
    const full = robot(history);
    full.updateMatrixWorld(true);
    const expected = new Box3().setFromObject(full.getObjectByName("Sağ kol"), true);
    const previousReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); });
      }
    };
    try {
      const bytes = await exportToyArmGlb(target, state, "toy.arm.right");
      const loaded = readLocalGlbModel(bytes);
      const jsonLength = new DataView(bytes).getUint32(12, true);
      const json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)));
      const armIds = json.nodes.flatMap(node => node.extras?.partId ? [node.extras.partId] : []);
      assert.deepEqual(armIds, ["toy.arm.right"]);
      assert.ok(!json.nodes.some(node => ["Sol kol", "Baş", "Gövde"].includes(node.name)));
      assert.equal(loaded.parts.length, 2);
      const actual = new Box3().setFromPoints(loaded.assembly.points.map(point => new Vector3(...point)));
      actual.min.toArray().forEach((value, i) => near(value, expected.min.getComponent(i)));
      actual.max.toArray().forEach((value, i) => near(value, expected.max.getComponent(i)));
      return { armIds, meshes: loaded.parts.length, triangles: loaded.assembly.totalTriangles,
        poseAndScalePreserved: true };
    } finally {
      if (previousReader === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previousReader;
    }
  },
  "ES-069": () => {
    const shelf = makeDeskShelf(designDeskShelf(SAMPLE_SHELF));
    const box = createEnvelopeMockup({ width: 80, height: 50, depth: 30 });
    const pedestal = makePedestalAssembly(box, { width: 90, depth: 40, x: 15, z: 0, lift: 3 }).assembly;
    try {
      const exercise = (assembly, area) => {
        const before = new Box3().setFromObject(assembly, true);
        const rows = inspectAssemblyOrientations(assembly, area, true);
        assert.equal(rows.length, 6);
        assert.equal(new Set(rows.map(row => row.order.join("-"))).size, 6);
        assert.equal(rows[0].fits, false);
        assert.equal(inspectAssemblyOrientations(assembly, area, false).length, 1);
        assert.equal(inspectAssemblyOrientations(assembly, { ...area, depth: NaN }, true), null);
        const fitting = rows.filter(row => row.fits);
        assert.deepEqual(fitting.map(row => row.order), [["depth", "height", "width"]]);
        // Independently rotate a separate copy by 90° about Y and measure real vertices.
        const actualTurn = new Group();
        actualTurn.rotation.y = Math.PI / 2;
        actualTurn.add(assembly.clone(true));
        const physicallyRotatedCopy = new Box3().setFromObject(actualTurn, true).getSize(new Vector3()).toArray();
        fitting[0].axes.forEach((axis, i) => near(axis.required, physicallyRotatedCopy[i] * 1000));
        assert.ok(new Box3().setFromObject(assembly, true).equals(before));
        assert.deepEqual(assembly.rotation.toArray().slice(0, 3), [0, 0, 0]);
        return { order: fitting[0].order, marginsMm: fitting[0].axes.map(axis => Math.round(axis.difference)) };
      };
      return { shelf: exercise(shelf, { width: 215, height: 125, depth: 410 }),
        pedestal: exercise(pedestal, { width: 41, height: 59, depth: 101 }),
        checkedOrientations: 6, modelUnchanged: true };
    } finally {
      for (const assembly of [shelf, pedestal]) assembly.traverse(node => {
        if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); }
      });
    }
  },
  "ES-070": async () => {
    const source = createEnvelopeMockup({ width: 94.125, height: 57, depth: 32 });
    const first = reviewPedestalPlacement(source, newPedestalHistory(), { width: 110, depth: 66.5, x: -5.25, z: 8, lift: 2.5 });
    const file = new File([savePedestalRevision(source, first)], "montaj.json");
    const opened = await readPedestalProject(file);
    assert.deepEqual(opened.draft.dimensionsMm, source.dimensionsMm);
    assert.equal(opened.history.past.length, 0);
    const edited = reviewPedestalPlacement(opened.draft, opened.history, {
      ...opened.history.current.placement, lift: parsePedestalNumber("4,75"),
    });
    const old = stepPedestalHistory(edited, "undo");
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const measured = [];
      for (const rev of [edited, old]) {
        const { assembly: mesh } = makePedestalAssembly(opened.draft, rev.current.placement);
        try {
          const { parts, assembly } = readLocalGlbModel(await exportCreativeGlb(mesh));
          assert.deepEqual(parts.map(part => part.totalTriangles), [12, 12]);
          assert.equal(assembly.totalTriangles, 24);
          const split = parts[0].points.length;
          const baseTop = Math.max(...assembly.points.slice(0, split).map(point => point[1]));
          const boxBottom = Math.min(...assembly.points.slice(split).map(point => point[1]));
          measured.push(Math.round((boxBottom - baseTop) * 1_000_000) / 1000);
        } finally { mesh.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
      }
      assert.deepEqual(measured, [4.75, 2.5]);
      assert.equal(first.current.placement.lift, 2.5);
      assert.equal(await readPedestalProject(new File([new Uint8Array(1025)], "fazla.json")), null);
      return { fileBytes: file.size, draftMm: opened.draft.dimensionsMm, gapsMm: measured };
    } finally {
      if (previous === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previous;
    }
  },

  "ES-071": async () => {
    const draft = createEnvelopeMockup({ width: 90, height: 57, depth: 32 });
    const base = reviewPedestalPlacement(draft, newPedestalHistory(), { width: 110, depth: 66, x: -5.25, z: 8, lift: 2.5 });
    const command = parsePedestalMarginCommand("Kaidenin her kenarında 5,25 mm pay bırak.");
    assert.ok(command);
    assert.equal(parsePedestalMarginCommand("Kenar payı 5 mm ve yüksekliği 7 mm yap"), null);
    const proposed = previewPedestalMargin(draft, base, command);
    assert.ok(proposed);
    assert.equal(base.current.placement.x, -5.25);
    assert.equal(confirmPedestalMargin(draft, { ...base }, proposed), null);
    const applied = confirmPedestalMargin(draft, base, proposed);
    const reverted = stepPedestalHistory(applied, "undo");
    assert.deepEqual(reverted.current.placement, base.current.placement);
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const measured = [];
      for (const rev of [applied, reverted]) {
        const { assembly: mesh } = makePedestalAssembly(draft, rev.current.placement);
        try {
          const { parts, assembly } = readLocalGlbModel(await exportCreativeGlb(mesh));
          assert.deepEqual(parts.map(part => part.totalTriangles), [12, 12]);
          const split = parts[0].points.length;
          const basePoints = assembly.points.slice(0, split);
          const boxPoints = assembly.points.slice(split);
          const extremes = (points, axis) => [Math.min(...points.map(point => point[axis])), Math.max(...points.map(point => point[axis]))];
          const mm = n => Math.round(n * 1_000_000) / 1000;
          measured.push([0,2].flatMap(axis => {
            const [a,b] = extremes(basePoints, axis);
            const [c,d] = extremes(boxPoints, axis);
            return [mm(c-a), mm(b-d)];
          }));
          assert.equal(mm(extremes(boxPoints, 1)[0] - extremes(basePoints, 1)[1]), 2.5);
        } finally { mesh.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
      }
      assert.deepEqual(measured, [[5.25, 5.25, 5.25, 5.25], [4.75, 15.25, 25, 9]]);
      return { appliedAndUndoneMarginsMm: measured, unchangedVerticalGapMm: 2.5 };
    } finally {
      if (previous === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previous;
    }
  },

  "ES-072": async () => {
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const profile = parseDecorativeReliefBrief("mavi yapraktan dekoratif rozet tasarla");
      const baseline = startReliefWidth(naturalReliefWidth(profile));
      const planned = previewReliefWidth(baseline, "Rölyefin genişliğini 2,5 model birimi yap.");
      assert.equal(planned.width, 2.5);
      assert.notEqual(baseline.current, planned.width);
      const applied = confirmReliefWidth(baseline, planned);
      assert.equal(confirmReliefWidth(applied, planned), applied);
      const result = [];
      for (const [index, edit] of [applied, undoReliefWidth(applied)].entries()) {
        const model = makeCreativeScene("relief-v1", reliefTitle(profile), undefined, edit.current);
        const { parts } = readLocalGlbModel(await exportCreativeGlb(model));
        assert.equal(parts.length, 3);
        const extent = (pts, axis) => Math.max(...pts.map(p => p[axis])) - Math.min(...pts.map(p => p[axis]));
        const width = extent(parts.flatMap(p => p.points), 0);
        const depths = parts.map(p => extent(p.points, 2));
        near(width, index === 0 ? 2.5 : baseline.current);
        depths.forEach((value, i) => near(value, [.14, .085, .12][i]));
        result.push({ widthModelUnits: Number(width.toFixed(5)), layerDepthsModelUnits: depths.map(v => Number(v.toFixed(5))) });
      }
      return { appliedAndUndone: result };
    } finally {
      if (previous === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previous;
    }
  },

  "ES-073": async () => {
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const wrong = "Parça planı: Mavi kutu kırk çarpı yirmi çarpı otuz santimetre, merkez sıfır çarpı on çarpı sıfır milimetre. Sonraki parça: sarı silindir yirmi çarpı yirmi beş milimetre, merkez eksi beş çarpı otuz iki virgül beş çarpı sıfır milimetre.";
      assert.equal(canonicalReviewedPrimitivePlan(wrong), null);
      const corrected = canonicalReviewedPrimitivePlan(wrong.replace("santimetre", "milimetre"));
      assert.ok(corrected);
      const base = emptyPlanHistory();
      const prior = applyPrimitivePlan(base, reviewPrimitivePlan(base, corrected.replace("40 ×", "50 ×")));
      const preview = reviewPrimitivePlan(prior, corrected);
      assert.equal(prior.current[0].dimensions[0], 50);
      const applied = applyPrimitivePlan(prior, preview);
      const undone = undoPrimitivePlan(applied);
      assert.equal(applyPrimitivePlan(undone, preview), undone);
      const measuredWidthsMm = [];
      for (const [history, width] of [[applied, 40], [undone, 50]]) {
        const mesh = makePrimitivePlan(history.current);
        try {
          const { parts, assembly } = readLocalGlbModel(await exportCreativeGlb(mesh));
          assert.equal(parts.length, 2);
          const xs = assembly.points.map(point => point[0]);
          const roundMm = value => Math.round(value * 1_000_000) / 1000;
          const measured = roundMm(Math.max(...xs) - Math.min(...xs));
          assert.equal(measured, width);
          const centerXs = assembly.points.slice(parts[0].points.length).map(point => point[0]);
          assert.equal(roundMm((Math.max(...centerXs) + Math.min(...centerXs)) / 2), -5);
          measuredWidthsMm.push(measured);
        } finally { mesh.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
      }
      return { appliedAndUndoneWidthsMm: measuredWidthsMm, cylinderCenterXmm: -5, correctedSyntheticTranscript: true };
    } finally {
      if (previous === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previous;
    }
  },

  "ES-074": async () => {
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const blank = emptyPlanHistory();
      const plan = "mavi kutu 48 × 20 × 30 mm; merkez 0 × 10 × 0 mm\n"
        + "sarı silindir 20 × 25 mm; merkez -5 × 32,5 × 0 mm\n"
        + "yeşil kutu 12 × 10 × 10 mm; merkez 0 × 5 × 25 mm";
      const file = new File([encodePrimitivePlanProject(reviewPrimitivePlan(blank, plan).next)], "kompozisyon.json");
      assert.ok(file.size <= 1024);
      const firstSession = applyPrimitivePlan(blank, reviewPrimitivePlan(blank, plan.replace("48 ×", "60 ×")));
      const preview = await readPrimitivePlanProject(file, firstSession);
      assert.equal(firstSession.current[0].dimensions[0], 60);
      assert.equal(preview.text, plan);
      const edit = reviewPrimitivePlan(firstSession, preview.text.replace("-5 ×", "-7,25 ×"));
      const updated = applyPrimitivePlan(firstSession, edit);
      assert.equal(applyPrimitivePlan(updated, preview.review), updated);
      const measurements = [];
      for (const [history, width, x] of [[updated, 48, -7.25], [undoPrimitivePlan(updated), 60, -5]]) {
        const mesh = makePrimitivePlan(history.current);
        try {
          const { parts, assembly } = readLocalGlbModel(await exportCreativeGlb(mesh));
          assert.equal(parts.length, 3);
          const xs = assembly.points.map(point => point[0]);
          const cylinderXs = assembly.points.slice(parts[0].points.length,
            parts[0].points.length + parts[1].points.length).map(point => point[0]);
          const roundMm = value => Math.round(value * 1e6) / 1e3;
          const measuredWidth = roundMm(Math.max(...xs) - Math.min(...xs));
          const measuredX = roundMm((Math.max(...cylinderXs) + Math.min(...cylinderXs)) / 2);
          assert.equal(measuredWidth, width);
          assert.equal(measuredX, x);
          measurements.push({ widthMm: measuredWidth, cylinderXMm: measuredX });
        } finally { mesh.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
      }
      return { fileBytes: file.size, parts: 3, editedAndUndone: measurements };
    } finally { if (previous === undefined) delete globalThis.FileReader; else globalThis.FileReader = previous; }
  },

  "ES-075": async () => {
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const blank = emptyPlanHistory();
      const plan = "mavi kutu 40 × 20 × 30 mm; merkez 0 × 10 × 0 mm\n"
        + "mavi kutu 30 × 20 × 30 mm; merkez 65 × 10 × 0 mm\n"
        + "sarı silindir 20 × 25 mm; merkez -5 × 32,5 × 0 mm";
      const before = applyPrimitivePlan(blank, reviewPrimitivePlan(blank, plan));
      const review = reviewPrimitivePart(before, "parca-2", "genişlik 38,5 mm");
      assert.ok(review);
      assert.equal(before.current[1].dimensions[0], 30);
      const after = applyPrimitivePlan(before, review);
      assert.equal(after.current[0], before.current[0]);
      assert.equal(after.current[2], before.current[2]);
      assert.equal(reviewPrimitivePart(after, "parca-2", "x merkezi 20 mm"), null);
      const imported = applyPrimitivePlan(blank,
        (await readPrimitivePlanProject(new File([encodePrimitivePlanProject(after.current)], "kompozisyon.json"), blank)).review);
      assert.equal(reviewPrimitivePart(imported, "parca-2", "derinlik 25 mm").next[1].dimensions[0], 38.5);
      const widths = [];
      for (const [history, target] of [[imported, 38.5], [undoPrimitivePlan(after), 30]]) {
        const mesh = makePrimitivePlan(history.current);
        try {
          const { parts } = readLocalGlbModel(await exportCreativeGlb(mesh));
          assert.equal(parts.length, 3);
          const measured = parts.map(part => {
            const xs = part.points.map(point => point[0]);
            return Math.round((Math.max(...xs) - Math.min(...xs)) * 1e6) / 1e3;
          });
          assert.deepEqual(measured, [40, target, 20]);
          widths.push(measured);
        } finally { mesh.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
      }
      return { changedPart: "parca-2", reopenedWidthsMm: widths };
    } finally { if (previous === undefined) delete globalThis.FileReader; else globalThis.FileReader = previous; }
  },

  "ES-076": async () => {
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const blank = emptyPlanHistory();
      const plan = "mavi kutu 40 × 20 × 30 mm; merkez 0 × 10 × 0 mm\n"
        + "mavi kutu 30 × 20 × 30 mm; merkez 65 × 10 × 0 mm\n"
        + "sarı silindir 20 × 25 mm; merkez -5 × 32,5 × 0 mm";
      const before = applyPrimitivePlan(blank, reviewPrimitivePlan(blank, plan));
      assert.equal(scopeReviewedPrimitiveVoicePart(before, "İkinci parçanın genişliğini otuz dört virgül beş santimetre yap."), null);
      const draft = scopeReviewedPrimitiveVoicePart(before, "İkinci parçanın genişliğini otuz dört virgül beş milimetre yap.");
      assert.equal(draft.partId, "parca-2");
      assert.equal(previewScopedPrimitiveVoicePart({ ...before }, draft), null);
      const review = previewScopedPrimitiveVoicePart(before, draft);
      assert.ok(review);
      assert.equal(before.current[1].dimensions[0], 30);
      const after = applyPrimitivePlan(before, review);
      assert.equal(after.current[0], before.current[0]);
      assert.equal(after.current[2], before.current[2]);
      assert.equal(reviewPrimitivePart(after, "parca-2", "x merkezi 20 mm"), null);
      const imported = applyPrimitivePlan(blank,
        (await readPrimitivePlanProject(new File([encodePrimitivePlanProject(after.current)], "kompozisyon.json"), blank)).review);
      assert.equal(reviewPrimitivePart(imported, "parca-2", "derinlik 25 mm").next[1].dimensions[0], 34.5);
      const widths = [];
      for (const [history, target] of [[imported, 34.5], [undoPrimitivePlan(after), 30]]) {
        const mesh = makePrimitivePlan(history.current);
        try {
          const { parts } = readLocalGlbModel(await exportCreativeGlb(mesh));
          assert.equal(parts.length, 3);
          const measured = parts.map(part => {
            const xs = part.points.map(point => point[0]);
            return Math.round((Math.max(...xs) - Math.min(...xs)) * 1e6) / 1e3;
          });
          assert.deepEqual(measured, [40, target, 20]);
          widths.push(measured);
        } finally { mesh.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
      }
      return { changedPart: "parca-2", reopenedWidthsMm: widths };
    } finally { if (previous === undefined) delete globalThis.FileReader; else globalThis.FileReader = previous; }
  },

  "ES-077": async () => {
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    const plan = reviewPrimitivePlan(emptyPlanHistory(), [
      "mavi kutu 20 × 12 × 10 mm; merkez 0 × 0 × 0 mm",
      "sarı silindir 10 × 12 mm; merkez 22 × 12 × 0 mm",
      "mavi kutu 10 × 8 × 10 mm; merkez 22 × 22 × 18 mm",
    ].join("\n")).next;
    const mesh = makePrimitivePlan(plan);
    try {
      const report = inspectPrimitivePair(plan, "parca-1", "parca-2");
      assert.deepEqual(report.axes.map(({ kind }) => kind), ["gap", "near", "overlap"]);
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(mesh), "");
      const parts = scene.children[0].children;
      assert.deepEqual(parts.map(item => item.userData.primitivePartId), ["parca-1", "parca-2", "parca-3"]);
      // Reconstruct independent signed overlap from exported world vertices.
      scene.updateMatrixWorld(true);
      const limits = parts.slice(0, 2).map(part => {
        const geometry = part.geometry.getAttribute("position");
        const points = Array.from({ length: geometry.count }, (_, i) =>
          new Vector3().fromBufferAttribute(geometry, i).applyMatrix4(part.matrixWorld).multiplyScalar(1000).toArray());
        return [0, 1, 2].map(axis => {
          const values = points.map(point => point[axis]);
          return [Math.min(...values), Math.max(...values)];
        });
      });
      const projection = limits[0].map(([min, max], axis) => {
        const [otherMin, otherMax] = limits[1][axis];
        return Math.round((Math.min(max, otherMax) - Math.max(min, otherMin)) * 1e3) / 1e3 || 0;
      });
      assert.deepEqual(projection, [-7, 0, 10]);
      assert.equal(Math.round(report.relation.boxDistance * 1e3) / 1e3, 7);
      return { signedProjectionMm: projection, boxDistanceMm: 7, reopenedParts: parts.length };
    } finally {
      mesh.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } });
      if (previous === undefined) delete globalThis.FileReader; else globalThis.FileReader = previous;
    }
  },

  async "ES-016"() {
    const initial = emptyPlanHistory();
    const text = ["Sarı kutu 18 × 20 × 16 mm; merkez -35 × 25 × 10 mm", "Mavi kutu 80 × 6 × 36 mm; merkez 4 × 3 × -6 mm",
      "Yeşil silindir 16 × 18 mm; merkez 0 × 42 × 0 mm", "Kırmızı kutu 12 × 14 × 14 mm; merkez 35 × 22 × -10 mm"].join("\n");
    const source = reviewPrimitivePlan(initial, text);
    assert.ok(source);
    const authored = applyPrimitivePlan(initial, source);
    assert.equal(reviewPrimitiveBaseRow(authored, "parca-2", "50").kind, "fit");
    const aligned = reviewPrimitiveBaseRow(authored, "parca-2", "3");
    assert.equal(aligned.kind, "ready");
    assert.deepEqual(aligned.alignedIds, ["parca-1", "parca-3", "parca-4"]);
    assert.deepEqual(authored.current[0].center, [-35, 25, 10]);
    const placed = applyPrimitivePlan(authored, aligned.plan);
    const prior = undoPrimitivePlan(placed);
    assert.deepEqual(prior.current, authored.current);
    assert.equal(applyPrimitivePlan(prior, aligned.plan), prior);
    assert.equal(placed.current[1], authored.current[1]);
    const previousReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    const mesh = makePrimitivePlan(placed.current);
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(mesh), "");
      scene.updateMatrixWorld(true);
      const nodes = scene.children[0].children;
      const ids = nodes.map(node => node.userData.primitivePartId);
      assert.deepEqual(ids, ["parca-1", "parca-2", "parca-3", "parca-4"]);
      const [a, base, b, c] = nodes.map(node => new Box3().setFromObject(node));
      const mm = n => (Math.round(n * 1e6) / 1000) || 0;
      const measuredGaps = [mm(b.min.x - a.max.x), mm(c.min.x - b.max.x)];
      const padMargins = [mm(a.min.x - base.min.x), mm(base.max.x - c.max.x)];
      const touching = [a,b,c].map(part => [mm(part.min.y - base.max.y), mm(part.getCenter(new Vector3()).z - base.getCenter(new Vector3()).z)]);
      assert.deepEqual(touching, [[0,0],[0,0],[0,0]]);
      assert.deepEqual(measuredGaps, [3,3]);
      assert.deepEqual(padMargins, [14,14]);
      return { ids, children: aligned.alignedIds, measuredGaps, padMargins, touching, staleRejected: true };
    } finally {
      mesh.traverse(node => { node.geometry?.dispose(); node.material?.dispose(); });
      if (previousReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = previousReader;
    }
  },
  async "ES-020"() {
    const original = startBoxedBookshelf();
    const preview = previewShelfRemoval(original, "orta-raf");
    assert.equal(preview.removed.label, "Orta raf");
    const reduced = applyShelfRemoval(original, preview);
    const restored = stepGeometryRevision(reduced, "undo");
    assert.strictEqual(restored.current, original.current);
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) {
        blob.arrayBuffer().then(value => { this.result = value; this.onloadend(); });
      }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const snapshots = await Promise.all([original, reduced, restored].map(async state => {
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(makeBoxedBookshelf(state.current)), "");
        const parts = [];
        scene.traverse(node => {
          if (!node.isMesh) return;
          const bounds = new Box3().setFromObject(node, true);
          const mm = value => value.toArray().map(n => Math.round(n * 1000));
          parts.push({ id: node.userData.bookshelfPartId, at: mm(node.position), size: mm(bounds.getSize(new Vector3())) });
        });
        return parts;
      }));
      assert.deepEqual(snapshots[0].map(item => item.id), ["sol-yan", "sag-yan", "ust-tabla", "alt-raf", "orta-raf", "ust-raf"]);
      assert.deepEqual(snapshots[0][4], { id: "orta-raf", at: [0, 90, 0], size: [164, 8, 90] });
      assert.deepEqual(snapshots[1], snapshots[0].filter(item => item.id !== "orta-raf"));
      assert.deepEqual(snapshots[2], snapshots[0]);
      return { partCounts: snapshots.map(items => items.length), restoredId: "orta-raf", otherPartsUnchanged: true };
    } finally { globalThis.FileReader = previous; }
  },
  async "ES-021"() {
    const profile = parseDecorativeReliefBrief("Sarı altıgenden dekoratif rozet oluştur");
    assert.equal(profile?.outline, "altıgen");
    assert.equal(reliefOutline(profile).length, 6);
    const model = makeCreativeScene("relief-v1", reliefTitle(profile), undefined, 2.4);
    function closed(part) {
      const expected = { status: "measured", meshes: 1, triangles: 20,
        invalid: 0, collapsed: 0, open: 0, overShared: 0, sameWinding: 0 };
      assert.deepEqual(reviewCreativePartMesh(part.parent, part.name), expected);
      const positions = part.children[0].geometry.getAttribute("position");
      const rounded = value => Math.round(value * 1e6);
      const points = Array.from({ length: positions.count }, (_, i) =>
        [positions.getX(i), positions.getY(i), positions.getZ(i)].map(rounded));
      const cap = Math.max(...points.map(([,, z]) => z));
      assert.equal(new Set(points.filter(([,, z]) => z === cap).map(([x, y]) => `${x},${y}`)).size, 6);
      const size = new Box3().setFromObject(part).getSize(new Vector3());
      near(size.x, 2.4); near(size.y, 1.2 * Math.sqrt(3)); near(size.z, .14);
      return size.toArray().map(value => Math.round(value * 1e6) / 1e6);
    }
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const nativeBounds = closed(model.children[0]);
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(model), "");
      const reopened = scene.children[0].children[0];
      assert.deepEqual(closed(reopened), nativeBounds);
      return { outlineVertices: 6, triangles: 20, boundsModelUnits: nativeBounds, openEdges: 0, overSharedEdges: 0 };
    } finally {
      if (previous === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previous;
      model.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } });
    }
  },

  "ES-022": async () => {
    const boundary = "0;0\n80;0\n80;50\n0;50";
    const first = "10;10\n25;10\n25;20\n10;20";
    const second = "45;20\n65;20\n65;30\n45;30";
    const checked = reviewPerforatedContourPlate(boundary, first, second, "4");
    assert.equal(checked.kind, "ready");
    const plate = makePerforatedContourPlate(checked.plate);
    const invalid = new BufferGeometry();
    invalid.setAttribute("position", new Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0, 0,0,0, 1,0,0, 2,0,0], 3));
    invalid.setAttribute("normal", new Float32BufferAttribute([0,0,-1, 0,0,-1, 0,0,-1, 0,0,-1, 0,0,-1, 0,0,-1], 3));
    const prior = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      assert.deepEqual(inspectPlateSurface(invalid), { triangles: 2, zeroArea: 1, incorrectNormals: 1 });
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(plate), "");
      scene.updateMatrixWorld(true);
      assert.equal(scene.children.length, 1);
      const mesh = scene.children[0];
      assert.deepEqual(inspectPlateSurface(mesh.geometry), { triangles: 60, zeroArea: 0, incorrectNormals: 0 });
      const topology = reviewCreativePartMesh(scene, mesh.name);
      assert.deepEqual(topology, { status: "measured", meshes: 1, triangles: 60, invalid: 0, collapsed: 0,
        open: 0, overShared: 0, sameWinding: 0 });
      const surface = mesh.geometry;
      const pos = surface.getAttribute("position"), normals = surface.getAttribute("normal"), index = surface.getIndex();
      let topMm2 = 0, bottomMm2 = 0;
      for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
        const ids = [0, 1, 2].map(n => index ? index.getX(i + n) : i + n);
        const [a, b, c] = ids.map(id => new Vector3().fromBufferAttribute(pos, id).applyMatrix4(mesh.matrixWorld));
        const top = [a, b, c].every(v => Math.abs(v.z - .004) < 1e-8);
        const bottom = [a, b, c].every(v => Math.abs(v.z) < 1e-8);
        if (!top && !bottom) continue;
        const nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        assert.ok(top ? nz > 0 : nz < 0);
        assert.ok(ids.every(id => top ? normals.getZ(id) > .999 : normals.getZ(id) < -.999));
        if (top) topMm2 += nz * .5 * 1e6;
        else bottomMm2 -= nz * .5 * 1e6;
      }
      const capAreasMm2 = [topMm2, bottomMm2].map(value => Math.round(value * 100) / 100);
      assert.deepEqual(capAreasMm2, [3650, 3650]);
      const intersects = (x, y) => new Raycaster(new Vector3(x / 1000, y / 1000, .1),
        new Vector3(0, 0, -1)).intersectObject(mesh).length !== 0;
      assert.deepEqual([intersects(5, 5), intersects(18, 14), intersects(54, 25)], [true, false, false]);
      return { capAreasMm2, triangles: 60, openEdges: 0, openHoles: 2, faultyFixture: { normals: 1, zeroArea: 1 } };
    } finally {
      if (prior === undefined) delete globalThis.FileReader; else globalThis.FileReader = prior;
      plate.geometry.dispose(); plate.material.dispose(); invalid.dispose();
    }
  },
  "ES-024": async () => {
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const results = [];
      for (const [command, concave] of [["mavi daireden dekoratif rozet tasarla", false],
        ["mavi yapraktan dekoratif rozet tasarla", true]]) {
        const profile = parseDecorativeReliefBrief(command);
        const outline = reliefOutline(profile);
        const count = outline.length;
        const expected = Math.abs(outline.reduce((sum, [x, y], i) => {
          const [u, v] = outline[(i + 1) % count]; return sum + x*v - y*u;
        }, 0)) / 2;
        assert.equal(outline.some(([x, y], i) => {
          const [u, v] = outline[(i + 1) % count], [w, k] = outline[(i + 2) % count];
          return (u-x)*(k-v) - (v-y)*(w-u) < 0;
        }), concave);
        const scene = makeCreativeScene("relief-v1", reliefTitle(profile));
        const report = reviewExtrusionCaps(scene.children[0]);
        near(report.areaFront, expected); near(report.areaBack, expected); near(report.depth, .14);
        const loaded = readLocalGlbModel(await exportCreativeGlb(scene));
        assert.equal(loaded.parts.length, 3);
        const points = loaded.parts[0].points;
        const z = points.map(p => p[2]);
        const bottom = Math.min(...z), top = Math.max(...z);
        near(top - bottom, .14);
        let reopenedArea = 0;
        for (let i = 0; i < points.length; i += 3) {
          const [a,b,c] = points.slice(i, i + 3);
          if ([a,b,c].every(p => Math.abs(p[2] - top) < 1e-6)) {
            reopenedArea += Math.abs((b[0]-a[0])*(c[1]-a[1]) - (c[0]-a[0])*(b[1]-a[1])) / 2;
          }
        }
        near(reopenedArea, expected);
        results.push({ outline: profile.outline, concave, modelDepth: report.depth,
          outlineArea: expected, measuredCap: report.areaFront, reopenedArea });
      }
      return { profiles: results };
    } finally {
      if (previous === undefined) delete globalThis.FileReader;
      else globalThis.FileReader = previous;
    }
  },

  async "ES-078"() {
    const base = emptyPlanHistory();
    const current = applyPrimitivePlan(base, reviewPrimitivePlan(base, "mavi kutu 20 × 12 × 10 mm; merkez -22 × 0 × 0 mm\nsarı silindir 10 × 12 mm; merkez 22 × 12 × 0 mm"));
    const meshes = appliedPrimitiveWireframes(current.current);
    const front = projectLocalParts(meshes, 0, 0), back = projectLocalParts(meshes, 180, 0);
    const horizontalLimits = path => {
      const xs = [...path.matchAll(/[ML](-?\d+\.\d+) /g)].map(row => Number(row[1]));
      return [Math.min(...xs), Math.max(...xs)];
    };
    assert.deepEqual(meshes.map(mesh => [mesh.id, mesh.totalTriangles]), [["parca-1", 12], ["parca-2", 128]]);
    const [left, right] = front.map(horizontalLimits);
    const [backRight, backLeft] = back.map(horizontalLimits);
    assert.ok(left[1] < right[0] && backLeft[1] < backRight[0]);
    assert.deepEqual(current.current.map(part => part.center[0]), [-22, 22]);
    return { triangles: meshes.map(mesh => mesh.totalTriangles), orderReversed: true, centerMm: [-22, 22] };
  },

  async "ES-079"() {
    const base = emptyPlanHistory();
    const current = applyPrimitivePlan(base, reviewPrimitivePlan(base, "mavi kutu 20 × 12 × 10 mm; merkez -22 × 0 × 0 mm\nsarı kutu 20 × 12 × 10 mm; merkez 22 × 0 × 0 mm"));
    const meshes = appliedPrimitiveWireframes(current.current);
    const screen = { a: 1.5, b: 0, c: 0, d: 1.5, e: 40, f: 80 };
    const view = yaw => projectLocalVertices(meshes, yaw, 0).map((points, i) => ({ points, id: meshes[i].id }));
    const front = view(0), side = view(90);
    const screenPoint = ([x, y]) => [x * 1.5 + 40, y * 1.5 + 80];
    const point = screenPoint(front[0].points[0]), overlappingPoint = screenPoint(side[0].points[0]);
    const press = { projection: front, pointerId: 3, point };
    const picked = completeViewportPick(press, front, 3, screen, point);
    const stale = completeViewportPick(press, side, 3, screen, point);
    const overlap = completeViewportPick({ projection: side, pointerId: 3, point: overlappingPoint }, side, 3, screen, overlappingPoint);
    assert.deepEqual(picked, { kind: "part", id: "parca-1" });
    assert.equal(stale.kind, "miss");
    assert.equal(overlap.kind, "ambiguous");
    const centerMm = current.current.map(part => part.center[0]);
    assert.deepEqual(centerMm, [-22, 22]);
    return { selectedPart: picked.id, overlapping: overlap.kind, stale: stale.kind, centerMm };
  },

  async "ES-080"() {
    const initial = emptyPlanHistory();
    const before = applyPrimitivePlan(initial, reviewPrimitivePlan(initial,
      "mavi kutu 20 × 12 × 10 mm; merkez -22 × 0 × 0 mm\nmavi kutu 20 × 12 × 10 mm; merkez 22 × 0 × 0 mm"));
    const meshes = appliedPrimitiveWireframes(before.current);
    const projection = projectLocalVertices(meshes, 0, 0).map((points, i) => ({ id: meshes[i].id, points }));
    const point = projection[1].points[0];
    const screen = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    const pick = completeViewportPick({ projection, pointerId: 4, point }, projection, 4, screen, point);
    const target = scopeViewportEditTarget(before, pick);
    const id = viewportEditPart(before, target);
    assert.equal(id, "parca-2");
    const reviewed = reviewPrimitivePart(before, id, "genişliğini 26 mm yap");
    assert.ok(reviewed);
    assert.deepEqual(before.current.map(part => part.dimensions[0]), [20, 20]);
    const after = applyPrimitivePlan(before, reviewed);
    assert.equal(after.current[0], before.current[0]);
    const undone = undoPrimitivePlan(after);
    assert.equal(undone.current, before.current);
    assert.equal(viewportEditPart(after, target), "");
    assert.equal(viewportEditPart(undone, target), "");
    assert.equal(applyPrimitivePlan(undone, reviewed), undone);
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const reopenedWidthsMm = [];
      for (const history of [before, after, undone]) {
        const mesh = makePrimitivePlan(history.current);
        try {
          const { parts } = readLocalGlbModel(await exportCreativeGlb(mesh));
          assert.equal(parts.length, 2);
          reopenedWidthsMm.push(parts.map(part => {
            const xs = part.points.map(point => point[0]);
            return Math.round((Math.max(...xs) - Math.min(...xs)) * 1e6) / 1e3;
          }));
        } finally { mesh.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
      }
      assert.deepEqual(reopenedWidthsMm, [[20, 20], [20, 26], [20, 20]]);
      return { selectedPart: id, reopenedWidthsMm, staleAfterUndo: true };
    } finally { if (previous === undefined) delete globalThis.FileReader; else globalThis.FileReader = previous; }
  },

  async "ES-081"() {
    const initial = emptyPlanHistory();
    const before = applyPrimitivePlan(initial, reviewPrimitivePlan(initial,
      "mavi kutu 20 × 12 × 10 mm; merkez -22 × 0 × 0 mm\nsarı silindir 10 × 12 mm; merkez 22 × 0 × 0 mm"));
    assert.equal(reviewPrimitiveDuplicate(before, "parca-2", ["22", "0", "0"]).kind, "overlap");
    const reviewed = reviewPrimitiveDuplicate(before, "parca-2", ["-7,25", "32", "18,5"]);
    assert.equal(reviewed.kind, "ready");
    assert.equal(reviewed.newId, "parca-3");
    assert.equal(before.current.length, 2);
    const after = applyPrimitivePlan(before, reviewed.plan);
    assert.ok(after.current.slice(0, 2).every((part, index) => part === before.current[index]));
    const undone = undoPrimitivePlan(after);
    assert.equal(applyPrimitivePlan(undone, reviewed.plan), undone);
    const reopened = applyPrimitivePlan(initial,
      (await readPrimitivePlanProject(new File([encodePrimitivePlanProject(after.current)], "kompozisyon.json"), initial)).review);
    assert.deepEqual(reopened.current, after.current);
    const originalReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    const round = value => Math.round(value * 1e6) / 1000;
    async function readWorld(history) {
      const mesh = makePrimitivePlan(history.current);
      try {
        const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(mesh), "");
        scene.updateMatrixWorld(true);
        return scene.children[0].children.map(node => {
          const box = new Box3().setFromObject(node);
          return { id: node.userData.primitivePartId,
            centerMm: box.getCenter(new Vector3()).toArray().map(round),
            sizeMm: box.getSize(new Vector3()).toArray().map(round) };
        });
      } finally { mesh.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
    }
    try {
      const added = await readWorld(reopened);
      const restored = await readWorld(undone);
      assert.deepEqual(added.slice(0, 2), restored);
      assert.deepEqual(added.map(item => item.id), ["parca-1", "parca-2", "parca-3"]);
      assert.deepEqual(added[2], { id: "parca-3", centerMm: [-7.25, 32, 18.5], sizeMm: [10, 12, 10] });
      return { added: added[2], restoredIds: restored.map(item => item.id), overlapRejected: true };
    } finally { if (originalReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = originalReader; }
  },

  async "ES-082"() {
    const initial = emptyPlanHistory();
    const before = applyPrimitivePlan(initial, reviewPrimitivePlan(initial, [
      "mavi kutu 20 × 16 × 12 mm; merkez -30 × -30 × 0 mm",
      "sarı kutu 20 × 16 × 12 mm; merkez 30 × -30 × 0 mm",
      "yeşil kutu 20 × 16 × 12 mm; merkez -30 × 30 × 0 mm",
    ].join("\n")));
    assert.equal(reviewPrimitivePart(before, "parca-1", "x merkezini 30,25 mm yap"), null);
    assert.equal(reviewPrimitivePart(before, "parca-1", "y merkezini 30 mm yap"), null);
    const typed = reviewPrimitivePart(before, "parca-1", "merkezini 30,25 × 30 × −0,5 mm yap");
    const scoped = scopeReviewedPrimitiveVoicePart(before,
      "Birinci parçanın merkezini otuz virgül yirmi beş çarpı otuz çarpı eksi sıfır virgül beş milimetre yap.");
    assert.ok(typed);
    assert.deepEqual(previewScopedPrimitiveVoicePart(before, scoped), typed);
    const moved = applyPrimitivePlan(before, typed);
    assert.deepEqual(before.current[0].center, [-30, -30, 0]);
    assert.ok(moved.current.slice(1).every((part, i) => part === before.current[i + 1]));
    const undone = undoPrimitivePlan(moved);
    assert.equal(previewScopedPrimitiveVoicePart(undone, scoped), null);
    const reopened = applyPrimitivePlan(initial,
      (await readPrimitivePlanProject(new File([encodePrimitivePlanProject(moved.current)], "taslak.json"), initial)).review);
    assert.deepEqual(reopened.current, moved.current);
    const originalReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const centers = [];
      for (const history of [reopened, undone]) {
        const mesh = makePrimitivePlan(history.current);
        try {
          const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
          const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(mesh), "");
          scene.updateMatrixWorld(true);
          const parts = scene.children[0].children;
          assert.deepEqual(parts.map(node => node.userData.primitivePartId), ["parca-1", "parca-2", "parca-3"]);
          centers.push(parts.map(node => new Box3().setFromObject(node).getCenter(new Vector3()).toArray()
            .map(value => Math.round(value * 1e6) / 1000)));
        } finally { mesh.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
      }
      assert.deepEqual(centers, [[[30.25, 30, -0.5], [30, -30, 0], [-30, 30, 0]],
        [[-30, -30, 0], [30, -30, 0], [-30, 30, 0]]]);
      return { movedCenterMm: centers[0][0], restoredCenterMm: centers[1][0], otherCentersUnchanged: true };
    } finally { if (originalReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = originalReader; }
  },

  async "ES-025"() {
    const invalid = reviewContourPlate("0; 0\n40; 30\n0; 30\n40; 0", "4");
    assert.equal(invalid.kind, "outline");
    const result = reviewContourPlate("0; 0\n40; 0\n40; 30\n20; 12\n0; 30", "4");
    assert.equal(result.kind, "ready");
    const model = makeContourPlate(result.plate);
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(model), "");
      scene.updateMatrixWorld(true);
      assert.equal(scene.children.length, 1);
      const surface = reviewCreativePartMesh(scene, scene.children[0].name);
      assert.deepEqual(surface, { status: "measured", meshes: 1, triangles: 16, invalid: 0, collapsed: 0,
        open: 0, overShared: 0, sameWinding: 0 });
      const sizeMm = new Box3().setFromObject(scene).getSize(new Vector3()).toArray().map(value => Math.round(value * 1e6) / 1000);
      assert.deepEqual(sizeMm, [40, 30, 4]);
      const mesh = scene.children[0];
      const position = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
      const points = Array.from({ length: index?.count ?? position.count }, (_, i) =>
        new Vector3().fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld));
      let area = 0;
      for (let i = 0; i < points.length; i += 3) {
        const [a, b, c] = points.slice(i, i + 3);
        if ([a, b, c].every(point => Math.abs(point.z - .004) < 1e-8)) {
          area += Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) * .5 * 1e6;
        }
      }
      const topCapMm2 = Math.round(area * 1000) / 1000;
      assert.equal(topCapMm2, 840);
      assert.equal(result.plate.areaMm2, topCapMm2);
      return { rejectedCrossing: true, topCapMm2, sizeMm, triangles: surface.triangles };
    } finally {
      model.geometry.dispose(); model.material.dispose();
      if (previous === undefined) delete globalThis.FileReader; else globalThis.FileReader = previous;
    }
  },

  async "ES-083"() {
    const source = reviewContourPlate("0; 0\n40,25; 0\n40,25; 30\n20; 12\n0; 30", "4,5");
    assert.equal(source.kind, "ready");
    const saved = encodeContourProject(source.plate);
    const file = new File([saved], "plaka.json");
    const loaded = await readContourProject(file);
    assert.deepEqual(loaded.plate, source.plate);
    assert.equal(loaded.depthText, "4,5");
    const edited = reviewContourPlate(loaded.pointsText, "7,25");
    assert.equal(edited.kind, "ready");
    assert.equal(await file.text(), saved);
    assert.equal(file.size < 1024, true);
    assert.deepEqual(edited.plate.points, loaded.plate.points);
    const previous = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const extentsMm = [];
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      for (const plate of [loaded.plate, edited.plate]) {
        const model = makeContourPlate(plate);
        try {
          const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(model), "");
          scene.updateMatrixWorld(true);
          extentsMm.push(new Box3().setFromObject(scene).getSize(new Vector3()).toArray()
            .map(value => Math.round(value * 1e6) / 1000));
        } finally { model.geometry.dispose(); model.material.dispose(); }
      }
      assert.deepEqual(extentsMm, [[40.25, 30, 4.5], [40.25, 30, 7.25]]);
      return { bytes: file.size, extentsMm, intactSource: true, exactPointOrder: true };
    } finally { if (previous === undefined) delete globalThis.FileReader; else globalThis.FileReader = previous; }
  },

  async "ES-084"() {
    const source = reviewContourPlate("0; 0\n40,25; 0\n40,25; 30\n20; 12\n0; 30", "4,5");
    assert.equal(source.kind, "ready");
    const file = new File([encodeContourProject(source.plate)], "kontur.json");
    const sourceBytes = await file.text();
    const base = startContourRevision((await readContourProject(file)).plate);
    assert.equal(reviewContourVertex(base, 2, "251", "30").kind, "invalid");
    const preview = reviewContourVertex(base, 2, "50,25", "34,75");
    assert.equal(preview.kind, "ready");
    assert.deepEqual(base.current.points[2], [4025, 3000]);
    const applied = applyContourVertex(base, preview);
    const undone = stepContourRevision(applied, "undo");
    assert.equal(applyContourVertex(undone, preview), undone);
    assert.deepEqual(stepContourRevision(undone, "redo").current, applied.current);
    const reopened = (await readContourProject(new File([encodeContourProject(applied.current)], "kontur.json"))).plate;
    assert.deepEqual(reopened, applied.current);
    assert.deepEqual(reopened.points.filter((_, n) => n !== 2), base.current.points.filter((_, n) => n !== 2));
    assert.deepEqual(reopened.points[2], [5025, 3475]);
    assert.equal(await file.text(), sourceBytes);
    const originalReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const extentsMm = [];
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      for (const plate of [base.current, reopened, undone.current]) {
        const model = makeContourPlate(plate);
        try {
          const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(model), "");
          scene.updateMatrixWorld(true);
          extentsMm.push(new Box3().setFromObject(scene).getSize(new Vector3()).toArray()
            .map(value => Math.round(value * 1e6) / 1000));
        } finally { model.geometry.dispose(); model.material.dispose(); }
      }
      assert.deepEqual(extentsMm, [[40.25, 30, 4.5], [50.25, 34.75, 4.5], [40.25, 30, 4.5]]);
      return { extentsMm, selectedPointHundredths: reopened.points[2], intactSource: true, rejectsStalePreview: true };
    } finally { if (originalReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = originalReader; }
  },

  async "ES-085"() {
    const source = reviewContourPlate("0; 0\n40,25; 0\n40,25; 30\n20; 12\n0; 30", "4,5");
    assert.equal(source.kind, "ready");
    const file = new File([encodeContourProject(source.plate)], "kontur.json");
    const base = startContourRevision((await readContourProject(file)).plate);
    const numeric = "3. köşeyi X 54,25 Y 36,75 mm ayarla";
    const words = "Seçili köşeyi X elli dört virgül yirmi beş Y otuz altı virgül yetmiş beş milimetreye taşı.";
    assert.equal(reviewContourVertexCommand(base, 1, numeric).kind, "target");
    const direct = reviewContourVertexCommand(base, 2, numeric);
    const verbal = reviewContourVertexCommand(base, 2, words);
    assert.equal(direct.kind, "coordinates"); assert.equal(verbal.kind, "coordinates");
    assert.equal(direct.review.kind, "ready"); assert.equal(verbal.review.kind, "ready");
    assert.deepEqual(direct.review.plate, verbal.review.plate);
    assert.deepEqual(base.current.points[2], [4025, 3000]);
    const next = applyContourVertex(base, verbal.review);
    const undo = stepContourRevision(next, "undo");
    assert.equal(applyContourVertex(undo, direct.review), undo);
    const reopened = (await readContourProject(new File([encodeContourProject(next.current)], "kontur.json"))).plate;
    assert.deepEqual(reopened.points[2], [5425, 3675]);
    assert.deepEqual(reopened.points.filter((_, n) => n !== 2), base.current.points.filter((_, n) => n !== 2));
    assert.deepEqual((await readContourProject(file)).plate, base.current);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    const model = makeContourPlate(reopened);
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(model), "");
      scene.updateMatrixWorld(true);
      const measured = new Box3().setFromObject(scene).getSize(new Vector3()).toArray().map(value => Math.round(value * 1e6) / 1000);
      assert.deepEqual(measured, [54.25, 36.75, 4.5]);
      return { boundsMm: measured, selected: 3, verbalAndNumericMatch: true, rejectsWrongOrStaleTarget: true };
    } finally {
      model.geometry.dispose(); model.material.dispose();
      if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old;
    }
  },

  async "ES-086"() {
    const source = reviewContourPlate("0; 0\n40,25; 0\n40,25; 30\n20; 12\n0; 30", "4,5");
    assert.equal(source.kind, "ready");
    const file = new File([encodeContourProject(source.plate)], "kontur.json");
    const starting = startContourRevision((await readContourProject(file)).plate);
    const voice = { source: "microphone", text: "Seçili köşeyi X elli dört Y otuz altı santimetreye taşı." };
    const scope = { base: starting, index: 2, source: voice };
    assert.equal(reviewContourSpeech(scope, scope, voice.text), null);
    const corrected = voice.text.replace("santimetreye", "milimetreye");
    const preview = reviewContourSpeech(scope, scope, corrected);
    assert.ok(preview);
    assert.deepEqual(starting.current.points[2], [4025, 3000]);
    assert.equal(applyContourSpeech({ ...scope, index: 1 }, preview), starting);
    assert.equal(applyContourSpeech({ ...scope, source: { ...voice } }, preview), starting);
    const changed = applyContourSpeech(scope, preview);
    const undone = stepContourRevision(changed, "undo");
    assert.equal(applyContourSpeech({ ...scope, base: undone }, preview), undone);
    const reopened = (await readContourProject(new File([encodeContourProject(changed.current)], "kontur.json"))).plate;
    assert.deepEqual(reopened.points[2], [5400, 3600]);
    assert.deepEqual(reopened.points.filter((_, n) => n !== 2), starting.current.points.filter((_, n) => n !== 2));
    assert.deepEqual((await readContourProject(file)).plate, starting.current);
    assert.match(voice.text, /santimetreye/);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    const model = makeContourPlate(reopened);
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(model), "");
      scene.updateMatrixWorld(true);
      const measured = new Box3().setFromObject(scene).getSize(new Vector3()).toArray().map(value => Math.round(value * 1e6) / 1000);
      assert.deepEqual(measured, [54, 36, 4.5]);
      return { boundsMm: measured, selected: 3, sourceUnchanged: true, rejectsStaleScope: true };
    } finally {
      model.geometry.dispose(); model.material.dispose();
      if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old;
    }
  },

  async "ES-034"() {
    const brief = parseDecorativeReliefBrief("Sarı altıgenden dekoratif rozet oluştur");
    const title = reliefTitle(brief);
    const start = startReliefWidth(naturalReliefWidth(brief));
    const proposed = previewReliefWidth(start, "Rölyefin genişliğini 3 model birimi yap.");
    assert.ok(proposed);
    const updated = confirmReliefWidth(start, proposed);
    assert.equal(updated.current, 3);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const gate = createSceneExportGate();
      gate.select("first");
      const first = gate.begin("first");
      const firstGlb = await exportCreativeGlb(makeCreativeScene("relief-v1", title, undefined, start.current));
      assert.ok(reviewCreativeGlb(firstGlb).path.length);
      assert.equal(gate.ready(first), true);
      gate.select("changed");
      assert.equal(gate.take(first), false);
      const late = gate.begin("changed");
      gate.select("first");
      gate.select("changed");
      assert.equal(gate.ready(late), false);
      const current = gate.begin("changed");
      const freshGlb = await exportCreativeGlb(makeCreativeScene("relief-v1", title, undefined, updated.current));
      const preview = reviewCreativeGlb(freshGlb);
      assert.ok(preview.path.length && preview.triangles > 0);
      assert.equal(gate.ready(current), true);
      assert.equal(gate.take(current), true);
      assert.equal(gate.take(current), false);
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const widths = [];
      for (const bytes of [firstGlb, freshGlb]) {
        const { scene } = await new GLTFLoader().parseAsync(bytes, "");
        scene.updateMatrixWorld(true);
        widths.push(Math.round(new Box3().setFromObject(scene).getSize(new Vector3()).x * 1e5) / 1e5);
      }
      assert.deepEqual(widths, [2, 3]);
      return { widths, oldDownloadRejected: true, stalePrepareRejected: true, previewTriangles: preview.triangles };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },

  async "ES-087"() {
    const original = reviewPerforatedContourPlate("0;0\n80;0\n80;50\n0;50",
      "10;10\n25;10\n25;20\n10;20", "45;20\n65;20\n65;30\n45;30", "4,5");
    assert.equal(original.kind, "ready");
    const sourceBytes = encodePerforatedPlateProject(original.plate);
    const file = new File([sourceBytes], "aura-plaka.json");
    const prior = await readPerforatedPlateProject(file);
    const resized = reviewPerforatedContourPlate(prior.rings[0],
      prior.rings[1].replace(/^10;/gmu, "11,25;"), prior.rings[2], "7,25");
    assert.equal(resized.kind, "ready");
    const copy = await readPerforatedPlateProject(new File([encodePerforatedPlateProject(resized.plate)], "aura-plaka-kopya.json"));
    assert.deepEqual(copy.plate.points, prior.plate.points);
    assert.deepEqual(copy.plate.holes[1], prior.plate.holes[1]);
    assert.deepEqual(copy.plate.holes[0][0], [1125, 1000]);
    assert.equal(await file.text(), sourceBytes);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const extents = [], sampleSolid = [];
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      for (const plate of [prior.plate, copy.plate]) {
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(makePerforatedContourPlate(plate)), "");
        scene.updateMatrixWorld(true);
        const mesh = scene.children[0];
        const surface = reviewCreativePartMesh(scene, mesh.name);
        assert.equal(surface.status, "measured"); assert.equal(surface.open + surface.overShared + surface.sameWinding, 0);
        const hit = (x, y) => new Raycaster(new Vector3(x / 1000, y / 1000, .1),
          new Vector3(0, 0, -1)).intersectObject(mesh).length !== 0;
        assert.deepEqual([hit(5, 5), hit(17, 15), hit(55, 25)], [true, false, false]);
        sampleSolid.push(hit(10.5, 15));
        extents.push(new Box3().setFromObject(scene).getSize(new Vector3()).toArray().map(value => Math.round(value * 1e6) / 1000));
      }
      assert.deepEqual(extents, [[80, 50, 4.5], [80, 50, 7.25]]);
      assert.deepEqual(sampleSolid, [false, true]);
      return { extentsMm: extents, editedEdgeMm: 11.25, editedEdgeSampleSolid: sampleSolid, openHoles: 2, intactSource: true };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },

  async "ES-090"() {
    const initial = emptyPlanHistory();
    const base = applyPrimitivePlan(initial, reviewPrimitivePlan(initial, [
      "Mavi kutu 20,01 × 12 × 18 mm; merkez 10 × 0 × 0 mm",
      "Sarı kutu 12 × 10 × 14 mm; merkez 40 × 0 × 0 mm",
      "Yeşil silindir 12 × 10 mm; merkez 0 × 20 × 0 mm",
    ].join("\n")));
    const preview = reviewPrimitiveAnchoredResize(base, "parca-1", "X", "min", "30,51");
    assert.equal(preview.kind, "ready");
    assert.equal(preview.fixedMm, -.005);
    assert.deepEqual(base.current[0].center, [10, 0, 0]);
    assert.equal(reviewPrimitiveAnchoredResize(base, "parca-1", "X", "min", "40,51").kind, "overlap");
    assert.equal(reviewPrimitiveAnchoredResize(base, "parca-1", "X", "min", "30,50").kind, "precision");
    const applied = applyPrimitivePlan(base, preview.plan);
    const undone = undoPrimitivePlan(applied);
    assert.equal(applyPrimitivePlan(undone, preview.plan), undone);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    const round = value => Math.round(value * 1e6) / 1000;
    async function readWorld(history) {
      const meshes = makePrimitivePlan(history.current);
      try {
        const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(meshes), "");
        scene.updateMatrixWorld(true);
        return scene.children[0].children.map(node => {
          const box = new Box3().setFromObject(node);
          return { id: node.userData.primitivePartId, min: box.min.toArray().map(round), max: box.max.toArray().map(round) };
        });
      } finally {
        meshes.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } });
      }
    }
    try {
      const before = await readWorld(base), after = await readWorld(applied), restored = await readWorld(undone);
      assert.deepEqual(restored, before);
      assert.deepEqual(after.slice(1), before.slice(1));
      assert.deepEqual(before[0], { id: "parca-1", min: [-.005, -6, -9], max: [20.005, 6, 9] });
      assert.deepEqual(after[0], { id: "parca-1", min: [-.005, -6, -9], max: [30.505, 6, 9] });
      return { fixedFaceMm: [before[0].min[0], after[0].min[0], restored[0].min[0]],
        otherFaceMm: [before[0].max[0], after[0].max[0], restored[0].max[0]], untouched: 2,
        partId: after[0].id, rejectsStaleAndCollision: true };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
  },

  async "ES-091"() {
    const empty = emptyPlanHistory();
    const base = applyPrimitivePlan(empty, reviewPrimitivePlan(empty, [
      "Mavi kutu 20 × 12 × 14 mm; merkez 0 × 0 × 0 mm",
      "Sarı kutu 10 × 12 × 10 mm; merkez 32 × 3 × -1 mm",
      "Yeşil silindir 10 × 10 mm; merkez 0 × 28 × 0 mm",
    ].join("\n")));
    const draft = stageVoiceReview(null, "Seçili kutunun aralığını iki virgül otuz beş milimetre yay.", "microphone");
    assert.equal(parsePrimitiveFaceGapText(draft.text), null);
    const gap = parsePrimitiveFaceGapText(appendReviewedText("", draft.text.replace("yay.", "yap.")));
    assert.equal(gap, "2,35");
    const placement = reviewPrimitiveFaceGap(base, "parca-2", "parca-1", "X", "positive", gap);
    assert.equal(placement.kind, "ready");
    assert.equal(anchorFromAppliedFaceGap(base, placement), null);
    const placed = applyPrimitivePlan(base, placement.plan);
    const values = anchorFromAppliedFaceGap(placed, placement);
    assert.deepEqual(values, { axis: "X", side: "min", length: "" });
    const resized = reviewPrimitiveAnchoredResize(placed, "parca-2", values.axis, values.side, "16");
    assert.equal(resized.kind, "ready");
    const applied = applyPrimitivePlan(placed, resized.plan);
    assert.equal(anchorFromAppliedFaceGap(applied, placement), null);
    const undoneResize = undoPrimitivePlan(applied), undonePlacement = undoPrimitivePlan(undoneResize);
    assert.equal(applyPrimitivePlan(undoneResize, resized.plan), undoneResize);
    assert.equal(applyPrimitivePlan(undonePlacement, placement.plan), undonePlacement);
    const old = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
    };
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const mm = n => Math.round(n * 1e5) / 100;
      const frames = [];
      for (const history of [base, placed, applied, undoneResize, undonePlacement]) {
        const group = makePrimitivePlan(history.current);
        try {
          const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(group), "");
          const saved = {};
          scene.traverse(node => {
            if (!node.isMesh) return;
            const size = new Box3().setFromObject(node, true);
            saved[node.userData.primitivePartId] = [size.min.toArray().map(mm), size.max.toArray().map(mm)];
          });
          frames.push(saved);
        } finally {
          group.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } });
        }
      }
      const gaps = frames.map(frame => Math.round((frame["parca-2"][0][0] - frame["parca-1"][1][0]) * 100) / 100);
      const far = frames.map(frame => frame["parca-2"][1][0]);
      assert.deepEqual(gaps, [17, 2.35, 2.35, 2.35, 17]);
      assert.deepEqual(far, [37, 22.35, 28.35, 22.35, 37]);
      for (const frame of frames) {
        assert.deepEqual(Object.keys(frame), ["parca-1", "parca-2", "parca-3"]);
        for (const id of ["parca-1", "parca-3"]) assert.deepEqual(frame[id], frames[0][id]);
      }
      assert.deepEqual(frames[3], frames[1]);
      assert.deepEqual(frames[4], frames[0]);
      return { gapsMm: gaps, outerFacesMm: far, unchanged: ["parca-1", "parca-3"], oldRevisionsRejected: true };
    } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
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
