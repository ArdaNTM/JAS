import { sceneFileFormats } from "../spatial/sceneFileRequest";
import RoomDeskPlacement from "./RoomDeskPlacement";
import { applyDeskPlacement, ORIGINAL_DESK, reviewDeskPlacement, undoDeskPlacement, type DeskPlacementReview, type DeskRevision, type DeskSide } from "./officeDeskRevision";
import LampCameraPathPanel from "./LampCameraPathPanel";
import { lampDesignTitle, lampRenderStyle, lampSceneKey, resolveLampPartSelection, type LampPartId, type LampSceneState } from "./lampDesign";
import { createSceneExportGate, prepareSceneExport, type SceneExportTicket } from "../spatial/sceneExportGate";
import type { reviewCreativeGlb } from "./reviewedCreativeGlb";
import ReliefWidthEditor from "./ReliefWidthEditor";
import { confirmReliefWidth, startReliefWidth, undoReliefWidth, type ReliefWidthHistory } from "./reliefWidthEdit";
import { reviewExtrusionCaps, type ExtrusionCapReport } from "./extrusionCapReview";
import { ExtrusionCapReview } from "./ExtrusionCapReviewView";
import ToyArmMotionPanel from "./ToyArmMotionPanel";
import ToyArmGlbExport from "./ToyArmGlbExport";
import { toyRobotTitle, toyRobotSceneKey, type ToyRobotSceneState } from "./toyRobotDesign";
import { reliefOutline, reliefInk, reliefProfileFromTitle, naturalReliefWidth } from "./decorativeRelief";
import { reviewHandFrames, reviewTwoHandZoom, sceneHandExample, twoHandZoomExample, type HandPreview } from "../spatial/sceneHandPreview";
import SceneCameraPreview from "./SceneCameraPreview";
import { applyCapturedSceneTurn, createSceneInputOwnership } from "../spatial/sceneInputOwnership";
import { createSceneGestureMotion } from "../spatial/sceneGestureMotion";
import type { SceneHandCursor } from "../spatial/liveSceneHand";
import { paintSceneHandCursor } from "../spatial/sceneHandCursor";
import SceneHandModelCheck from "./SceneHandModelCheck";
import { forwardRef, Fragment, lazy, Suspense, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { HologramAction } from "./hologramIntent";
import * as THREE from "three";
import { handleSceneViewKey } from "./sceneViewKeys";
import { createHologramDrawSample, DRAW_SAMPLE_MS, type DrawSample } from "./hologramDrawSample";
import HologramDrawSampleView from "./HologramDrawSampleView";
import { hologramIsStill } from "./hologramDrawPolicy";
import { createAstralFrameScheduler } from "./astralFrameScheduler";
import { sceneDrawingDensity } from "./sceneDrawingDensity";
import { CanvasHologramRenderer } from "./CanvasHologramRenderer";
import { createMotorScenePoseCache } from "./motorScenePoseCache";
import { getCylinderPose, wrapEngineCycle, type EngineStroke } from "./engineCycle";
import { reviewCreativePartMesh, type MeshReview } from "./creativeMeshReview";
import { CreativeMeshReviewResult } from "./CreativeMeshReviewResult";
import CreativePartRelationshipReview from "./CreativePartRelationshipReview";
import { creativeParts, isCreativeModel, makeCreativeScene, roomStyle, type CreativeModelId } from "./creativeScenes";
import { measureAssembledScene, type SceneExtents } from "./creativeSceneExtents";

const RoomProjectionReview = lazy(() => import("./RoomProjectionReview"));

export type VisualizationModelId = CreativeModelId
  | "procedural-object-v1"
  | "gear-v1"
  | "sphere-v1"
  | "motor-v1";

const cylinderIndices = [0, 1, 2] as const;
const bankIndices = [0, 1] as const;
const strokeColors: Record<EngineStroke, number> = {
  "Güç": 0xffb255, "Egzoz": 0xff7048, "Emme": 0x68d9ff, "Sıkıştırma": 0xb9a9ff,
};
const engineParts = [
  { id: "Krank mili", label: "Krank mili", details: "Biyellerin doğrusal itişini dönme hareketine aktarır. Sarı hat tahrik çıkışını gösterir." },
  { id: "Sol silindir grubu", label: "Sol silindir bankı", details: "Üç pistonun çevrimini ve karşı bankla eşzamanlı hareketini izle." },
  { id: "Sağ silindir grubu", label: "Sağ silindir bankı", details: "Karşılıklı pistonlar simetrik hareket eder; güç vuruşları aynı anda başlamaz." },
  { id: "Sağ turbo", label: "Turbo grubu", details: "Egzoz akışı türbini çevirir; bağlı kompresör emme havasını sıkıştırır. Oklar temsili akış yönünü gösterir." },
] as const;

type PartId = typeof engineParts[number]["id"];
type Props = {
  target: string;
  toySceneState?: ToyRobotSceneState;
  lampSceneState?: LampSceneState;
  modelId?: VisualizationModelId;
  active: boolean;
  handInputSuspended?: boolean;
  workspaceActions?: ReactNode;
  onInspect?: (part: string) => void;
};

const material = (wireframe = false) =>
  new THREE.MeshStandardMaterial({
    color: wireframe ? 0x168cff : 0x00c9e8,
    emissive: wireframe ? 0x003c91 : 0x004c68,
    emissiveIntensity: 1.4,
    metalness: 0.6,
    roughness: 0.3,
    wireframe,
  });

function makeGear() {
  const group = new THREE.Group();
  const teeth = 12;
  const shape = new THREE.Shape();

  for (let i = 0; i < teeth * 4; i++) {
    const angle = (i / (teeth * 4)) * Math.PI * 2;
    const phase = i % 4;
    const radius = phase === 0 || phase === 3 ? 0.92 : 1.15;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.28, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.2,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.025,
    bevelThickness: 0.025,
  });
  geometry.center();

  group.add(new THREE.Mesh(geometry, material()));
  const outline = new THREE.Mesh(geometry, material(true));
  outline.scale.setScalar(1.006);
  group.add(outline);

  const hub = new THREE.Mesh(
    new THREE.TorusGeometry(0.4, 0.035, 8, 48),
    material()
  );
  hub.position.z = 0.14;
  group.add(hub);
  return group;
}

function makeSphere() {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(
    new THREE.SphereGeometry(0.9, 32, 24), material()
  ));
  group.add(new THREE.Mesh(
    new THREE.SphereGeometry(0.92, 18, 12), material(true)
  ));

  for (const [x, y, z] of [
    [0, 0, 0],
    [Math.PI / 2, 0.4, 0],
    [0.7, 0.7, 0.8],
  ]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.2, 0.014, 6, 96),
      material()
    );
    ring.rotation.set(x, y, z);
    group.add(ring);
  }
  return group;
}

