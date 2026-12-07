import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { engineeringTasks } from "../benchmarks/engineering-studio.v1.mjs";
import { validateEngineeringTasks } from "../benchmarks/run-engineering-studio.mjs";

test("versioned Engineering Studio catalog rejects duplicates, omissions and mismatched evidence", () => {
  validateEngineeringTasks();
  assert.throws(() => validateEngineeringTasks(engineeringTasks.slice(0, 49)), /En az 50/);
  assert.throws(() => validateEngineeringTasks([...engineeringTasks, engineeringTasks[1]]), /Yinelenen görev kimliği/);
  const wrongEvidence = engineeringTasks.map(task => task.id === "ES-001" ? { ...task, evidence: "donanım" } : task);
  assert.throws(() => validateEngineeringTasks(wrongEvidence), /çalıştırıcı uyuşmuyor/);
});

test("engineering CLI evaluates only fixed adapters and marks remaining cases not executed", () => {
  const script = fileURLToPath(new URL("../benchmarks/run-engineering-studio.mjs", import.meta.url));
  const output = execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--experimental-strip-types", script], { encoding: "utf8" });
  const report = JSON.parse(output);
  assert.equal(report.comparedToAstra, false);
  assert.deepEqual(report.results.find(t => t.id === "ES-095").actual, {
    referencePlaneMm: 6.25, sourceCenter: [50.1, 13, -4.25], copiedCenter: [-37.6, 13, -4.25],
    sameDimensionsAndColor: true, mirroredParts: 4, restoredParts: 3, hiddenAndStaleRejected: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-097").actual, {
    selectedPart: "parca-2", axis: "X", offsetMm: -3.17, appliedCenter: [46.93, 12, -4.25],
    undoCenter: [50.1, 12, -4.25], typedMatchesReviewedSpeech: true, explicitApply: true,
    staleOrMissingSelectionRejected: true, neighborsUnchanged: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-099").actual, {
    centerMm: [6.25, 1, 0], appliedBoundsMm: [20, 14, 30], undoneBoundsMm: [30, 14, 20],
    trianglesEach: 12, sourcePlacementCount: 3, exportedPlacementCount: 1,
    staleSelectionAndFileRejected: true, sourceUnchanged: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-100").actual, {
    axis: "Y", offsetMm: -2.35, sourceCenterMm: [6.25, 1, 0], exportedCenterMm: [6.25, -1.35, 0],
    appliedBoundsMm: [20, 14, 30], undoneBoundsMm: [30, 14, 20], trianglesEach: 12,
    sourcePlacementCount: 3, exportedPlacementCount: 1, staleSelectionInputAndFileRejected: true,
    explicitDownload: true, sourceUnchanged: true,
  });
  const quarter = report.results.find(t => t.id === "ES-098").actual;
  assert.ok(quarter.bytes > 0 && quarter.bytes <= 1024);
  const { bytes: quarterBytes, ...quarterEvidence } = quarter;
  assert.deepEqual(quarterEvidence, {
    selectedPart: "parca-1", axis: "Y", version: 2, undoSteps: 2,
    restoredBoundsMm: [20, 14, 30], undoneBoundsMm: [30, 14, 20],
    typedMatchesReviewedSpeech: true, explicitApplyAndRestore: true,
    hiddenAndStaleRejected: true, neighborsUnchanged: true,
  });
  const continuity = report.results.find(t => t.id === "ES-096").actual;
  assert.ok(continuity.bytes > 0 && continuity.bytes <= 1024);
  const { bytes, ...portable } = continuity;
  assert.deepEqual(portable, {
    version: 2, undoSteps: 2, hiddenApplyRejected: true, restoredParts: 4, undoneParts: 3,
    mirroredCenter: [-37.6, 13, -4.25],
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-047").actual, {
    rejectedNonGeometry: true, keptExistingProject: true, staleApplyRejected: true,
    hiddenApplyRejected: true, explicitApplyRequired: true, appliedVertices: 3, thicknessMm: 6,
    staleDownloadRejected: true, savedCopies: 1, reopenedGlbMm: [45, 24, 6],
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-094").actual, {
    selectedPart: "toy.arm.left", unchangedPart: "toy.arm.right", lengthRatio: 1.2, priorAngles: [15, 0, -20],
    fixedPivot: true, undoRedo: true, editableVersion: 3, previousVersionsPreserved: true,
    isolatedArmAndAnimationPreserved: true, correctedReviewMatches: true, forwardedToCore: 0,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-005").actual, {
    askedForPartAndAmount: true, armAngles: [20, 0], historyUnchanged: true,
    staleArmChoiceRejected: true, correctedReviewMatches: true, scopedToToyTask: true, forwardedToCore: 0,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-004").actual, {
    changedParts: ["lamba-abajur", "lamba-govde", "lamba-taban"], matte: [.82, 0],
    original: [.48, .14], unchangedMeshes: 3, colorsKept: ["beyaz", "mavi"],
    undoRestoresGlb: true, staleProposalRejected: true, editableFinishRestored: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-012").actual, {
    movedId: "toy.arm.left", unchangedId: "toy.arm.right", worldAxis: "X", pitchDegrees: 15,
    fixedMeshes: 18, priorSideRaise: [20, 35], sameShoulderPivot: true, undoRestoresGlb: true, editableVersion: 2,
  });
  const hull = report.results.find(t => t.id === "ES-036").actual;
  assert.equal(hull.cellMm, 2.5);
  assert.deepEqual(hull.occupied, [12,8]);
  assert.deepEqual(hull.baseline, { dimensionsMm: [10,10,7.5], triangles: 88, volumeMm3: 187.5 });
  assert.deepEqual(hull.edited, { dimensionsMm: [10,5,7.5], triangles: 64, volumeMm3: 125 });
  assert.equal(hull.unseenFacesAreEstimates, true);
  assert.deepEqual(report.results.find(t => t.id === "ES-037").actual, {
    source: "front-mask", projectedPixels: [6, 5], projectedMm: [15, 12.5], scaleMmPerPixel: 2.5,
    identicalInputWithDifferentFixtureRearPlanesMm: [5, 12.5], unknownBackAndDepth: true, noMmWithoutScale: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-041").actual, {
    movedId: "toy.arm.left", fixedId: "toy.arm.right", keyframeSeconds: [0, .5, 1], sampledSeconds: [0, .25, .5, .75, 1],
    observedDegrees: [20, 37.5, 55, 42.5, 30], localXPitchDegrees: 15, pivotFixed: true, oppositeShoulderFixed: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-030").actual, {
    ids: ["oda-zemin", "oda-duvar", "oda-mobilya", "oda-aydinlatma"], counts: [14, 11, 18, 10], meshes: 53,
    views: [[3.7, 2.04], [2.95, 2.04], [3.7, 2.95]], assembledBounds: [3.7, 2.04, 2.95],
    movedDeskShiftsProjectionIn: ["front", "top"], derivedFromModelVertices: true, independentlyReopenedGlb: true, estimatesVisibility: false,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-050").actual, {
    requested: "FBX", offered: ["GLB"], status: "FBX bu modelde desteklenmiyor. Kullanılabilir biçim: GLB. Dosya hazırlanmadı.",
    typedAndReviewedMatch: true, doesNotPrepareFile: true, forwardedToCore: 0,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-048").actual, {
    previousColor: "327cc3", lastColor: "43866b", extents: [1.16, 1.925, 1.16],
    cancelledResultReviewed: false, acceptedPreviews: 1, staleSaveRejected: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-033").actual, {
    selectedRevision: 2, total: 3, widthsMm: [[325,475],[300,450],[325,475],[350,500]],
    ids: ["raf-kat-1","raf-kat-2"], v1Readable: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-043").actual, {
    rejectedDegrees: 76, allowedMaxDegrees: 75, sampledSeconds: [0, .45, .9, 1.35, 1.8],
    angles: [0, 22.5, 45, 22.5, 0], fixedBaseAndPivot: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-044").actual, {
    interval:[.20625,.79375], states:["clear","contact","overlap","contact","clear"],
    firstPair:["Sandalye sırtı","Masa tablası"], samples:[{x:-1.6,overlap:false},{x:0,overlap:true},{x:1.6,overlap:false}],
    clearLaneZ:.9, reverseChecked:true, physicalSimulation:false,
  });
  const silhouetteProject = report.results.find(t => t.id === "ES-093").actual;
  assert.equal(silhouetteProject.cellMm, 2.5);
  assert.ok(silhouetteProject.fileBytes > 0 && silhouetteProject.fileBytes <= 3072 && silhouetteProject.unchangedSourceMasks);
  assert.deepEqual(silhouetteProject.counts, [8, 10, 12]);
  assert.deepEqual(silhouetteProject.models.map(model => model.bounds), [[10,5,7.5], [10,7.5,7.5], [10,10,7.5]]);
  const stackFile = report.results.find(t => t.id === "ES-092").actual;
  assert.deepEqual(stackFile.ids, ["raf-kat-1", "raf-kat-2", "raf-kat-3"]);
  assert.deepEqual(stackFile.widthsMm, [[300, 450, 600], [300, 475, 600], [300, 450, 600]]);
  assert.ok(stackFile.projectBytes > 0 && stackFile.projectBytes <= 1024 && stackFile.invalidFilesRejected && stackFile.staleRejected);
  assert.deepEqual(report.results.find(t => t.id === "ES-003").actual, {
    names: ["Kat_1", "Kat_2", "Kat_3"], ids: ["raf-kat-1", "raf-kat-2", "raf-kat-3"],
    widthsMm: [300, 450, 600], heightsMm: [9, 209, 409], revisedMiddleMm: 475, restoredMiddleMm: 450,
    rejectsIncomplete: true,
  });
  const desk = report.results.find(t => t.id === "ES-013").actual;
  assert.deepEqual(desk, { movedX: -1.09, fixed: 44, deskMeshes: 9,
    id: "calisma-odasi-masa", undo: true, typedAndReviewedSpeech: true });
  const duplicateView = report.results.find(t => t.id === "ES-039").actual;
  assert.deepEqual(duplicateView.sameDecodedPicture, ["front", "side"]);
  assert.equal(duplicateView.envelopeCreated, false);
  assert.deepEqual(report.results.find(t => t.id === "ES-045").actual, {
    positionsMs: [0, 1500, 3000], projectedFrames: 3, meshesUnchanged: 6, pathStoredSeparately: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-014").actual, {
    lengths: [1.2, 1.4, 1.2], fixedTop: .52, ids: ["lamba-abajur", "lamba-govde", "lamba-taban"],
    selectedId: "lamba-abajur", unmodifiedMeshes: 5,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-015").actual, {
    extentsMm: [[30, 130, 2], [30, 130, 2]], topCapMm2: [3900, 3887.5], originalUnchanged: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-023").actual, {
    ids: ["lamba-taban", "lamba-govde", "lamba-abajur"], heights: [-1.008, 0, .948],
    widths: [1.091, .169, 1.188], areas: [.924, .022, 1.095], reopenedGlb: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-018").actual, {
    ids: ["lamba-abajur", "lamba-govde", "lamba-taban"],
    positions: [
      [[0,0,0], [0,0,0], [0,0,0]],
      [[0,.648,0], [.864,0,0], [0,-.384,0]],
      [[0,0,0], [0,0,0], [0,0,0]],
    ],
    exactRestoration: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-017").actual, {
    distances: [0, .1, -.1], states: ["contact", "gap", "overlap"], tolerance: .001,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-020").actual, {
    partCounts: [6, 5, 6], restoredId: "orta-raf", otherPartsUnchanged: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-021").actual, {
    outlineVertices: 6, triangles: 20, boundsModelUnits: [2.4, 2.078461, 0.14], openEdges: 0, overSharedEdges: 0,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-024").actual.profiles.map(p => p.concave), [false, true]);
  assert.equal(report.results.length, 99);
  assert.deepEqual(report.results.find(t => t.id === "ES-088").actual, {
    movedId: "parca-2", centerXmm: [32, 17.35, -15, 17.35], faceGapsMm: [2.35, 0],
    fixedIds: ["parca-1", "parca-3"], staleRejected: true, typedAndReviewedSpeech: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-091").actual, {
    gapsMm: [17, 2.35, 2.35, 2.35, 17], outerFacesMm: [37, 22.35, 28.35, 22.35, 37],
    unchanged: ["parca-1", "parca-3"], oldRevisionsRejected: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-090").actual, {
    fixedFaceMm: [-.005, -.005, -.005], otherFaceMm: [20.005, 30.505, 20.005],
    untouched: 2, partId: "parca-1", rejectsStaleAndCollision: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-084").actual, {
    extentsMm: [[40.25, 30, 4.5], [50.25, 34.75, 4.5], [40.25, 30, 4.5]],
    selectedPointHundredths: [5025, 3475], intactSource: true, rejectsStalePreview: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-085").actual, {
    boundsMm: [54.25, 36.75, 4.5], selected: 3, verbalAndNumericMatch: true, rejectsWrongOrStaleTarget: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-086").actual, {
    boundsMm: [54, 36, 4.5], selected: 3, sourceUnchanged: true, rejectsStaleScope: true,
  });
  const scopedGlb = report.results.find(t => t.id === "ES-034").actual;
  assert.deepEqual(scopedGlb.widths, [2, 3]);
  assert.ok(scopedGlb.oldDownloadRejected && scopedGlb.stalePrepareRejected && scopedGlb.previewTriangles > 0);
  assert.deepEqual(report.results.find(t => t.id === "ES-087").actual, {
    extentsMm: [[80, 50, 4.5], [80, 50, 7.25]], editedEdgeMm: 11.25, editedEdgeSampleSolid: [false, true], openHoles: 2, intactSource: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-040").actual, {
    checkedViews: ["front", "side"], rejectedView: "side", missingView: "side",
    rejectedDifferencePercent: 10.53, dimensionsMm: { width: 80, height: 50, depth: 30 },
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-042").actual, {
    pauseMs: 250, scrubMs: 500, anglesDeg: [45, 90], markerXyz: [0, .48, -.55], deterministicWireframe: true, endMs: 1000,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-016").actual, {
    ids: ["parca-1", "parca-2", "parca-3", "parca-4"], children: ["parca-1", "parca-3", "parca-4"],
    measuredGaps: [3,3], padMargins: [14,14], touching: [[0,0],[0,0],[0,0]], staleRejected: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-019").actual, {
    appliedAndUndonePositions: [[-45, 45], [-62, 62], [-45, 45], [-62, 62]],
    frameWidths: [73,107,73,107], frameId: "toy.body",
    connectionIds: ["toy.shoulder.left", "toy.shoulder.right"], childIds: ["toy.arm.left", "toy.arm.right"],
    preservedPose: true, staleRejected: true,
  });
  const contour = report.results.find(t => t.id === "ES-083").actual;
  assert.ok(contour.bytes > 1 && contour.bytes <= 1024);
  assert.deepEqual(contour.extentsMm, [[40.25, 30, 4.5], [40.25, 30, 7.25]]);
  assert.ok(contour.intactSource && contour.exactPointOrder);
  assert.deepEqual(report.results.find(t => t.id === "ES-025").actual, { rejectedCrossing: true, topCapMm2: 840, sizeMm: [40, 30, 4], triangles: 16 });
  assert.equal(report.results.length, engineeringTasks.length);
  assert.deepEqual(report.results.find(t => t.id === "ES-022").actual, {
    capAreasMm2: [3650, 3650], triangles: 60, openEdges: 0, openHoles: 2, faultyFixture: { normals: 1, zeroArea: 1 },
  });
  assert.equal(report.results.filter(t => t.result === "geçti").length, 88);
  assert.equal(report.results.filter(t => t.result === "çalıştırılmadı").length, 11);
  for (const task of report.results) {
    if (task.evidence !== "otomatik") {
      assert.equal(task.result, "çalıştırılmadı");
      assert.equal(task.durationMs, null);
      assert.ok(!("actual" in task));
    } else {
      assert.ok(task.durationMs >= 0);
      assert.ok(task.actual);
    }
  }
  assert.deepEqual(report.results.find(t => t.id === "ES-071").actual.appliedAndUndoneMarginsMm[0], [5.25, 5.25, 5.25, 5.25]);
  assert.equal(report.results.find(t => t.id === "ES-072").actual.appliedAndUndone[0].widthModelUnits, 2.5);
  assert.deepEqual(report.results.find(t => t.id === "ES-073").actual.appliedAndUndoneWidthsMm, [40, 50]);
  assert.deepEqual(report.results.find(t => t.id === "ES-074").actual.editedAndUndone, [
    { widthMm: 48, cylinderXMm: -7.25 }, { widthMm: 60, cylinderXMm: -5 },
  ]);
  assert.deepEqual(report.results.find(t => t.id === "ES-077").actual.signedProjectionMm, [-7, 0, 10]);
  assert.deepEqual(report.results.find(t => t.id === "ES-078").actual, { triangles: [12, 128], orderReversed: true, centerMm: [-22, 22] });
  assert.deepEqual(report.results.find(t => t.id === "ES-079").actual, { selectedPart: "parca-1", overlapping: "ambiguous", stale: "miss", centerMm: [-22, 22] });
  assert.deepEqual(report.results.find(t => t.id === "ES-080").actual, {
    selectedPart: "parca-2", reopenedWidthsMm: [[20, 20], [20, 26], [20, 20]], staleAfterUndo: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-081").actual, {
    added: { id: "parca-3", centerMm: [-7.25, 32, 18.5], sizeMm: [10, 12, 10] },
    restoredIds: ["parca-1", "parca-2"], overlapRejected: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-082").actual, {
    movedCenterMm: [30.25, 30, -0.5], restoredCenterMm: [-30, -30, 0], otherCentersUnchanged: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-075").actual.reopenedWidthsMm, [[40, 38.5, 20], [40, 30, 20]]);
  assert.deepEqual(report.results.find(t => t.id === "ES-076").actual.reopenedWidthsMm, [[40, 34.5, 20], [40, 30, 20]]);
  assert.deepEqual(report.results.find(t => t.id === "ES-070").actual.gapsMm, [4.75, 2.5]);
  assert.equal(report.results.find(t => t.id === "ES-063").actual.gapMm, 300);
  assert.deepEqual(report.results.find(t => t.id === "ES-064").actual.shelfMarginsMm, [0, 5, -5]);
  assert.deepEqual(report.results.find(t => t.id === "ES-065").actual, {
    restored: { depthMm: 210, gapMm: 330 }, reapplied: { depthMm: 250, gapMm: 300 }, invalidRejected: true,
  });
  assert.deepEqual(report.results.find(t => t.id === "ES-066").actual, {
    depthMm: 250, staleRejected: true, equivalent: true, untouchedUntilConfirmation: true,
  });
  const orientation = report.results.find(t => t.id === "ES-069").actual;
  assert.deepEqual(orientation.shelf.marginsMm, [5, 5, 10]);
  assert.deepEqual(orientation.pedestal.marginsMm, [1, 1, 1]);
  assert.equal(orientation.modelUnchanged, true);
  const arm = report.results.find(t => t.id === "ES-068").actual;
  assert.deepEqual(arm.armIds, ["toy.arm.right"]);
  assert.equal(arm.meshes, 2);
  assert.ok(arm.triangles > 0);
  assert.equal(arm.poseAndScalePreserved, true);
  const project = report.results.find(t => t.id === "ES-067").actual;
  assert.ok(project.bytes > 1 && project.bytes <= 1024);
  assert.deepEqual(project.dimensionsMm, [440, 120, 253]);
  assert.equal(project.undoDepthMm, 210);
  assert.equal(project.staleRejected, true);
  assert.equal(report.results.find(t => t.id === "ES-051").actual.openSurface.open, 3);
  assert.deepEqual(report.results.find(t => t.id === "ES-053").actual.measured.map(row => row.kind),
    ["separate", "within-tolerance", "overlap"]);
  assert.deepEqual(report.results.find(t => t.id === "ES-031").actual.namedGlbGroups, ["Abajur", "Gövde", "Taban"]);
});

test("integrated benchmark checks actual reopened robot project, mesh and GLB", async () => {
  const { runEngineeringStudio } = await import("../benchmarks/run-engineering-studio.mjs");
  const report = await runEngineeringStudio();
  const result = report.results.find(row => row.id === "ES-052");
  assert.equal(result.result, "geçti", result.detail);
  const { projectBytes, glbBytes, glbTriangles, reviewedTriangles, armIds, openedAngles, redoScale } = result.actual;
  assert.ok(projectBytes > 0 && projectBytes <= 8192);
  assert.ok(glbBytes > 20);
  assert.ok(glbTriangles >= reviewedTriangles && reviewedTriangles > 0);
  assert.deepEqual(armIds, ["toy.arm.left", "toy.arm.right"]);
  assert.deepEqual(openedAngles, { "toy.arm.left": 0, "toy.arm.right": 30 });
  assert.equal(redoScale, 120);
  assert.equal(report.results.find(t => t.id === "ES-055").actual.outsideRejected, true);
  const envelope = report.results.find(t => t.id === "ES-054").actual;
  assert.deepEqual(envelope.dimensionsMm, { width: 80, height: 50, depth: 30 });
  assert.equal(envelope.rejectedDifferenceMm, 10);
});

test("ES-056 applies only the explicitly chosen side to the same revision", async () => {
  const { runEngineeringStudio } = await import("../benchmarks/run-engineering-studio.mjs");
  const report = await runEngineeringStudio();
  const actual = report.results.find(row => row.id === "ES-056").actual;
  assert.equal(actual.selectedId, "toy.arm.right");
  assert.equal(actual.rejectedStale, true);
});

test("ES-057 exports the revised three-view mockup without changing source measurements", async () => {
  const { runEngineeringStudio } = await import("../benchmarks/run-engineering-studio.mjs");
  const report = await runEngineeringStudio();
  const result = report.results.find(row => row.id === "ES-057");
  assert.equal(result.result, "geçti", result.detail);
  assert.equal(result.actual.measuredMm.width, 80);
  assert.equal(result.actual.draftMm.width, 90);
  assert.equal(result.actual.triangles, 12);
});

test("ES-058 really reopens a local file and regenerates geometry from edited dimensions", async () => {
  const { runEngineeringStudio } = await import("../benchmarks/run-engineering-studio.mjs");
  const report = await runEngineeringStudio();
  const result = report.results.find(row => row.id === "ES-058");
  assert.equal(result.result, "geçti", result.detail);
  assert.deepEqual(result.actual.reopenedMm, { width: 90.125, height: 50, depth: 30 });
  assert.equal(result.actual.rejectedVersion, true);
  assert.ok(result.actual.bytes > 0 && result.actual.bytes <= 1024);
});


test("ES-059 distinguishes level, gap, overlap and disjoint footprints using both meshes", async () => {
  const { runEngineeringStudio } = await import("../benchmarks/run-engineering-studio.mjs");
  const { result, actual, detail } = (await runEngineeringStudio()).results.find(row => row.id === "ES-059");
  assert.equal(result, "geçti", detail);
  assert.deepEqual([actual.contact.contact, actual.gap.contact, actual.intersection.contact, actual.outside.contact],
    ["level", "gap", "intersection", "outside"]);
  assert.equal(actual.gap.overhang.right, 5);
  assert.equal(actual.intersection.clearance, -2);
});


test("ES-060 reopens reviewed named part transforms and measures clearance from GLB triangles", async () => {
  const { runEngineeringStudio } = await import("../benchmarks/run-engineering-studio.mjs");
  const { result, actual, detail } = (await runEngineeringStudio()).results.find(row => row.id === "ES-060");
  assert.equal(result, "geçti", detail);
  assert.deepEqual(actual.names, ["Temsili kaide", "Temsili çevre kutusu"]);
  assert.equal(actual.gapMm, 3);
  assert.equal(actual.triangles, 24);
  assert.ok(actual.bytes > 32);
});