function makeMotor() {
  // Generic illustrative opposed-six assembly, not a manufacturer CAD file.
  const group = new THREE.Group();
  const block = new THREE.Group(); block.name = "Krank karteri";
  const blockGeo = new THREE.BoxGeometry(1.15, .82, 2.1);
  const shell = material();
  shell.transparent = true; shell.opacity = .32;
  block.add(new THREE.Mesh(blockGeo, shell), new THREE.Mesh(blockGeo, material(true)));
  group.add(block);
  const shaft = new THREE.Group(); shaft.name = "Krank mili";
  shaft.userData.spin = true;
  const shaftMesh = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, 2.6, 24), material());
  shaftMesh.rotation.x = Math.PI / 2;
  shaft.add(shaftMesh);
  const stations = [-.69, 0, .69] as const;
  const metal = (color: number, roughness = .29) =>
    new THREE.MeshStandardMaterial({ color, metalness: .8, roughness, emissive: 0x12202b, emissiveIntensity: .28 });
  shaftMesh.material.dispose();
  shaftMesh.material = metal(0x87aab7);
  for (const [index, z] of stations.entries()) {
    const web = new THREE.Mesh(new THREE.CylinderGeometry(.28, .23, .10, 32), metal(0x637e8e));
    web.rotation.x = Math.PI / 2;
    web.position.z = z;
    shaft.add(web);
    for (const bank of bankIndices) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(.082,.082,.14,20), metal(0xb8c9cd));
      pin.rotation.x = Math.PI / 2;
      pin.position.z = z;
      pin.userData.crankPin = { bank, index };
      group.add(pin);
    }
  }
  const pulley = new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,.15,36), metal(0x385d70));
  pulley.rotation.x = Math.PI / 2; pulley.position.z = 1.35; shaft.add(pulley);
  for (let r = 0; r < 3; r++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.39, .012, 8, 48), metal(0xa6bac4));
    ring.position.z = 1.31 + r * .035; shaft.add(ring);
  }
  group.add(shaft);
  const upAxis = new THREE.Vector3(0, 1, 0);
  for (const bankIndex of bankIndices) {
    const side = bankIndex === 0 ? -1 : 1;
    const bank = new THREE.Group(); bank.name = side < 0 ? "Sol silindir grubu" : "Sağ silindir grubu";
    bank.position.x = side * 1.02;
    for (const cylinder of cylinderIndices) {
      const z = stations[cylinder];
      const casing = new THREE.Mesh(new THREE.CylinderGeometry(.28,.28,.59,32,1,true),
        new THREE.MeshStandardMaterial({color:0x61b2c4, metalness:.7, roughness:.38, transparent:true, opacity:.21, depthWrite:false, side:THREE.DoubleSide}));
      casing.rotation.z = Math.PI / 2; casing.position.set(side * -.075, 0, z); bank.add(casing);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(.255,.255,.16,32), metal(0x8196a6));
      head.rotation.z = Math.PI / 2; head.position.set(side * .32, 0, z); bank.add(head);
      const piston = new THREE.Group();
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(.223,.217,.13,32), metal(0xc9d2d3, .25));
      crown.rotation.z = Math.PI / 2; piston.add(crown);
      for (const x of [-.04, -.005, .034]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(.22,.011,7,36), metal(0x3c5965));
        ring.rotation.y = Math.PI / 2; ring.position.x = x; piston.add(ring);
      }
      piston.position.z = z;
      piston.userData.piston = { bank: bankIndex, index: cylinder };
      bank.add(piston);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(.036,.053,1,16), metal(0xb3bab2));
      rod.position.z = z;
      rod.userData.rod = { bank: bankIndex, index: cylinder, upAxis };
      bank.add(rod);
      const chamber = new THREE.Mesh(new THREE.CylinderGeometry(.235,.235,.11,24), new THREE.MeshBasicMaterial({transparent:true,opacity:.2,depthWrite:false}));
      chamber.rotation.z = Math.PI / 2; chamber.position.set(side * .22,0,z);
      chamber.userData.chamber = { bank: bankIndex, index: cylinder };
      bank.add(chamber);
      for (let fin = 0; fin < 4; fin++) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(.29,.012,8,36), metal(0x416879));
        collar.rotation.y = Math.PI / 2; collar.position.set((fin-1.5)*.13,0,z); bank.add(collar);
      }
    }
    group.add(bank);
    const turbo = new THREE.Group(); turbo.name = side < 0 ? "Sol turbo" : "Sağ turbo";
    const turbine = new THREE.Mesh(new THREE.TorusGeometry(.28, .12, 12, 36), material());
    turbine.userData.hot = true; turbo.add(turbine);
    const rotor = new THREE.Group(); rotor.userData.spin = true;
    for (let blade=0; blade<9; blade++) {
      const vane = new THREE.Mesh(new THREE.BoxGeometry(.045,.18,.035), material());
      const a=blade*Math.PI*2/9; vane.position.set(Math.cos(a)*.11,Math.sin(a)*.11,.02); vane.rotation.z=a-Math.PI/2; rotor.add(vane);
    }
    turbo.add(rotor);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(.42, .34, .48), material(true));
    housing.position.z = .33; turbo.add(housing);
    turbo.position.set(side * 1.38, -.42, -.9); group.add(turbo);
  }
  // Diagrammatic flow directions; no CFD, temperature or measured torque.
  for (const side of [-1, 1]) {
    for (const [kind, color, points] of [
      ["intake", 0x5bdcff, [[side*1.94,.39,-1.15], [side*1.64,.42,-.8], [side*1.38,.33,-.36], [side*1.25,.36,.66]]],
      ["exhaust", 0xff7442, [[side*1.27,-.38,.73], [side*1.51,-.47,.06], [side*1.39,-.43,-.86], [side*1.72,-.63,-1.34]]],
    ] as const) {
      const curve = new THREE.CatmullRomCurve3(points.map(([x,y,z]) => new THREE.Vector3(x,y,z)));
      const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve,24,.027,8,false),
        new THREE.MeshBasicMaterial({color,transparent:true,opacity:.31,depthWrite:false}));
      pipe.userData.flowOverlay = true; pipe.userData.canvasPath = curve.getPoints(24); pipe.visible = false; group.add(pipe);
      for (let i=0; i<4; i++) {
        const tracer = new THREE.Mesh(new THREE.SphereGeometry(.041,10,8),new THREE.MeshBasicMaterial({color}));
        tracer.userData.flowCurve = curve;
        tracer.userData.flowOffset = i / 4;
        tracer.userData.flowBank = side === -1 ? 0 : 1;
        tracer.userData.flowKind = kind;
        tracer.visible = false; group.add(tracer);
      }
    }
  }
  const output = new THREE.ArrowHelper(new THREE.Vector3(0,0,1),new THREE.Vector3(0,0,1.43),.67,0xffd469,.18,.12);
  output.userData.flowOverlay = true; output.visible = false; group.add(output);
  return group;
}

function makeDefault() {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.82, 1), material(true)
  ));
  group.add(new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 20, 16), material()
  ));
  group.add(new THREE.Mesh(
    new THREE.TorusGeometry(1.15, 0.025, 8, 80), material()
  ));
  return group;
}

function makeModel(id: VisualizationModelId, target: string, toySceneState?: ToyRobotSceneState, reliefWidth?: number, lampSceneState?: LampSceneState, deskSide?: DeskSide) {
  if (isCreativeModel(id)) return makeCreativeScene(id, target, toySceneState, reliefWidth, lampSceneState, deskSide);
  switch (id) {
    case "gear-v1": return makeGear();
    case "sphere-v1": return makeSphere();
    case "motor-v1": return makeMotor();
    default: return makeDefault();
  }
}

const labels: Record<VisualizationModelId, string> = {
  "procedural-object-v1": "YORDAMSAL NESNE",
  "gear-v1": "DİŞLİ TAKIMI",
  "sphere-v1": "KÜRE MODELİ",
  "motor-v1": "MOTOR MONTAJI",
  "house-v1": "MİMARİ KONSEPT",
  "character-v1": "KARAKTER KONSEPTİ",
  "toy-robot-v1": "OYUNCAK ROBOT KONSEPTİ",
  "room-v1": "İÇ MEKÂN KONSEPTİ",
  "lamp-v1": "MASA LAMBASI KONSEPTİ",
  "relief-v1": "DEKORATİF RÖLYEF",
};
const formatModelUnits = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const extentLabel = ({ width, height, depth }: SceneExtents) =>
  [width, height, depth].map(value => formatModelUnits.format(value)).join(" × ");
const creativeExportNames: Record<CreativeModelId, string> = {
  "house-v1": "aura-ev.glb",
  "character-v1": "aura-karakter.glb",
  "toy-robot-v1": "aura-oyuncak-robot.glb",
  "room-v1": "aura-ic-mekan.glb",
  "lamp-v1": "aura-masa-lambasi.glb",
  "relief-v1": "aura-dekoratif-rolyef.glb",
};

export type HologramControls = {
  previewDesk: (side: DeskSide, expectedTarget: string) => "ready" | "unchanged" | "wrong-scene";
  perform: (action: HologramAction) => boolean;
  selectLampPart: (partId: LampPartId, expectedTarget: string, expectedRevision?: string) => boolean;
};

// Tests render the initial shell with Vite SSR; browser commits must invalidate before paint.
const useSceneExportCommit = import.meta.env.SSR ? useEffect : useLayoutEffect;

export default forwardRef<HologramControls, Props>(function DynamicHologram3D({
  target,
  toySceneState,
  lampSceneState,
  modelId = "procedural-object-v1",
  active,
  handInputSuspended = false,
  workspaceActions,
  onInspect,
}, ref) {
  const hostRef = useRef<HTMLDivElement>(null);
  const keyboardHelpId = useId();
  const [exploded, setExploded] = useState(false);
  const [thermal, setThermal] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [canvasPreview, setCanvasPreview] = useState(false);
  const [economyDrawing, setEconomyDrawing] = useState(false);
  const economyDrawingRef = useRef(false);
  const drawSample = useRef<{ observer: ReturnType<typeof createHologramDrawSample>; timer: number } | null>(null);
  const [sampleState, setSampleState] = useState<{ scene: string; phase: "running" | "stopped" } |
    { scene: string; phase: "result"; report: DrawSample; economy: boolean } | null>(null);
  const discardDrawSample = () => {
    const current = drawSample.current;
    if (!current) return false;
    window.clearTimeout(current.timer);
    drawSample.current = null;
    return true;
  };
  const invalidateScene = useRef<() => void>(() => {});
  const refreshDrawingDensity = useRef<() => void>(() => {});
  const [playing, setPlaying] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [speed, setSpeed] = useState(1);
  const [angle, setAngle] = useState(0);
  const [selected, setSelected] = useState<PartId>("Krank mili");
  const [creativeSelection, setCreativeSelection] = useState("");
  const [exporting, setExporting] = useState<{ format: "glb" | "stl"; ticket: SceneExportTicket } | null>(null);
  const [cancelledExport, setCancelledExport] = useState(false);
  const cancelExportButton = useRef<HTMLButtonElement>(null);
  const returnToGlb = useRef<HTMLButtonElement>(null);
  const returnToStl = useRef<HTMLButtonElement>(null);
  const restoreExportFocus = useRef<"glb" | "stl" | null>(null);
  const [exportGate] = useState(createSceneExportGate);
  const [preparedGlb, setPreparedGlb] = useState<{ ticket: SceneExportTicket; data: ArrayBuffer; mime: string;
    filename: string; review: ReturnType<typeof reviewCreativeGlb> } | null>(null);
  const [exportError, setExportError] = useState<"glb" | "stl" | null>(null);
  const creative = isCreativeModel(modelId) ? modelId : undefined;
  const relief = creative === "relief-v1" ? reliefProfileFromTitle(target) : null;
  const reliefBase = useMemo(() => startReliefWidth(naturalReliefWidth(reliefProfileFromTitle(target))), [target]);
  const [reliefEdit, setReliefEdit] = useState<{ target: string; history: ReliefWidthHistory } | null>(null);
  const reliefHistory = reliefEdit?.target === target ? reliefEdit.history : reliefBase;
  const reliefWidth = relief && reliefHistory !== reliefBase ? reliefHistory.current : undefined;
  useEffect(() => { setReliefEdit(null); }, [active, target, modelId]);
  const designParts = creative ? creativeParts[creative] : [];
  const designPart = designParts.find(part => part.id === creativeSelection) ?? designParts[0];
  const [flow, setFlow] = useState(false);
  const crankRef = useRef(0);
  const [handModeFor, setHandModeFor] = useState<string | null>(null);
  const [deskEdit, setDeskEdit] = useState<{ target: string; revision: DeskRevision } | null>(null);
  const office = creative === "room-v1" && roomStyle(target).layout === "office";
  // Two openings of an identically named office must never share a proposal base.
  const deskBase = useMemo<DeskRevision>(() => ({ ...ORIGINAL_DESK }), [active, modelId, target]);
  const deskRevision = office && deskEdit?.target === target ? deskEdit.revision : deskBase;
  const deskRequestCounter = useRef(0);
  const [deskRequest, setDeskRequest] = useState<{ proposal: DeskPlacementReview | null; id: number } | null>(null);
  const currentDeskRequest = deskRequest?.proposal?.base === deskRevision ? deskRequest : null;
  useSceneExportCommit(() => { setDeskEdit(null); setDeskRequest(null); }, [active, target, modelId]);
  const deskScope = useRef<{ target: string; revision: DeskRevision; requestId: number | null } | null>(null);
  useSceneExportCommit(() => {
    deskScope.current = active && office ? { target, revision: deskRevision, requestId: deskRequest?.id ?? null } : null;
    return () => { deskScope.current = null; };
  }, [active, office, target, deskRevision, deskRequest?.id]);
  const sceneKey = toySceneState && modelId === toySceneState.modelId
    ? modelId + ":design:" + toyRobotSceneKey(toySceneState)
    : lampSceneState && modelId === lampSceneState.modelId
    ? modelId + ":design:" + lampSceneKey(lampSceneState)
    : modelId + ":target:" + target + (reliefWidth === undefined ? "" : ":width:" + reliefWidth) + (office ? ":desk:" + deskRevision.side : "");
  const exportScene = active && creative ? sceneKey : null;
  useSceneExportCommit(() => {
    exportGate.select(exportScene);
    setExporting(null); setPreparedGlb(null); setExportError(null); setCancelledExport(false);
    restoreExportFocus.current = null;
    return () => exportGate.select(null);
  }, [exportGate, exportScene]);
  useSceneExportCommit(() => {
    const format = restoreExportFocus.current;
    if (format && !exporting && cancelledExport) {
      restoreExportFocus.current = null;
      (format === "stl" ? returnToStl : returnToGlb).current?.focus();
    }
  }, [exporting, cancelledExport, exportScene]);
  const visibleGlb = preparedGlb?.ticket.scene === exportScene ? preparedGlb : null;
  const sceneHeading = toySceneState && modelId === toySceneState.modelId
    ? toyRobotTitle(toySceneState.design)
    : lampSceneState && modelId === lampSceneState.modelId ? lampDesignTitle(lampSceneState.design) : target;
  const visibleSample = sampleState?.scene === sceneKey ? sampleState : null;
  useEffect(() => { setSampleState(null); }, [sceneKey, active]);
  function startDrawSample() {
    if (!active || unavailable || document.hidden || !hostRef.current?.querySelector("canvas") || drawSample.current) return;
    const began = performance.now();
    const observer = createHologramDrawSample(began, () => performance.now());
    const economy = economyDrawingRef.current;
    function finish() {
      if (drawSample.current?.observer !== observer) return;
      if (document.hidden) {
        discardDrawSample();
        setSampleState({ scene: sceneKey, phase: "stopped" });
        return;
      }
      const now = performance.now();
      const report = observer.finish(now);
      if (!report) {
        drawSample.current.timer = window.setTimeout(finish, Math.max(1, Math.ceil(began + DRAW_SAMPLE_MS - now)));
        return;
      }
      drawSample.current = null;
      setSampleState({ scene: sceneKey, phase: "result", report, economy });
    }
    drawSample.current = { observer, timer: window.setTimeout(finish, DRAW_SAMPLE_MS) };
    setSampleState({ scene: sceneKey, phase: "running" });
  }
  const [roomProjectionScope, setRoomProjectionScope] = useState<string | null>(null);
  useEffect(() => { setRoomProjectionScope(null); }, [sceneKey, active]);
  const [focusedScene, setFocusedScene] = useState<string | null>(null);
  const sceneFocused = active && !unavailable && focusedScene === sceneKey;
  useEffect(() => { setFocusedScene(null); }, [sceneKey]);
  const [dimensions, setDimensions] = useState<{
    scene: string;
    extents: ReturnType<typeof measureAssembledScene>;
  } | null>(null);
  const sceneDimensions = dimensions?.scene === sceneKey ? dimensions.extents : null;
  const partDimensions = designPart && sceneDimensions?.parts.get(designPart.id);
  const meshReviewModel = useRef<{ scene: string; model: THREE.Object3D } | null>(null);
  const [meshReview, setMeshReview] = useState<{ scene: string; part: string; review: MeshReview } | null>(null);
  useEffect(() => { setMeshReview(null); }, [sceneKey, designPart?.id, active]);
  const [capReview, setCapReview] = useState<{ scene: string; part: string; report: ExtrusionCapReport | null } | null>(null);
  useEffect(() => { setCapReview(null); }, [sceneKey, designPart?.id, active]);
  const runCapReview = () => {
    const current = meshReviewModel.current;
    if (!active || !current || current.scene !== sceneKey || !designPart || !relief || unavailable) return;
    const part = current.model.children.find(child => child.name === designPart.id);
    setCapReview({ scene: sceneKey, part: designPart.id, report: reviewExtrusionCaps(part) });
  };
  const runMeshReview = () => {
    const current = meshReviewModel.current;
    if (!active || !designPart || !current || current.scene !== sceneKey) return;
    setMeshReview({ scene: sceneKey, part: designPart.id, review: reviewCreativePartMesh(current.model, designPart.id) });
  };

  const handMode = active && !unavailable && handModeFor === sceneKey;
  const [controlsScene, setControlsScene] = useState<string | null>(null);
  const showCameraControls = active && !unavailable && controlsScene === sceneKey;
  // A new scene starts with the simulated input disabled.
  useEffect(() => { setHandModeFor(null); }, [sceneKey]);
  const [handStatus, setHandStatus] = useState<{ scene: string; text: string } | null>(null);
  const handCursorRef = useRef<HTMLSpanElement>(null);
  function paintHandCursor(cursor: SceneHandCursor | null) {
    paintSceneHandCursor(handCursorRef.current, cursor);
  }
  const handSuspended = useRef(handInputSuspended);
  const updateHandSuspension = useRef<(suspended: boolean) => void>(() => {});
  useSceneExportCommit(() => {
    handSuspended.current = handInputSuspended;
    updateHandSuspension.current(handInputSuspended);
  }, [handInputSuspended]);
  const handInputEpoch = useRef<() => object | null>(() => null);
  const queueLiveHand = useRef<(preview: HandPreview) => void>(() => {});
  const resetLiveHand = useRef<() => void>(() => {});
  const zoomLiveHand = useRef<(delta: number) => void>(() => {});
  const applyHandPreview = useRef<(preview: HandPreview) => boolean>(() => false);
  const applySceneTurn = useRef<(delta: number) => boolean>(() => false);
  const applySceneOrbit = useRef<(yaw: number, pitch: number) => boolean>(() => false);
  const applySceneZoom = useRef<(delta: number) => boolean>(() => false);
  const cameraReset = useRef<() => void>(() => {});
  const pauseAtDisplayedPose = () => {
    modes.current.playing = false;
    seek(crankRef.current);
    setPlaying(false);
  };
  const selectedPart = engineParts.find(part => part.id === selected)!;
  function saveDesignCopy(data: ArrayBuffer, mime: string, filename: string) {
    const url = URL.createObjectURL(new Blob([data], { type: mime }));
    const anchor = document.createElement("a");
    try {
      anchor.href = url; anchor.download = filename;
      document.body.append(anchor); anchor.click();
    } finally {
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
  }
  function savePreparedGlb() {
    if (!visibleGlb || !exportGate.take(visibleGlb.ticket)) return;
    setPreparedGlb(null);
    try { saveDesignCopy(visibleGlb.data, visibleGlb.mime, visibleGlb.filename); }
    catch { setExportError("glb"); }
  }
  const lampIsSeparated = creative === "lamp-v1" && lampRenderStyle(target, lampSceneState).separated;
  const canExportStl = creative !== undefined && sceneFileFormats(creative, lampIsSeparated).includes("STL");
  function cancelDesignExport() {
    if (!exporting || !exportGate.cancel(exporting.ticket)) return;
    if (document.activeElement === cancelExportButton.current) restoreExportFocus.current = exporting.format;
    setExporting(null); setPreparedGlb(null); setExportError(null); setCancelledExport(true);
  }
  const downloadDesign = async (format: "glb" | "stl" = "glb") => {
    if (!creative || !exportScene || (format === "stl" && !canExportStl)) return;
    const ticket = exportGate.begin(exportScene);
    if (!ticket) return;
    setExporting({ format, ticket }); setPreparedGlb(null); setExportError(null); setCancelledExport(false);
    const stl = format === "stl";
    const loadEncoder = async () => {
      const makeScene = () => makeCreativeScene(creative, target, toySceneState, reliefWidth, lampSceneState, deskRevision.side);
      if (stl) {
        const { exportCreativeStl, STL_MEDIA_TYPE } = await import("./creativeStl");
        return async () => ({ data: await exportCreativeStl(makeScene()), mime: STL_MEDIA_TYPE });
      }
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      return async () => ({ data: await exportCreativeGlb(makeScene()), mime: GLB_MEDIA_TYPE });
    };
    await prepareSceneExport(exportGate, ticket, loadEncoder,
      stl ? undefined : async () => (await import("./reviewedCreativeGlb")).reviewCreativeGlb,
      ({ data, mime }, review) => {
        if (stl) {
          if (!exportGate.take(ticket)) return;
          try { saveDesignCopy(data, mime, "aura-masa-lambasi-model-birimi.stl"); }
          catch { setExportError("stl"); }
        } else if (review) {
          setPreparedGlb({ ticket, data, mime, filename: creativeExportNames[creative], review });
        }
        setExporting(null);
      },
      () => { setExportError(format); setExporting(null); });
  };
  const seek = (value: number) => {
    crankRef.current = wrapEngineCycle(value);
    setAngle(Math.round(crankRef.current) % 720);
    invalidateScene.current();
  };
  const hotspotRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const modes = useRef({ exploded, thermal, wireframe, playing, speed, selected, flow, creativePartId: designPart?.id });
  modes.current = { exploded, thermal, wireframe, playing, speed, selected, flow, creativePartId: designPart?.id };
  useEffect(() => { invalidateScene.current(); }, [exploded, thermal, wireframe, playing, speed, selected, flow, designPart?.id]);
  useImperativeHandle(ref, () => ({
    previewDesk(side, expectedTarget) {
      const scope = deskScope.current;
      if (!scope || scope.target !== expectedTarget || scope.revision !== deskRevision) return "wrong-scene";
      const proposal = reviewDeskPlacement(scope.revision, side);
      setDeskRequest({ proposal, id: ++deskRequestCounter.current });
      return proposal ? "ready" : "unchanged";
    },
    selectLampPart(partId, expectedTarget, expectedRevision) {
      if (lampSceneState && lampSceneKey(lampSceneState) !== expectedRevision) return false;
      const label = resolveLampPartSelection(active, modelId, target, partId, expectedTarget);
      if (!label || !designParts.some(part => part.id === label)) return false;
      setCreativeSelection(label);
      return true;
    },
    perform(action) {
      if (!active || unavailable || !hostRef.current?.querySelector("canvas")) return false;
      switch (action) {
        case "split": setExploded(true); break;
        case "assemble": setExploded(false); break;
        case "reset": cameraReset.current(); break;
        case "zoom-in": return applySceneZoom.current(-0.7);
        case "zoom-out": return applySceneZoom.current(0.7);
        case "rotate-left": return applySceneTurn.current(-Math.PI / 6);
        case "rotate-right": return applySceneTurn.current(Math.PI / 6);
        case "pause-animation": if (modelId !== "motor-v1") return false; pauseAtDisplayedPose(); break;
        case "resume-animation": if (modelId !== "motor-v1") return false; setPlaying(true); break;
        case "show-flow":
          if (modelId !== "motor-v1") return false;
          setExploded(false);
          setFlow(true);
          break;
        case "hide-flow": if (modelId !== "motor-v1") return false; setFlow(false); break;
      }
      return true;
    },
  }));


  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    const input = createSceneInputOwnership();
    input.setHandSuspended(handSuspended.current);
    input.setWindowFocused(document.hasFocus());

    const scene = new THREE.Scene();
    scene.background = null;

    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const initialDepth = modelId === "motor-v1" ? 8.1 : creative ? 8.5 : 5.2;
    camera.position.set(0, 0.3, initialDepth);
    camera.lookAt(0, 0, 0);

    let renderer: THREE.WebGLRenderer | CanvasHologramRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } catch {
      try { renderer = new CanvasHologramRenderer(); }
      catch { setUnavailable(true); setCanvasPreview(false); return; }
    }
    const canvasMode = renderer instanceof CanvasHologramRenderer;
    setCanvasPreview(canvasMode);
    setUnavailable(false);
    renderer.domElement.style.cssText =
      "display:block;width:100%;height:100%;cursor:grab;touch-action:none";
    host.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0x7ddfff, 1.8));
    const keyLight = new THREE.PointLight(0x00dfff, 35);
    keyLight.position.set(3, 3, 4);
    scene.add(keyLight);
    const blueLight = new THREE.PointLight(0x1677ff, 22);
    blueLight.position.set(-3, -1, -2);
    scene.add(blueLight);

    const grid = new THREE.GridHelper(8, 32, 0x006e8a, 0x073044);
    grid.position.y = -1.5;
    scene.add(grid);

    const model = makeModel(modelId, target, toySceneState, reliefWidth, lampSceneState, deskRevision.side);
    scene.add(model);
    if (creative) {
      meshReviewModel.current = { scene: sceneKey, model };
      const extents = measureAssembledScene(model, creativeParts[creative].map(part => part.id));
      setDimensions({ scene: sceneKey, extents });
    }
    model.rotation.set(.16,-.45,0);
    const anchors = modelId === "motor-v1" ? engineParts : creative ? creativeParts[creative] : [];
    const engineSelection = new Map<string, string>();
    for (const part of anchors) engineSelection.set(part.id, part.id);
    engineSelection.set("Sol turbo", "Sağ turbo");
    const selectionOf = (object: THREE.Object3D) => {
      for (let node: THREE.Object3D | null = object; node && node !== model; node = node.parent) {
        const part = engineSelection.get(node.name);
        if (part) return part;
      }
    };
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    cameraReset.current = () => {
      resetLiveHand.current();
      model.rotation.set(.16,-.45,0);
      camera.position.z = initialDepth;
      camera.lookAt(0, 0, 0);
      invalidateScene.current();
    };
    const projected = new THREE.Vector3();
    const offset = new THREE.Vector3();
    const targetColor = new THREE.Color();
    const linkDirection = new THREE.Vector3();
    const selectedTint = new THREE.Color(0x9fe5ff);
    const parts = model.children.filter(part => !part.userData.flowCurve && !part.userData.flowOverlay && !part.userData.crankPin).map((part, index) => ({
      part, base: part.position.clone(),
      direction: part.userData.explodeDirection
        ? new THREE.Vector3().fromArray(part.userData.explodeDirection).normalize()
        : part.position.lengthSq() > .01 ? part.position.clone().normalize() : new THREE.Vector3(0, 0, index % 2 ? 1 : -1),
    }));
    model.traverse(object => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
        object.userData.originalColor = object.material.color.clone();
        object.userData.originalWire = object.material.wireframe;
        object.userData.inspectGroup = selectionOf(object.parent ?? object);
        if ((canvasMode || !object.material.wireframe) && !object.userData.flowCurve) {
          const edges = new THREE.LineSegments(new THREE.EdgesGeometry(object.geometry,35), new THREE.LineBasicMaterial({color:0x8bf8ff, transparent:true, opacity:.30}));
          if (creative) object.userData.creativeEdges = edges;
          object.add(edges);
        }
      }
    });

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.012, 6, 120),
      new THREE.MeshBasicMaterial({ color: 0x00cce8 })
    );
    scene.add(halo);

    let appliedDensity = 0, lastWidth = 0, lastHeight = 0;
    const resize = () => {
      if (disposed) return;
      const density = sceneDrawingDensity(window.devicePixelRatio, economyDrawingRef.current, canvasMode);
      const width = Math.max(host.clientWidth, 1);
      const height = Math.max(host.clientHeight, 1);
      if (width === lastWidth && height === lastHeight && density === appliedDensity) return;
      if (discardDrawSample()) setSampleState({ scene: sceneKey, phase: "stopped" });
      lastWidth = width;
      lastHeight = height;
      if (density !== appliedDensity) {
        renderer.setPixelRatio(density);
        appliedDensity = density;
      }
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.zoom = modelId === "motor-v1" || creative ? Math.min(1, camera.aspect / .92) : 1;
      camera.updateProjectionMatrix();
      invalidateScene.current();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(host);
    refreshDrawingDensity.current = resize;
    resize();

    const canvas = renderer.domElement;
    const down = (event: PointerEvent) => {
      if (disposed || !active || document.hidden || !input.begin(event, id => canvas.setPointerCapture(id))) return;
      resetLiveHand.current();
      paintHandCursor(null);
      canvas.style.cursor = "grabbing";
      invalidateScene.current();
    };
    const move = (event: PointerEvent) => {
      const delta = input.move(event);
      if (!delta) return;
      const moved = applyCapturedSceneTurn(model.rotation, delta);
      if (event.pointerType === "mouse" && moved) drawSample.current?.observer.acceptMouse(performance.now());
      invalidateScene.current();
    };
    const pickPart = (x: number, y: number) => {
      if (!(modelId === "motor-v1" || creative)) return;
      model.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      pointer.set(x * 2 - 1, 1 - y * 2);
      raycaster.setFromCamera(pointer, camera);
      for (const hit of raycaster.intersectObject(model, true)) {
        if (!(hit.object instanceof THREE.Mesh) || !hit.object.visible) continue;
        const part = selectionOf(hit.object);
        if (!part) continue;
        if (creative) setCreativeSelection(part);
        else {
          const found = engineParts.find(candidate => candidate.id === part);
          if (found) setSelected(found.id);
        }
        break;
      }
    };
    const rotateHand = (preview: HandPreview) => {
      if (preview.selection) pickPart(preview.selection.x, preview.selection.y);
      model.rotation.y += preview.yaw;
      model.rotation.x = THREE.MathUtils.clamp(model.rotation.x + preview.pitch, -Math.PI * 0.48, Math.PI * 0.48);
    };
    const handMotion = createSceneGestureMotion(rotateHand, (reason, at) => drawSample.current?.observer.discardHand(reason, at));
    const clearHandMotion = handMotion.reset;
    resetLiveHand.current = clearHandMotion;
    updateHandSuspension.current = suspended => {
      if (!input.setHandSuspended(suspended)) return;
      clearHandMotion();
      paintHandCursor(null);
    };
    const handMayMove = () => !disposed && active && !document.hidden && input.acceptsHand();
    handInputEpoch.current = () => handMayMove() ? input.handEpoch() : null;
    queueLiveHand.current = preview => {
      if (!handMayMove()) { clearHandMotion(); return; }
      const acceptedAt = performance.now();
      if (!handMotion.pending()) drawSample.current?.observer.discardHand();
      if (handMotion.observe(preview, acceptedAt)) {
        if (!preview.selection && !preview.lost && Number.isFinite(preview.yaw)
            && Number.isFinite(preview.pitch) && (preview.yaw || preview.pitch)) {
          drawSample.current?.observer.acceptHand(acceptedAt);
        }
        invalidateScene.current();
      } else if (preview.selection) invalidateScene.current();
    };
    zoomLiveHand.current = delta => {
      if (handMayMove()) applySceneZoom.current(delta);
    };
    // Keep the synthetic example separate from the live interpolation.
    applyHandPreview.current = preview => {
      if (disposed || !active) return false;
      clearHandMotion();
      rotateHand(preview);
      if (preview.yaw || preview.pitch) invalidateScene.current();
      return true;
    };
    const up = (event: PointerEvent) => {
      const end = input.end(event, event.type === "pointerup");
      if (!end) return;
      if (event.type !== "pointerup") drawSample.current?.observer.discardMouse();
      if (end.pick) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width && rect.height) pickPart((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
      }
      canvas.style.cursor = "grab";
      invalidateScene.current();
    };
    applySceneOrbit.current = (yaw, pitch) => {
      if (disposed || !active) return false;
      model.rotation.y = (model.rotation.y + yaw) % (2 * Math.PI);
      model.rotation.x = THREE.MathUtils.clamp(model.rotation.x + pitch, -Math.PI * 0.48, Math.PI * 0.48);
      invalidateScene.current();
      return true;
    };
    applySceneTurn.current = delta => applySceneOrbit.current(delta, 0);
    applySceneZoom.current = delta => {
      if (disposed || !active) return false;
      camera.position.z = THREE.MathUtils.clamp(
        camera.position.z + delta, 3, 25
      );
      camera.updateProjectionMatrix();
      invalidateScene.current();
      return true;
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      applySceneZoom.current(event.deltaY * 0.003);
    };

    const cancelPointer = () => {
      drawSample.current?.observer.discardMouse();
      const id = input.cancel();
      if (id === null) return;
      try { if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id); } catch { /* The canvas may be gone. */ }
      canvas.style.cursor = "grab";
      invalidateScene.current();
    };

    const onWindowBlur = () => {
      if (input.setWindowFocused(false)) {
        clearHandMotion();
        paintHandCursor(null);
      }
      cancelPointer();
    };
    const onWindowFocus = () => { input.setWindowFocused(true); };
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("focus", onWindowFocus);
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("lostpointercapture", up);
    canvas.addEventListener("wheel", wheel, { passive: false });

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let last: number | null = null;
    let lastVisual: ReturnType<typeof readAppearance> | null = null;
    let transitionUntil = 0;
    let transitioning = false;
    function readAppearance() {
      const { exploded, thermal, wireframe, selected, flow, creativePartId } = modes.current;
      return { exploded, thermal, wireframe, selected, flow, creativePartId };
    }
    let motion = 0;
    let lastTelemetry = 0;
    const motorPoses = modelId === "motor-v1" ? createMotorScenePoseCache() : null;
    const animate = (now: number) => {
      const handMeasurement = drawSample.current?.observer;
      const yawBefore = model.rotation.y, pitchBefore = model.rotation.x;
      handMotion.advance(performance.now());
      const handMoved = yawBefore !== model.rotation.y || pitchBefore !== model.rotation.x;
      if (!handMoved && !handMotion.pending()) handMeasurement?.discardHand();
      const dt = last === null ? 0 : Math.max(0, Math.min(.05, (now - last) / 1000));
      last = now;
      const mode = modes.current;
      const appearance = readAppearance();
      if (lastVisual !== null && Object.keys(appearance).some(key => {
        const name = key as keyof typeof appearance;
        return appearance[name] !== lastVisual?.[name];
      })) transitionUntil = now + 480;
      lastVisual = appearance;
      transitioning = !reduced.matches && now < transitionUntil;
      if (!reduced.matches && (!creative || transitioning)) motion += dt;
      if (modelId === "motor-v1" && active && mode.playing) {
        crankRef.current = wrapEngineCycle(crankRef.current + dt * 85 * mode.speed);
        if (now - lastTelemetry > 90) {
          setAngle(Math.round(crankRef.current) % 720);
          lastTelemetry = now;
        }
      } else if (modelId !== "motor-v1" && !creative && !input.dragging() && !reduced.matches) {
        model.rotation.y += dt * (active ? .24 : .06);
      }
      const degrees = crankRef.current;
      const poses = motorPoses?.(degrees);
      const showFlow = mode.flow && !mode.exploded;
      // Finish the final render at exact coordinates/colors before stopping the loop.
      const blend = transitioning ? 1 - Math.exp(-dt * 7) : 1;
      for (const {part, base, direction} of parts) {
        part.position.lerp(offset.copy(base).addScaledVector(direction, mode.exploded ? .85 : 0), blend);
      }
      model.traverse(object => {
        if (object.userData.spin) {
          object.rotation.z = degrees * Math.PI / (object.name === "Krank mili" ? 180 : 30);
        }
        if (poses && object.userData.crankPin) {
          const {bank, index} = object.userData.crankPin;
          const pose = poses[bank][index];
          object.position.x = pose.pinX;
          object.position.y = pose.pinY;
          object.visible = !mode.exploded;
        }
        if (poses && object.userData.piston) {
          const {bank, index} = object.userData.piston;
          object.position.x = poses[bank][index].pistonX - (bank === 0 ? -1.02 : 1.02);
        }
        if (poses && object.userData.rod) {
          const {bank, index, upAxis} = object.userData.rod;
          const pose = poses[bank][index];
          const origin = bank === 0 ? -1.02 : 1.02;
          object.position.x = (pose.pinX + pose.pistonX) / 2 - origin;
          object.position.y = pose.pinY / 2;
          linkDirection.set(pose.pistonX - pose.pinX, -pose.pinY, 0);
          object.scale.y = linkDirection.length();
          object.quaternion.setFromUnitVectors(upAxis, linkDirection.normalize());
        }
        if (object.userData.flowOverlay) object.visible = showFlow;
        if (poses && object.userData.flowCurve) {
          const isIntake = object.userData.flowKind === "intake";
          object.visible = showFlow && poses[object.userData.flowBank].some(pose =>
            pose.stroke === (isIntake ? "Emme" : "Egzoz"));
          object.userData.flowCurve.getPointAt((degrees / 180 + object.userData.flowOffset) % 1, object.position);
        }
        if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
        const mat = object.material;
        mat.wireframe = mode.wireframe || Boolean(object.userData.originalWire);
        targetColor.copy(object.userData.originalColor);
        if (mode.thermal && modelId === "motor-v1" && object.userData.hot) targetColor.setHex(0xff6233);
        const pistonInfo = object.parent?.userData.piston;
        if (poses && pistonInfo && showFlow) targetColor.setHex(strokeColors[poses[pistonInfo.bank][pistonInfo.index].stroke]);
        if (object.userData.inspectGroup === mode.selected) targetColor.lerp(selectedTint,.19);
        if (object.userData.creativeEdges) {
          const picked = object.userData.inspectGroup === mode.creativePartId;
          object.userData.creativeEdges.material.opacity = picked ? .56 : .14;
        }
        mat.color.lerp(targetColor,blend);
      });
      halo.rotation.z = motion*.06;
      renderer.render(scene, camera);
      if (handMoved && handMeasurement) handMeasurement.drawHand(performance.now());
      handMeasurement?.drawMouse(performance.now());
      for (const {id} of anchors) {
        const button=hotspotRefs.current[id]; const part=model.getObjectByName(id);
        if (!button || !part) continue;
        part.getWorldPosition(projected).project(camera);
        button.style.left = ((projected.x+1)*50) + "%";
        button.style.top = ((1-projected.y)*50) + "%";
        button.style.visibility = Math.abs(projected.x)<.88 && Math.abs(projected.y)<.86 && projected.z > -1 && projected.z < 1 ? "visible" : "hidden";
      }
    };
    const drawKind = modelId === "motor-v1" ? "motor" : creative ? "editable" : "ambient";
    const isStill = () => !handMotion.pending() && hologramIsStill(drawKind, transitioning, active && modes.current.playing, input.dragging(), reduced.matches);
    const frames = createAstralFrameScheduler({
      request: callback => window.requestAnimationFrame(callback),
      cancel: token => window.cancelAnimationFrame(token),
      hidden: () => document.hidden,
      staticFrame: isStill,
    }, now => {
      const measurement = drawSample.current?.observer;
      if (measurement) measurement.draw(() => animate(now));
      else animate(now);
      if (isStill()) last = null;
    });
    const onVisibilityChange = () => {
      if (document.hidden) { cancelPointer(); handMotion.reset(); paintHandCursor(null); }
      if (document.hidden && discardDrawSample()) setSampleState({ scene: sceneKey, phase: "stopped" });
      last = null; // No elapsed hidden time is applied to scene rotation or the crank.
      frames.visibilityChanged();
    };
    const onMotionChange = () => frames.invalidate();
    invalidateScene.current = frames.invalidate;
    document.addEventListener("visibilitychange", onVisibilityChange);
    reduced.addEventListener("change", onMotionChange);
    frames.invalidate();

    return () => {
      disposed = true;
      if (meshReviewModel.current?.model === model) meshReviewModel.current = null;
      frames.dispose();
      discardDrawSample();
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("focus", onWindowFocus);
      cancelPointer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reduced.removeEventListener("change", onMotionChange);
      invalidateScene.current = () => {};
      observer.disconnect();
      cameraReset.current = () => {};
      refreshDrawingDensity.current = () => {};
      handMotion.reset();
      handInputEpoch.current = () => null;
      updateHandSuspension.current = () => {};
      paintHandCursor(null);
      queueLiveHand.current = () => {};
      zoomLiveHand.current = () => {};
      resetLiveHand.current = () => {};
      applyHandPreview.current = () => false;
      applySceneZoom.current = () => false;
      applySceneTurn.current = () => false;
      applySceneOrbit.current = () => false;
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("lostpointercapture", up);
      canvas.removeEventListener("wheel", wheel);

      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry) geometries.add(mesh.geometry);
        if (mesh.material) {
          const items = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          items.forEach(item => materials.add(item));
        }
      });
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      renderer.dispose();
      canvas.remove();
    };
  }, [modelId, active, target, creative, toySceneState, sceneKey, reliefWidth, lampSceneState, deskRevision.side]);

  return (
    <div className="astral-hologram" data-scene-focus={sceneFocused}>
      <header className="astral-scene-heading">
        <div>
          <span className="astral-scene-kicker">3B Çalışma Alanı / {labels[modelId]}</span>
          <h2>{sceneHeading}</h2>
          <p>Fareyle sürükle, tekerlekle yakınlaştır veya aşağıdaki düğmeleri kullan.</p>
        </div>
        <div className="astral-workspace-heading-actions">
          <span className="astral-scene-badge">{unavailable ? "Çizim kullanılamıyor" : canvasPreview ? "Tel kafes önizleme" : "Yerel sahne"}</span>
          {workspaceActions && <div className="astral-workspace-actions" role="group" aria-label="Çalışma alanı işlemleri">
            {workspaceActions}
          </div>}
        </div>
      </header>
      <div className={showCameraControls ? "astral-scene-layout astral-scene-layout-with-camera" : "astral-scene-layout"}>
      <div className="astral-scene-primary">
      {active && !unavailable && <div className="astral-scene-toolbar" role="group" aria-label="3B görünüm kontrolleri">
        <button type="button" className="astral-pill" aria-pressed={sceneFocused}
          onClick={() => setFocusedScene(sceneFocused ? null : sceneKey)}>Sahneye odaklan</button>
        <button type="button" className="astral-pill" aria-pressed={economyDrawing}
          title="Yalnız 3B çizimin piksel yoğunluğunu sınırlar; model ve kamera değişmez."
          onClick={() => {
            if (discardDrawSample()) setSampleState({ scene: sceneKey, phase: "stopped" });
            economyDrawingRef.current = !economyDrawingRef.current;
            setEconomyDrawing(economyDrawingRef.current);
            refreshDrawingDensity.current();
          }}>Hafif çizim</button>
        <button type="button" className="astral-pill" aria-expanded={showCameraControls}
          aria-controls={showCameraControls ? "aura-scene-camera-controls" : undefined}
          onClick={() => setControlsScene(showCameraControls ? null : sceneKey)}>{showCameraControls ? "Kamera panelini kapat" : "Kamera ve el kontrolü"}</button>
        <button type="button" className="astral-pill" aria-pressed={handMode} onClick={() => {
          setHandModeFor(handMode ? null : sceneKey); setHandStatus(null);
        }}>{handMode ? "El hareketi örneğini kapat" : "El hareketi örneğini aç"}</button>
        <button type="button" className="astral-pill" onClick={() => applySceneZoom.current(-0.7)}>Yakınlaştır</button>
        <button type="button" className="astral-pill" onClick={() => applySceneZoom.current(0.7)}>Uzaklaştır</button>
        <button type="button" className="astral-pill" onClick={() => applySceneTurn.current(-Math.PI / 6)}>Sola döndür</button>
        <button type="button" className="astral-pill" onClick={() => applySceneTurn.current(Math.PI / 6)}>Sağa döndür</button>
        {handMode && <>
          <span>Kameradan bağımsız · Yalnızca örnek hareket</span>
          {[false, true].map(lost => <button key={String(lost)} type="button" className="astral-pill" onClick={() => {
            const preview = reviewHandFrames(sceneHandExample(lost), handMode);
            const applied = applyHandPreview.current(preview);
            setHandStatus({ scene: sceneKey, text: !applied ? "3B sahne hazır değil."
              : preview.lost ? "Örnek takip kesildi; sonraki hareket yok sayıldı."
              : "Örnek tutma ve döndürme açık sahneye uygulandı." });
          }}>{lost ? "Takip kaybı örneği" : "Tut ve döndür örneği"}</button>)}
          <button type="button" className="astral-pill" onClick={() => {
            const preview = reviewTwoHandZoom(twoHandZoomExample(false), handMode);
            const applied = applySceneZoom.current(-preview.zoom);
            setHandStatus({ scene: sceneKey, text: applied && preview.zoom
              ? "İki el örneğiyle sahne yakınlaştırıldı." : "Yakınlaştırma uygulanmadı." });
          }}>İki elle yakınlaştırma örneği</button>
          {handStatus?.scene === sceneKey && <p role="status">{handStatus.text}</p>}
        </>}
      </div>}
      <div className={modelId === "motor-v1" || creative ? "astral-engine-workbench" : ""}>
        <div className="astral-hologram-viewport">
          <div ref={hostRef} className="astral-hologram-host" role="region"
            aria-label={`Etkileşimli 3B model: ${labels[modelId]}`}
            aria-describedby={active && !unavailable ? keyboardHelpId : undefined}
            tabIndex={active && !unavailable ? 0 : undefined}
            onKeyDown={event => {
              if (event.currentTarget !== event.target || !active || unavailable || document.hidden
                  || !hostRef.current?.querySelector("canvas")) return;
              if (handleSceneViewKey(event.nativeEvent, {
                orbit: applySceneOrbit.current,
                zoom: applySceneZoom.current,
                reset: () => { cameraReset.current(); return true; },
              })) event.preventDefault();
            }} />
          {active && !unavailable && <p id={keyboardHelpId} className="sr-only">
            Model odaktayken yön tuşlarıyla döndür, artı veya eksiyle yakınlaştır ya da uzaklaştır,
            Home tuşuyla başlangıç görünümüne dön. Tab tuşuyla modelden çık.
          </p>}
          <span ref={handCursorRef} key={sceneKey} className="astral-hand-cursor" aria-hidden="true" hidden>
            <span className="astral-hand-cursor-dot" />
          </span>
          {!unavailable && modelId === "motor-v1" && engineParts.map(part =>
            <button key={part.id} ref={node => { hotspotRefs.current[part.id] = node; }}
              type="button" className="astral-pill astral-hotspot"
              aria-pressed={selected === part.id} onClick={() => setSelected(part.id)}>{part.label}</button>)}
        </div>
        {designPart && <aside className="astral-engine-inspector" aria-label="3B tasarım inceleme paneli">
          <span className="astral-engine-kicker">AURA / YEREL TASARIM</span>
          <strong>{designPart.id}</strong>
          <p>{designPart.details}</p>
          <div className="astral-engine-parts">{designParts.map(part =>
            <button type="button" className="astral-pill" key={part.id} aria-pressed={part.id === designPart.id}
              onClick={() => setCreativeSelection(part.id)}>{part.id}</button>)}</div>
          {relief && <details open>
            <summary>2B kaynak kontur</summary>
            <svg viewBox="-110 -110 220 220" width="100" height="100" role="img" aria-label="Rölyefin iki boyutlu çizimi">
              <polygon points={reliefOutline(relief).map(([x, y]) => `${100 * x},${-100 * y}`).join(" ")}
                fill={`#${reliefInk(relief).toString(16).padStart(6, "0")}`} />
            </svg>
            {active && !exporting && <ReliefWidthEditor key={target} history={reliefHistory}
              onApply={proposal => setReliefEdit(previous => ({ target, history: confirmReliefWidth(
                previous?.target === target ? previous.history : reliefBase, proposal) }))}
              onUndo={() => setReliefEdit(previous => previous?.target === target
                ? { target, history: undoReliefWidth(previous.history) } : previous)} />}
            <small>Aynı yerel kontur 3B rölyef tabakalarının geometrisini oluşturur.</small>
            {active && !unavailable && sceneDimensions && <button type="button" className="astral-pill"
              onClick={runCapReview}>Seçili katmanın kapaklarını ölç</button>}
            {active && !unavailable && capReview?.scene === sceneKey && capReview.part === designPart.id &&
              <ExtrusionCapReview report={capReview.report} />}
          </details>}
          {sceneDimensions?.whole && <details>
            <summary>Geometri boyutları</summary>
            <p>Genişlik × yükseklik × derinlik, model birimi. Gerçek dünya ölçeği doğrulanmamıştır.</p>
            <dl>
              <dt>Birleşik model</dt><dd>{extentLabel(sceneDimensions.whole)}</dd>
              {partDimensions && <><dt>{designPart.id}</dt><dd>{extentLabel(partDimensions)}</dd></>}
            </dl>
            <small>Modelin kendi eksenlerindeki sınırlar; bakış açısı, yakınlaştırma ve parça ayırma bu değerleri değiştirmez. Üretim ölçüsü değildir.</small>
          </details>}
          {active && <CreativePartRelationshipReview key={`${sceneKey}:${designPart.id}`}
            primary={designPart.id} parts={designParts}
            boxes={!unavailable ? sceneDimensions?.partBoxes ?? null : null} />}
          {active && <details>
            <summary>Parçanın yüzey ağını incele</summary>
            {!unavailable && sceneDimensions ? <button type="button" className="astral-pill" onClick={runMeshReview}>Seçili parçayı ölç</button>
              : <p>Sahne hazır olduğunda seçili parçanın yüzeyi incelenebilir.</p>}
            {!unavailable && meshReview?.scene === sceneKey && meshReview.part === designPart.id &&
              <CreativeMeshReviewResult review={meshReview.review} />}
          </details>}
          <p>Modeli döndür, yakınlaştır veya parçalarını ayır. Renk ve stil kısa isteğe göre değişir.</p>
          <button ref={returnToGlb} type="button" className="astral-pill" disabled={!exportScene || Boolean(exporting)}
            onClick={() => void downloadDesign()}>{exporting?.format === "glb" ? "GLB hazırlanıyor…" : "GLB kopyasını önizle"}</button>
          {exporting && <button ref={cancelExportButton} type="button" className="astral-pill"
            onClick={cancelDesignExport}>Dışa aktarmadan vazgeç</button>}
          {cancelledExport && <p role="status">Dışa aktarma iptal edildi. Bu işlem için dosya indirilmeyecek.</p>}
          {visibleGlb && <section aria-label="Geçerli sahnenin GLB önizlemesi">
            <p>{visibleGlb.review.assembly ? "Birleşik tel kafes" : "İlk parçanın tel kafesi"}:
              {" "}{visibleGlb.review.visible} / {visibleGlb.review.triangles} üçgen. Malzeme ve ışık gösterilmez.</p>
            <svg viewBox="0 0 320 200" role="img" aria-label="Hazırlanan GLB tel kafesi">
              <path d={visibleGlb.review.path} fill="none" stroke="currentColor" strokeWidth="0.65" />
            </svg>
            <button type="button" className="astral-pill" onClick={savePreparedGlb}>Önizlenen GLB kopyasını indir</button>
          </section>}
          {active && !unavailable && creative === "toy-robot-v1" &&
            <Fragment key={`toy-tools:${sceneKey}`}>
              <ToyArmGlbExport target={target} sceneState={toySceneState} />
              <ToyArmMotionPanel target={target} sceneState={toySceneState} />
            </Fragment>}
          {active && !unavailable && creative === "room-v1" &&
            <details key={sceneKey} onToggle={event => setRoomProjectionScope(event.currentTarget.open ? sceneKey : null)}>
              <summary>Odanın dik görünüşleri</summary>
              {roomProjectionScope === sceneKey && <Suspense fallback={<p role="status">Dik görünüşler hazırlanıyor…</p>}>
                <RoomProjectionReview target={target} deskSide={deskRevision.side} />
              </Suspense>}
            </details>}
          {active && office && <RoomDeskPlacement key={target + ":" + (deskRequest?.id ?? 0)} revision={deskRevision}
            initialProposal={currentDeskRequest?.proposal ?? undefined}
            onApply={proposal => {
              const scope = deskScope.current;
              if (scope?.target !== target || scope.revision !== proposal.base || scope.requestId !== (deskRequest?.id ?? null)) return;
              setDeskEdit(previous => {
                const current = previous?.target === target ? previous.revision : deskBase;
                const next = applyDeskPlacement(current, proposal);
                return next === current ? previous : { target, revision: next };
              });
            }}
            onUndo={expected => {
              const scope = deskScope.current;
              if (scope?.target !== target || scope.revision !== expected || scope.requestId !== (deskRequest?.id ?? null)) return;
              setDeskEdit(previous => previous?.target === target && previous.revision === expected
                ? { target, revision: undoDeskPlacement(previous.revision) } : previous);
            }} />}
          {active && creative === "lamp-v1" && lampSceneState &&
            <LampCameraPathPanel key={sceneKey} design={lampSceneState} />}
          {canExportStl && <>
            <button ref={returnToStl} type="button" className="astral-pill" disabled={!exportScene || Boolean(exporting)}
              onClick={() => void downloadDesign("stl")}>{exporting?.format === "stl" ? "STL hazırlanıyor…" : "STL olarak indir"}</button>
            <small>STL yalnızca yüzey geometrisi içerir. Renk ve fiziksel birim içermez; baskıya hazır olduğu doğrulanmadı.</small>
          </>}
          <small>{lampIsSeparated ? "GLB, üç parçanın ayrı yerleşimini kaydeder. STL için parçaları başlangıç konumlarına getir."
            : "Birleşik geometrinin kopyası; ışıklar, inceleme görünümü ve sohbet dahil değil."}</small>
          {exportError && <p role="alert">{exportError.toUpperCase()} hazırlanamadı. Yeniden deneyebilirsin.</p>}
        </aside>}
        {modelId === "motor-v1" && <aside className="astral-engine-inspector" aria-label="Motor inceleme paneli">
          <span className="astral-engine-kicker">AURA / MEKANİK İNCELEME</span>
          <strong>{selectedPart.label}</strong>
          <p>{selectedPart.details}</p>
          <div className="astral-engine-parts">{engineParts.map(part => <button key={part.id} type="button"
            className="astral-pill" aria-pressed={selected === part.id} onClick={() => setSelected(part.id)}>{part.label}</button>)}</div>
          <div className="astral-engine-cycle" aria-label="Silindir çevrimleri">
            {bankIndices.map(bank => <div key={bank}>
              <b>{bank === 0 ? "SOL BANK" : "SAĞ BANK"}</b>
              {cylinderIndices.map(cylinder => {
                const {stroke} = getCylinderPose(angle, bank, cylinder);
                return <span key={cylinder} style={{borderColor: `#${strokeColors[stroke].toString(16)}`}}>{cylinder + 1} · {stroke}</span>;
              })}
            </div>)}
          </div>
          {onInspect && <button type="button" className="astral-pill" onClick={() => onInspect(selectedPart.label)}>AURA’ya bu parçayı sor</button>}
        </aside>}
      </div>
      {unavailable && <p role="alert">3B çizim kullanılamıyor; parça açıklamaları açık.</p>}
      {canvasPreview && <p className="astral-hologram-note" role="status">WebGL yok · Etkileşimli hafif tel kafes modu</p>}
      <div className="astral-chips">
        <button type="button" className="astral-pill" aria-pressed={exploded} disabled={unavailable} onClick={() => setExploded(v => !v)}>{exploded ? "Parçaları birleştir" : "Parçaları ayır"}</button>
        {modelId === "motor-v1" && <>
          <button type="button" className="astral-pill" aria-pressed={flow} disabled={unavailable} onClick={() => setFlow(v => !v)}>Akış &amp; Tahrik</button>
          <button type="button" className="astral-pill" aria-pressed={thermal} disabled={unavailable} onClick={() => setThermal(v => !v)}>Temsili Isı</button>
        </>}
        <button type="button" className="astral-pill" aria-pressed={wireframe || canvasPreview} disabled={unavailable || canvasPreview} onClick={() => setWireframe(v => !v)}>X-Ray Tel Kafes</button>
        <button type="button" className="astral-pill" disabled={unavailable} onClick={() => cameraReset.current()}>Görünümü sıfırla</button>
      </div>
      {modelId === "motor-v1" && <div className="astral-engine-transport" aria-label="Motor çevrimi kontrolleri">
        <button type="button" className="astral-pill" disabled={unavailable} onClick={() => { if (playing) pauseAtDisplayedPose(); else setPlaying(true); }}>{playing ? "Duraklat" : "Çalıştır"}</button>
        <button type="button" className="astral-pill" disabled={unavailable} onClick={() => {pauseAtDisplayedPose(); seek(crankRef.current + 30);}}>+30°</button>
        <label className="astral-engine-scrub">Krank açısı <output>{angle}° / 720°</output>
          <input type="range" min={0} max={719} value={angle} disabled={unavailable}
            onChange={event => {pauseAtDisplayedPose(); seek(Number(event.target.value));}} />
        </label>
        <label>Hız <select disabled={unavailable} value={speed} onChange={event => setSpeed(Number(event.target.value))}>
          <option value={.25}>0,25×</option><option value={1}>1×</option><option value={2}>2×</option>
        </select></label>
        {flow && <small className="astral-engine-legend">Camgöbeği: emme · Turuncu: egzoz · Sarı ok: mekanik çıkış{exploded ? " · Akış birleşik görünümde gösterilir." : ""}</small>}
      </div>}
      </div>
      {showCameraControls && <aside id="aura-scene-camera-controls" className="astral-scene-camera" aria-label="Kamera ve el kontrolü">
        <div className="astral-scene-camera-heading">
          <h3>Kamera ve el kontrolü</h3>
          <button type="button" className="astral-pill" onClick={() => setControlsScene(null)}>Paneli kapat</button>
        </div>
        <p>Paneli açmak kamerayı başlatmaz. Panel kapanınca görüntü ve el takibi durur. Sahneye odaklanmak bu paneli yalnızca aşağı taşır.</p>
        <p>Fareyle sürüklerken el hareketleri modeli döndürmez veya yakınlaştırmaz. Fareyi bıraktıktan sonra el kontrolü yeni karelerle yeniden başlar. Yönetim paneli açıkken el hareketleri arka plandaki modeli değiştirmez.</p>
        <SceneCameraPreview key={sceneKey}
          onCursor={paintHandCursor}
          handInputEpoch={handInputEpoch}
          onGesture={change => { queueLiveHand.current(change); }}
          onGestureReset={() => { resetLiveHand.current(); }}
          onZoom={delta => { zoomLiveHand.current(delta); }} />
        <details className="astral-scene-diagnostics">
          <summary>El modeli tanılama</summary>
          <SceneHandModelCheck key={sceneKey + ":model"} />
        </details>
      </aside>}
      </div>
      {active && !unavailable && <details className="astral-card astral-scene-performance" onToggle={event => {
        if (!event.currentTarget.open && discardDrawSample()) setSampleState({ scene: sceneKey, phase: "stopped" });
      }}>
        <summary>3B çizim ölçümü</summary>
        <p>10 saniyelik yerel ölçüm. Boşta, fareyle veya el kontrolüyle ayrı deneyebilirsin.
          Kare işi tarayıcıda ölçülür. Fare ve el satırları, kabul edilen ilk dönüşten ilgili çizim çağrısının tamamlanmasına kadar olan bölümü ayrı gösterir.
          Farede yalnız sürükleme, elde yalnız tek elle döndürme sayılır. Kamera yakalama, model çıkarımı, GPU ve ekranda görünme süreleri dahil değildir.</p>
        <button type="button" className="astral-pill" disabled={visibleSample?.phase === "running"}
          onClick={startDrawSample}>10 saniye ölç</button>
        {visibleSample?.phase === "running" && <button type="button" className="astral-pill" onClick={() => {
          discardDrawSample(); setSampleState({ scene: sceneKey, phase: "stopped" });
        }}>Ölçümü durdur</button>}
        {visibleSample?.phase === "stopped" && <p role="status">Ölçüm tamamlanmadı.</p>}
        {visibleSample?.phase === "running" && <p role="status">Çizimler sayılıyor…</p>}
        {visibleSample?.phase === "result" && <>
          <p>Çizim ayarı: {visibleSample.economy ? "hafif" : "normal"}</p>
          <HologramDrawSampleView report={visibleSample.report} />
        </>}
      </details>}
      <div className="astral-hologram-note">
        <div className="mt-1 text-[9px] leading-4 text-slate-500">
          {creative
            ? "Yerel parametrik tasarım taslağı. Üretime hazır CAD, inşaat planı veya animasyon iskeleti değildir."
            : modelId === "motor-v1"
              ? "Temsili model. Geometri, zamanlama, ısı ve yön işaretleri eğitim amaçlıdır; doğrulanmış Porsche CAD’i, ateşleme sırası, ölçüm veya akış simülasyonu değildir."
              : "Yerel, temsili 3B model."}
        </div>
      </div>
    </div>
  );
});
