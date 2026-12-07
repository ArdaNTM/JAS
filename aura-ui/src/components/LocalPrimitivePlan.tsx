import PrimitiveInteractiveView from "./PrimitiveInteractiveView";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import PrimitivePairInspection from "./PrimitivePairInspection";
import {
  ANCHOR_RESIZE_AXES, anchorFromAppliedFaceGap, applyPrimitivePlan, emptyPlanHistory, makePrimitivePlan, primitiveColor, primitivePartId, reviewPrimitiveAnchoredResize, reviewPrimitiveAxisOffset, reviewPrimitiveBaseRow, reviewPrimitiveDuplicate, PRIMITIVE_AXES, reviewPrimitiveFaceGap, reviewPrimitiveMirrorCopy, reviewPrimitiveQuarterTurn, reviewPrimitivePart, reviewPrimitivePlan, undoPrimitivePlan,
  type QuarterTurnReview, type MirrorCopyReview, type AxisOffsetReview, type AnchorResizeReview, type FaceGapReview, type BaseRowReview, type PlanHistory, type PlanReview, type PrimitivePlan,
} from "../spatial/localPrimitivePlan";
import { previewScopedPrimitiveVoicePart, parsePrimitiveFaceGapText, parsePrimitiveAxisOffsetText, parsePrimitiveQuarterTurnText, type ScopedAxisOffsetText, type ScopedQuarterTurnText, type ScopedFaceGapText, type ScopedPrimitiveVoicePart } from "../spatial/primitiveVoicePlan";
import { scopeViewportEditTarget, viewportEditPart, type PrimitiveEditTarget } from "../spatial/primitiveViewportPick";
import { encodePrimitivePlanHistory, encodePrimitivePlanProject, MAX_PORTABLE_UNDO, readPrimitivePlanProject } from "../spatial/primitivePlanProject";

export const SAMPLE_PRIMITIVE_PLAN = "Mavi kutu 40 × 20 × 30 mm; merkez 0 × 10 × 0 mm\nSarı silindir 20 × 25 mm; merkez 0 × 32,5 × 0 mm";
const EMPTY_ANCHOR = { axis: "", side: "", length: "" };
const EMPTY_OFFSET = { axis: "", distance: "" };
const EMPTY_CENTER = ["", "", ""] as const;
const EMPTY_MIRROR = { reference: "", axis: "" };
const EMPTY_FACE_GAP = { reference: "", axis: "", side: "", gap: "0" };
const fmt = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const faceFmt = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });

export function PrimitivePlanPreview({ parts }: { parts: PrimitivePlan }) {
  return <>
    <ol>{parts.map((part, i) => <li key={primitivePartId(i)}>
      Parça {i + 1}: {part.color} {part.kind} · {part.dimensions.map(value => fmt.format(value)).join(" × ")} mm
      {" · Merkez: "}{part.center.map(value => fmt.format(value)).join(" × ")} mm
    </li>)}</ol>
    {([["Ön", 0], ["Yan", 2]] as const).map(([label, axis]) => {
      const extents = parts.map(part => ({ x: part.center[axis] - part.dimensions[axis] / 2,
        y: -part.center[1] - part.dimensions[1] / 2, width: part.dimensions[axis], height: part.dimensions[1],
        color: primitiveColor(part) }));
      const minX = Math.min(...extents.map(item => item.x)) - 3;
      const maxX = Math.max(...extents.map(item => item.x + item.width)) + 3;
      const minY = Math.min(...extents.map(item => item.y)) - 3;
      const maxY = Math.max(...extents.map(item => item.y + item.height)) + 3;
      return <svg key={label} role="img" aria-label={label + " görünüş (ölçekli şema)"} className="inline-block h-28 w-5/12"
        viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`}>
        {extents.map(({ color, ...rect }, i) => <rect key={i} {...rect} fill={color} fillOpacity={0.78}
          stroke="currentColor" strokeWidth="0.35" />)}
      </svg>;
    })}
  </>;
}

export function PrimitiveBaseRowDetails({ details }: { details: Extract<BaseRowReview, { kind: "ready" }> }) {
  const partName = (id: string) => "Parça " + id.slice(-1);
  return <section aria-label="Üç hizalama koşulu">
    <p>{partName(details.baseId)} taban olarak kalır. Parçalar arası boşluk: {fmt.format(details.gapMm)} mm.</p>
    <ul>{details.alignedIds.map(id => <li key={id}>{partName(id)} tabanın üst yüzeyine oturur ve derinlikte ortalanır.</li>)}</ul>
  </section>;
}

function downloadLocalCopy(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url; link.download = name; link.click();
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

export default function LocalPrimitivePlan({ voiceInput = null, onVoiceInputUsed, blocked = false, appliedHistory, onHistoryChange, voicePart, onVoicePartUsed, faceGapText, onFaceGapTextUsed, axisOffsetText, onAxisOffsetTextUsed, quarterTurnText, onQuarterTurnTextUsed }: {
  voiceInput?: string | null; onVoiceInputUsed?: (input: string) => void; blocked?: boolean;
  appliedHistory?: PlanHistory; onHistoryChange?: (history: PlanHistory) => void;
  quarterTurnText?: ScopedQuarterTurnText | null; onQuarterTurnTextUsed?: (draft: ScopedQuarterTurnText) => void;
  axisOffsetText?: ScopedAxisOffsetText | null; onAxisOffsetTextUsed?: (draft: ScopedAxisOffsetText) => void;
  faceGapText?: ScopedFaceGapText | null; onFaceGapTextUsed?: (draft: ScopedFaceGapText) => void;
  voicePart?: ScopedPrimitiveVoicePart | null; onVoicePartUsed?: (input: ScopedPrimitiveVoicePart) => void;
}) {
  const visible = useContext(DrawerImageVisibility);
  const [alignmentBase, setAlignmentBase] = useState("");
  const [alignmentGap, setAlignmentGap] = useState("2");
  const [text, setText] = useState("");
  const [localHistory, setLocalHistory] = useState(emptyPlanHistory);
  const history = appliedHistory ?? localHistory;
  const [review, setReview] = useState<{ plan: PlanReview; source: "text" | "voice" | "part" } | { plan: PlanReview; source: "voice-part"; partId: string } | { plan: PlanReview; source: "file"; text: string } | { plan: PlanReview; source: "file-history"; restored: PlanHistory; job: number } | { plan: PlanReview; source: "duplicate"; partId: string; newId: string } | { plan: PlanReview; source: "alignment"; details: Extract<BaseRowReview, {kind: "ready"}> } | { plan: PlanReview; source: "anchor-resize"; details: Extract<AnchorResizeReview, {kind: "ready"}> } | { plan: PlanReview; source: "face-gap"; details: Extract<FaceGapReview, {kind: "ready"}> } | { plan: PlanReview; source: "mirror-copy"; details: Extract<MirrorCopyReview, {kind: "ready"}> } | { plan: PlanReview; source: "axis-offset"; details: Extract<AxisOffsetReview, {kind: "ready"}> } | { plan: PlanReview; source: "quarter-turn"; details: Extract<QuarterTurnReview, {kind: "ready"}> } | null>(null);
  const [editTarget, setEditTarget] = useState<PrimitiveEditTarget | null>(null);
  const partId = viewportEditPart(history, editTarget);
  const [offsetDraft, setOffsetDraft] = useState<{ target: PrimitiveEditTarget; values: typeof EMPTY_OFFSET } | null>(null);
  const offset = editTarget && offsetDraft?.target === editTarget ? offsetDraft.values : EMPTY_OFFSET;
  const offsetApply = useRef<PlanReview | null>(null);
  const [turnDraft, setTurnDraft] = useState<{ target: PrimitiveEditTarget; axis: string } | null>(null);
  const turnAxis = editTarget && turnDraft?.target === editTarget ? turnDraft.axis : "";
  const turnApply = useRef<PlanReview | null>(null);
  const [localTurnText, setLocalTurnText] = useState<ScopedQuarterTurnText | null>(null);
  const turnTextScope = useRef<{ draft: ScopedQuarterTurnText; target: PrimitiveEditTarget } | null>(null);
  const [localAxisText, setLocalAxisText] = useState<ScopedAxisOffsetText | null>(null);
  const axisTextScope = useRef<{ draft: ScopedAxisOffsetText; target: PrimitiveEditTarget } | null>(null);
  const [mirrorDraft, setMirrorDraft] = useState<{ target: PrimitiveEditTarget; values: typeof EMPTY_MIRROR } | null>(null);
  const mirror = editTarget && mirrorDraft?.target === editTarget ? mirrorDraft.values : EMPTY_MIRROR;
  const mirrorApply = useRef<PlanReview | null>(null);
  const [copyDraft, setCopyDraft] = useState<{ target: PrimitiveEditTarget; axes: readonly [string, string, string] } | null>(null);
  const copyAxes = partId && copyDraft && copyDraft.target === editTarget ? copyDraft.axes : EMPTY_CENTER;
  const [anchorDraft, setAnchorDraft] = useState<{ target: PrimitiveEditTarget; values: typeof EMPTY_ANCHOR } | null>(null);
  const anchor = anchorDraft?.target === editTarget ? anchorDraft?.values ?? EMPTY_ANCHOR : EMPTY_ANCHOR;
  const hasSelectedBox = history.current?.some((part, i) => primitivePartId(i) === partId && part.kind === "kutu");
  const anchorScope = useRef<{ history: PlanHistory; partId: string; review: PlanReview | undefined; values: typeof EMPTY_ANCHOR } | null>(null);
  const [gapAnchor, setGapAnchor] = useState<{ history: PlanHistory; details: Extract<FaceGapReview, {kind: "ready"}> } | null>(null);
  const [faceGapDraft, setFaceGapDraft] = useState<{ target: PrimitiveEditTarget; values: typeof EMPTY_FACE_GAP } | null>(null);
  const [localGapText, setLocalGapText] = useState<ScopedFaceGapText | null>(null);
  const gapText = localGapText?.base === history ? localGapText.text : "";
  const faceGap = editTarget && faceGapDraft?.target === editTarget ? faceGapDraft.values : EMPTY_FACE_GAP;
  const activeBox = history.current?.some((part, i) => primitivePartId(i) === partId && part.kind === "kutu");
  const referenceBoxes = history.current?.flatMap((part, index) => {
    const id = primitivePartId(index);
    return part.kind === "kutu" && id !== partId ? [{ part, id, index }] : [];
  }) ?? [];
  const editInput = useRef<HTMLInputElement>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  useEffect(() => {
    if (focusRequest && partId && !blocked) editInput.current?.focus();
  }, [focusRequest]);
  const [partCommand, setPartCommand] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const projectGeneration = useRef(0);
  const projectScope = useRef<PlanHistory | null>(null);
  const activeHistoryReview = useRef<PlanReview | null>(null);
  const [reading, setReading] = useState(false);
  useEffect(() => () => { generation.current++; projectGeneration.current++; }, []);
  useEffect(() => {
    if (!blocked) return;
    projectGeneration.current++;
    setReading(false);
    setReview(current => current?.source === "file" || current?.source === "part" || current?.source === "voice-part" || current?.source === "duplicate" ? null : current);
  }, [blocked]);

  useLayoutEffect(() => {
    if (!visible || blocked) {
      setAnchorDraft(null); setMirrorDraft(null); setTurnDraft(null); setLocalTurnText(null); setOffsetDraft(null); setLocalAxisText(null);
      setFaceGapDraft(null); setLocalGapText(null); setGapAnchor(null);
      setReview(current => current?.source === "alignment" || current?.source === "anchor-resize" || current?.source === "face-gap" || current?.source === "mirror-copy" || current?.source === "axis-offset" || current?.source === "quarter-turn" ? null : current);
    }
  }, [visible, blocked]);

  useLayoutEffect(() => {
    anchorScope.current = visible && !blocked && !busy && !reading && partId ? { history, partId, review: review?.plan, values: anchor } : null;
    return () => { anchorScope.current = null; };
  }, [visible, blocked, busy, reading, history, partId, review?.plan, anchor]);

  useLayoutEffect(() => {
    projectScope.current = visible && !blocked ? history : null;
    if (!projectScope.current) {
      cancelProjectRead();
      setReview(current => current?.source === "file-history" ? null : current);
    }
    return () => { projectScope.current = null; };
  }, [visible, blocked, history]);

  function changeAnchor(field: keyof typeof EMPTY_ANCHOR, value: string) {
    if (!editTarget || !visible || blocked || busy || reading) return;
    anchorScope.current = null;
    setAnchorDraft({ target: editTarget, values: { ...anchor, [field]: value } });
    setReview(null); setNotice("");
  }

  function cancelProjectRead() {
    activeHistoryReview.current = null;
    projectGeneration.current++;
    setReading(false);
  }

  async function openProject(file: File) {
    if (blocked) return;
    const job = ++projectGeneration.current;
    setReading(true); setReview(null); setNotice("");
    try {
      const loaded = await readPrimitivePlanProject(file, history);
      if (job === projectGeneration.current) {
        if (loaded.restored) {
          if (projectScope.current === history) setReview({ plan: loaded.review, source: "file-history", restored: loaded.restored, job });
        } else setReview({ plan: loaded.review, source: "file", text: loaded.text });
      }
    } catch (reason) {
      if (job === projectGeneration.current) setNotice(reason instanceof Error ? reason.message : "Proje açılamadı.");
    } finally { if (job === projectGeneration.current) setReading(false); }
  }

  function downloadProject() {
    if (!history.current || blocked) return;
    try {
      downloadLocalCopy(new Blob([encodePrimitivePlanProject(history.current)], { type: "application/json" }),
        "aura-geometrik-kompozisyon.json");
    } catch { setNotice("Proje dosyası indirilemedi."); }
  }

  function downloadHistory() {
    if (projectScope.current !== history || !history.current || !history.past.length) return;
    try {
      downloadLocalCopy(new Blob([encodePrimitivePlanHistory(history)], { type: "application/json" }),
        "aura-geometrik-kompozisyon-gecmis.json");
    } catch { setNotice("Geçmişli proje dosyası indirilemedi."); }
  }

  useEffect(() => {
    if (!voiceInput || !onVoiceInputUsed) return;
    projectGeneration.current++;
    setReading(false);
    const plan = blocked ? null : reviewPrimitivePlan(history, voiceInput);
    setReview(plan ? { plan, source: "voice" } : null);
    setNotice(plan ? "" : "Ses planı önizlemeye alınamadı.");
    onVoiceInputUsed(voiceInput);
  }, [voiceInput, onVoiceInputUsed, history, blocked]);

  useEffect(() => {
    if (!voicePart || !onVoicePartUsed) return;
    projectGeneration.current++;
    setReading(false);
    const plan = blocked ? null : previewScopedPrimitiveVoicePart(history, voicePart);
    if (plan) { setEditTarget(scopeViewportEditTarget(history, { kind: "part", id: voicePart.partId })); setPartCommand(""); }
    setReview(plan ? { plan, source: "voice-part", partId: voicePart.partId } : null);
    setNotice(plan ? "" : "İncelenen ses metnindeki parça değişikliği artık önizlenemiyor.");
    onVoicePartUsed(voicePart);
  }, [voicePart, onVoicePartUsed, history, blocked]);

  useEffect(() => {
    if (!faceGapText || !onFaceGapTextUsed || !visible) return;
    if (!blocked && faceGapText.base === history && parsePrimitiveFaceGapText(faceGapText.text)) {
      setLocalGapText(faceGapText);
      setFaceGapDraft(null);
      setReview(null);
      setNotice("");
    } else {
      setNotice("Ses metni artık bu kompozisyona ait değil; yüzey aralığı taslağı oluşturulmadı.");
    }
    onFaceGapTextUsed(faceGapText);
  }, [faceGapText, onFaceGapTextUsed, visible, blocked, history]);

  useEffect(() => {
    if (!axisOffsetText || !onAxisOffsetTextUsed || !visible) return;
    if (!blocked && axisOffsetText.base === history && parsePrimitiveAxisOffsetText(axisOffsetText.text)) {
      cancelProjectRead(); setReview(null); setLocalAxisText(axisOffsetText); setNotice("");
    } else setNotice("Ses metni artık bu kompozisyona ait değil; taşıma önerisi oluşturulmadı.");
    onAxisOffsetTextUsed(axisOffsetText);
  }, [axisOffsetText, onAxisOffsetTextUsed, visible, blocked, history]);

  useLayoutEffect(() => {
    axisTextScope.current = visible && !blocked && !busy && !reading && partId && editTarget
      && localAxisText?.base === history ? { draft: localAxisText, target: editTarget } : null;
    return () => { axisTextScope.current = null; };
  }, [visible, blocked, busy, reading, history, partId, editTarget, localAxisText]);

  useEffect(() => {
    if (!quarterTurnText || !onQuarterTurnTextUsed || !visible) return;
    if (!blocked && quarterTurnText.base === history && parsePrimitiveQuarterTurnText(quarterTurnText.text)) {
      turnApply.current = null; turnTextScope.current = null;
      cancelProjectRead(); setReview(null); setLocalTurnText(quarterTurnText); setNotice("");
    } else setNotice("Ses metni artık bu kompozisyona ait değil; dönüş önerisi oluşturulmadı.");
    onQuarterTurnTextUsed(quarterTurnText);
  }, [quarterTurnText, onQuarterTurnTextUsed, visible, blocked, history]);

  useLayoutEffect(() => {
    turnTextScope.current = visible && !blocked && !busy && !reading && hasSelectedBox && editTarget
      && localTurnText?.base === history ? { draft: localTurnText, target: editTarget } : null;
    return () => { turnTextScope.current = null; };
  }, [visible, blocked, busy, reading, history, hasSelectedBox, editTarget, localTurnText]);

  function previewTurn(axis: string) {
    if (blocked || !visible || busy || reading) return;
    turnApply.current = null;
    const result = reviewPrimitiveQuarterTurn(history, partId, axis);
    setReview(result.kind === "ready" ? { source: "quarter-turn", plan: result.plan, details: result } : null);
    setNotice(result.kind === "ready" ? "" : result.kind === "overlap" ? "Dönüş sonrası kutu başka bir parçayla çakışıyor."
      : result.kind === "unchanged" ? "Bu eksende dönüş kutunun ölçülerini değiştirmez."
      : "Bir kutu ve dönüş ekseni seç.");
  }

  function previewOffset(axis: string, amount: string) {
    if (!visible || blocked || busy || reading || !partId) return;
    offsetApply.current = null;
    const result = reviewPrimitiveAxisOffset(history, partId, axis, amount);
    setReview(result.kind === "ready" ? { source: "axis-offset", plan: result.plan, details: result } : null);
    setNotice(result.kind === "ready" ? "" : result.kind === "unchanged" ? "Sıfır kaydırma parçayı taşımaz."
      : result.kind === "bounds" ? "Yeni merkez ±250 mm sınırını aşıyor."
      : result.kind === "overlap" ? "Yeni konumda parçanın dış sınırları başka bir parçayla çakışıyor."
      : "Eksen seç ve en fazla iki ondalık basamakla bir kaydırma gir.");
  }

  const reviewingOnePart = review?.source === "part" || review?.source === "voice-part";
  const canApply = !blocked && review?.plan.base === history
    && ((review.source !== "alignment" && review.source !== "anchor-resize" && review.source !== "face-gap" && review.source !== "mirror-copy" && review.source !== "axis-offset" && review.source !== "quarter-turn") || (visible && !busy && !reading))
    && (review.source !== "file-history" || (visible && !busy && !reading))
    && (review.source !== "anchor-resize" || review.details.id === partId)
    && (review.source !== "face-gap" || review.details.movingId === partId)
    && (review.source !== "mirror-copy" || review.details.sourceId === partId)
    && (review.source !== "axis-offset" || review.details.id === partId)
    && (review.source !== "quarter-turn" || review.details.id === partId)
    && ((review.source !== "voice-part" && review.source !== "duplicate") || review.partId === partId);

  const faceGapApply = useRef<PlanReview | null>(null);
  useLayoutEffect(() => {
    activeHistoryReview.current = canApply && review?.source === "file-history" ? review.plan : null;
    turnApply.current = canApply && review?.source === "quarter-turn" ? review.plan : null;
    offsetApply.current = canApply && review?.source === "axis-offset" ? review.plan : null;
    mirrorApply.current = canApply && review?.source === "mirror-copy" ? review.plan : null;
    faceGapApply.current = canApply && review?.source === "face-gap" ? review.plan : null;
    return () => { turnApply.current = null; offsetApply.current = null; faceGapApply.current = null; mirrorApply.current = null; activeHistoryReview.current = null; };
  }, [canApply, review]);

  const handoffBlocked = blocked || reading || review?.plan.base === history || Boolean(partId && (partCommand.trim() || copyAxes.some(value => value.trim()) || anchor.axis || anchor.side || anchor.length || faceGap.reference || mirror.reference || mirror.axis || offset.axis || offset.distance || turnAxis));

  function handoffViewportPart(target: PrimitiveEditTarget) {
    if (handoffBlocked || !viewportEditPart(history, target)) return;
    turnTextScope.current = null;
    setEditTarget(target);
    setPartCommand("");
    setNotice("");
    setFocusRequest(request => request + 1);
  }

  function changeOffset(field: keyof typeof EMPTY_OFFSET, value: string) {
    if (!editTarget || blocked || !visible || busy || reading) return;
    offsetApply.current = null;
    setOffsetDraft({ target: editTarget, values: { ...offset, [field]: value } });
    setReview(null); setNotice("");
  }

  function changeMirror(field: keyof typeof EMPTY_MIRROR, value: string) {
    if (!editTarget || blocked || !visible || busy || reading) return;
    mirrorApply.current = null;
    setMirrorDraft({ target: editTarget, values: { ...mirror, [field]: value } });
    setReview(null); setNotice("");
  }

  function changeFaceGap(field: keyof typeof EMPTY_FACE_GAP, value: string) {
    if (!editTarget || blocked || !visible || busy || reading) return;
    setFaceGapDraft({ target: editTarget, values: { ...faceGap, [field]: value } });
    setReview(null); setNotice("");
  }

  function changeText(value: string) { cancelProjectRead(); setText(value); setReview(null); setNotice(""); }
  function commit(next: typeof history, selection = "") {
    cancelProjectRead();
    turnApply.current = null; setTurnDraft(null); turnTextScope.current = null; setLocalTurnText(null);
    setEditTarget(selection ? scopeViewportEditTarget(next, { kind: "part", id: selection }) : null);
    setCopyDraft(null);
    setMirrorDraft(null);
    setOffsetDraft(null); axisTextScope.current = null; setLocalAxisText(null);
    setAnchorDraft(null);
    setGapAnchor(null);
    setFaceGapDraft(null);
    setLocalGapText(null);
    setPartCommand("");
    generation.current++;
    setBusy(false);
    if (onHistoryChange) onHistoryChange(next); else setLocalHistory(next);
    setReview(null); setNotice("");
  }
  async function download() {
    if (!history.current || busy) return;
    const job = ++generation.current;
    const parts = history.current;
    setBusy(true); setNotice("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (job !== generation.current) return;
      const bytes = await exportCreativeGlb(makePrimitivePlan(parts));
      if (job !== generation.current) return;
      downloadLocalCopy(new Blob([bytes], { type: GLB_MEDIA_TYPE }), "aura-geometrik-kompozisyon.glb");
    } catch { if (job === generation.current) setNotice("Model dosyası indirilemedi."); }
    finally { if (job === generation.current) setBusy(false); }
  }
  return <section aria-label="Yerel geometrik kompozisyon" className="space-y-2 rounded border border-cyan-900 p-3">
    <h3 className="font-medium">Metinle geometrik kompozisyon</h3>
    <p>Her satıra bir renkli kutu veya silindir yaz (2–4 parça). Kutu ölçüleri genişlik × yükseklik × derinlik;
      silindir ölçüleri çap × yükseklik. Merkez koordinatları X × Y × Z sırasındadır. Yalnızca mm.
      Temsili modeldir; üretim veya fiziksel uyum göstermez.</p>
    <details><summary>Sesle parça planı örneği</summary>
      <p>Ses metnini kontrol ettikten sonra 3B parça planını önizle. Örneğin: Parça planı:
        Mavi kutu kırk çarpı yirmi çarpı otuz milimetre, merkez sıfır çarpı on çarpı sıfır milimetre.
        Sonraki parça: sarı silindir yirmi çarpı yirmi beş milimetre, merkez sıfır çarpı otuz iki virgül beş çarpı sıfır milimetre.</p>
    </details>
    <button type="button" className="astral-pill" onClick={() => changeText(SAMPLE_PRIMITIVE_PLAN)}>Örnek taslağı doldur</button>
    <label className="block">Türkçe parça planı
      <textarea className="block w-full rounded border border-cyan-900 p-2" rows={4} value={text} maxLength={420}
        onChange={event => changeText(event.currentTarget.value)} />
    </label>
    <button type="button" className="astral-pill" disabled={!text.trim()} onClick={() => {
      cancelProjectRead();
      const next = reviewPrimitivePlan(history, text);
      setReview(next ? { plan: next, source: "text" } : null);
      setNotice(next ? "" : "Planı okuyamadım. Örnek biçimini, parça sayısını, ölçüleri (2–200 mm) ve merkezleri (±250 mm) kontrol et. Parçaların dış sınırları iç içe geçemez.");
    }}>Planı önizle</button>
    <p className="text-sm">Standart proje kopyası yalnız uygulanan parçaları saklar. Geçmişli kopya en son üç geri alma adımını da içerir. Hiçbir kopyaya ses metni eklenmez.</p>
    <label className="block">Yerel AURA proje dosyasını aç (JSON, en fazla 1 KiB)
      <input type="file" accept=".json,application/json" disabled={blocked}
        onChange={event => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (selected) void openProject(selected);
        }} />
    </label>
    {reading && <p role="status">Proje dosyası inceleniyor…</p>}
    {notice && <p role="status">{notice}</p>}
    {review && <section aria-label="Uygulanmamış parça önizlemesi">
      <p>{review.source === "voice" ? "İncelenen ses metninden önizleme: henüz uygulanmadı."
        : review.source === "file" || review.source === "file-history" ? "Yerel proje önizlemesi: henüz uygulanmadı."
        : review.source === "voice-part" ? `İncelenen ses metninden parça ${review.partId.slice(-1)} değişikliği: henüz uygulanmadı.`
        : review.source === "duplicate" ? `Parça ${review.newId.slice(-1)} kopya olarak eklenecek. Model henüz değişmedi.`
        : review.source === "anchor-resize" ? "Sabit yüzle boyutlandırma önerisi: model henüz değişmedi."
        : review.source === "quarter-turn" ? "Çeyrek dönüş önerisi: model henüz değişmedi."
        : review.source === "axis-offset" ? "Eksen boyunca taşıma önerisi: model henüz değişmedi."
        : review.source === "mirror-copy" ? "Simetrik kopya önerisi: model henüz değişmedi."
        : review.source === "face-gap" ? "Yüzey aralığı önerisi: model henüz değişmedi."
        : review.source === "part" ? "Seçilen parça düzenlemesi: henüz uygulanmadı." : "Önizleme: henüz uygulanmadı."}</p>
      {review.source === "alignment" && <PrimitiveBaseRowDetails details={review.details} />}
      {review.source === "anchor-resize" && <p>
        Sabit yüz: {review.details.axis} {faceFmt.format(review.details.fixedMm)} mm.
        { " " }Diğer yüz {faceFmt.format(review.details.oldMovingMm)} mm&apos;den {faceFmt.format(review.details.newMovingMm)} mm&apos;ye gider.
        { " " }Uzunluk: {fmt.format(review.details.oldLengthMm)} mm → {fmt.format(review.details.newLengthMm)} mm.
      </p>}
      {review.source === "face-gap" && <p>
        Parça {review.details.referenceId.slice(-1)} sabit kalır. Parça {review.details.movingId.slice(-1)} için
        {" "}{review.details.axis} merkezi {fmt.format(review.details.oldMm)} mm → {fmt.format(review.details.newMm)} mm.
        {" "}Yüzeyler arası boşluk: {fmt.format(review.details.gapMm)} mm.
      </p>}
      {review.source === "quarter-turn" && <p>
        Parça {review.details.id.slice(-1)} · {review.details.axis} ekseninde 90°:
        {" "}{review.details.before.map(value => fmt.format(value)).join(" × ")} mm → {review.details.after.map(value => fmt.format(value)).join(" × ")} mm.
        {" "}Merkez, renk ve parça kimliği değişmez.
      </p>}
      {review.source === "axis-offset" && <p>
        Parça {review.details.id.slice(-1)} · {review.details.axis} merkezi: {fmt.format(review.details.oldMm)} mm → {fmt.format(review.details.newMm)} mm.
        {" "}Diğer iki koordinat ve parçanın ölçüleri değişmez.
      </p>}
      {review.source === "mirror-copy" && <p>
        Parça {review.details.referenceId.slice(-1)} sabit kalır. Simetri düzlemi: {review.details.axis} = {fmt.format(review.details.planeMm)} mm.
        {" "}Kopyanın {review.details.axis} merkezi: {fmt.format(review.details.oldMm)} mm → {fmt.format(review.details.newMm)} mm.
      </p>}
      {review.source === "file-history" && <p>Dosyada {review.restored.past.length} geri alma adımı var. Onay, bu modelin ve mevcut geri alma geçmişinin yerini alır.</p>}
      <PrimitivePlanPreview parts={review.plan.next} />
      <button type="button" className="astral-pill" disabled={!canApply}
        onClick={() => {
          if (review.source === "file-history") {
            if (!canApply || projectScope.current !== history || activeHistoryReview.current !== review.plan ||
                review.job !== projectGeneration.current) return;
            commit(review.restored);
            return;
          }
          if (review.source === "quarter-turn") {
            if (!canApply || turnApply.current !== review.plan) return;
            turnApply.current = null;
            commit(applyPrimitivePlan(history, review.plan), review.details.id);
            return;
          }
          if (review.source === "axis-offset") {
            if (!canApply || offsetApply.current !== review.plan) return;
            offsetApply.current = null;
            commit(applyPrimitivePlan(history, review.plan), review.details.id);
            return;
          }
          if (review.source === "mirror-copy") {
            if (!canApply || mirrorApply.current !== review.plan) return;
            mirrorApply.current = null;
            commit(applyPrimitivePlan(history, review.plan), review.details.newId);
            return;
          }
          if (review.source === "face-gap") {
            if (faceGapApply.current !== review.plan) return;
            faceGapApply.current = null;
          }
          if (review.source === "anchor-resize") {
            if (!canApply || anchorScope.current?.history !== history || anchorScope.current?.partId !== partId
              || anchorScope.current?.review !== review.plan) return;
            anchorScope.current = null;
          }
          if (canApply && review.source === "face-gap") {
            const next = applyPrimitivePlan(history, review.plan);
            commit(next, review.details.movingId);
            setGapAnchor({ history: next, details: review.details });
            return;
          }
          if (canApply) commit(applyPrimitivePlan(history, review.plan),
            review.source === "duplicate" ? review.newId : reviewingOnePart || review.source === "anchor-resize" ? partId : "");
        }}>
        {review.source === "file-history" ? "Modeli ve geçmişi geri yükle" : review.source === "quarter-turn" ? "Çeyrek dönüşü uygula" : review.source === "axis-offset" ? "Taşımayı uygula" : review.source === "mirror-copy" ? "Simetrik kopyayı ekle" : review.source === "duplicate" ? "Kopyayı modele ekle" : review.source === "alignment" ? "Hizalamayı uygula" : review.source === "face-gap" ? "Yüzey aralığını uygula" : review.source === "anchor-resize" ? "Boyutlandırmayı uygula" : reviewingOnePart ? "Parça değişikliğini uygula" : "Parça planını uygula"}</button>
      {review.source === "file" && <button type="button" className="astral-pill" disabled={blocked}
        onClick={() => { if (!blocked && review.plan.base === history) changeText(review.text); }}>
        {text.trim() ? "Metin taslağını bu projeyle değiştir" : "Düzenlemek için metin taslağına al"}
      </button>}
      <button type="button" className="astral-pill" onClick={() => { turnApply.current = null; offsetApply.current = null; mirrorApply.current = null; cancelProjectRead(); setReview(null); }}>Önizlemeyi kapat</button>
    </section>}
    {history.current && <section aria-label="Uygulanan model">
      <PrimitivePlanPreview parts={history.current} />
      <PrimitiveInteractiveView parts={history.current} history={history} editBlocked={handoffBlocked} onEdit={handoffViewportPart} />
      <PrimitivePairInspection history={history} />
      {history.current.length === 4 && <fieldset disabled={blocked || !visible || busy || reading}
        className="space-y-2 rounded border border-cyan-900 p-2">
        <legend>Üç parçayı tabanın üstüne hizala</legend>
        <p>Tabanı seç: Diğer üç parça numara sırasıyla X boyunca dizilir, derinlikte ortalanır ve tabanın üst yüzeyine oturur.
          Yalnızca geometrik önizlemedir, kalıcı bağ veya dayanıklılık hesabı değildir.</p>
        <label className="block">Taban olarak kalacak kutu
          <select value={alignmentBase} onChange={event => {
            setAlignmentBase(event.currentTarget.value); setReview(null); setNotice("");
          }}>
            <option value="">Taban seç</option>
            {history.current.map((part, i) => part.kind === "kutu" && <option key={primitivePartId(i)} value={primitivePartId(i)}>
              Parça {i + 1}: {part.color} kutu
            </option>)}
          </select>
        </label>
        <label className="block">Parçalar arası boşluk (0–50 mm)
          <input type="text" inputMode="decimal" maxLength={5} value={alignmentGap} onChange={event => {
            setAlignmentGap(event.currentTarget.value); setReview(null); setNotice("");
          }} />
        </label>
        <button type="button" className="astral-pill" disabled={!alignmentBase || !alignmentGap.trim()} onClick={() => {
          if (!visible || blocked || busy || reading) return;
          const result = reviewPrimitiveBaseRow(history, alignmentBase, alignmentGap);
          setReview(result.kind === "ready" ? { source: "alignment", plan: result.plan, details: result } : null);
          setNotice(result.kind === "ready" ? "" : result.kind === "fit" ? "Üç parça bu boşlukla tabanın üzerine sığmıyor."
            : result.kind === "precision" ? "Bu plan 0,01 mm çözünürlükte tam oturmuyor. Parça ölçülerini kontrol et."
            : result.kind === "no-change" ? "Parçalar zaten bu düzende."
            : "Hizalama önizlenemedi. Tabanı, boşluğu ve konum sınırlarını kontrol et.");
        }}>Hizalamayı önizle</button>
      </fieldset>}
      <fieldset disabled={blocked} className="space-y-2 rounded border border-cyan-900 p-2">
        <legend>Tek parçayı düzenle</legend>
        <label className="block">Düzenlenecek parça
          <select className="block" value={partId} onChange={event => {
            turnApply.current = null; turnTextScope.current = null; offsetApply.current = null; axisTextScope.current = null; mirrorApply.current = null; cancelProjectRead(); setEditTarget(scopeViewportEditTarget(history, { kind: "part", id: event.currentTarget.value })); setPartCommand("");
            setReview(null); setNotice("");
          }}>
            <option value="">Parça seç</option>
            {history.current.map((part, i) => <option key={primitivePartId(i)} value={primitivePartId(i)}>
              Parça {i + 1}: {part.color} {part.kind}
            </option>)}
          </select>
        </label>
        <label className="block">Türkçe parça düzenleme komutu
          <input className="block w-full" type="text" maxLength={120} ref={editInput} value={partId ? partCommand : ""}
            disabled={!partId} onChange={event => {
              turnApply.current = null; offsetApply.current = null; cancelProjectRead(); setPartCommand(event.currentTarget.value); setReview(null); setNotice("");
            }} />
        </label>
        <p>Örnek: “yüksekliğini 25 mm yap” veya “x merkezini -7,25 mm yap”. Kutu için genişlik, yükseklik ve derinlik;
          silindir için çap ve yükseklik kullanılabilir. Konumu tek adımda değiştirmek için “merkezini 30,25 × 30 × -0,5 mm yap” yaz.
          Dönüş için “seçili kutuyu Y ekseninde doksan derece döndür” yaz. Bağıl taşıma için “seçili parçayı X ekseninde eksi üç virgül on yedi milimetre kaydır” yaz. X, Y, Z sırası kullanılır; yalnız son konumun dış sınırları denetlenir, hareket yolu hesaplanmaz.</p>
        <p>Sesle düzenlemek için paneli kapat, örneğin “İkinci parçanın genişliğini otuz sekiz virgül beş milimetre yap” ya da “Birinci parçanın merkezini otuz virgül yirmi beş çarpı otuz çarpı eksi sıfır virgül beş milimetre yap” de.
          Ses metnini kontrol edip değişikliği önizle. Bu oturumda uygulanan kompozisyon panel kapanınca korunur.</p>
        <button type="button" className="astral-pill" disabled={!partId || !partCommand.trim()} onClick={() => {
          if (blocked) return;
          cancelProjectRead();
          const turn = parsePrimitiveQuarterTurnText(partCommand);
          if (turn) { previewTurn(turn); return; }
          const relative = parsePrimitiveAxisOffsetText(partCommand);
          if (relative) { previewOffset(relative.axis, relative.distance); return; }
          const plan = reviewPrimitivePart(history, partId, partCommand);
          setReview(plan ? { plan, source: "part" } : null);
          setNotice(plan ? "" : "Bu değişiklik önizlenemedi. Komutu, sınırları ve diğer parçalarla çakışmayı kontrol et.");
        }}>Parça değişikliğini önizle</button>
        {localTurnText?.base === history && <div>
          <p>İncelenen ses metni: {localTurnText.text} Bu metin henüz uygulanmadı. Döndürülecek kutuyu seç ve önizle.</p>
          <button type="button" className="astral-pill" disabled={!hasSelectedBox || !visible || blocked || busy || reading} onClick={() => {
            if (turnTextScope.current?.draft !== localTurnText || turnTextScope.current.target !== editTarget) return;
            const axis = parsePrimitiveQuarterTurnText(localTurnText.text);
            if (!axis) return;
            turnTextScope.current = null; setLocalTurnText(null);
            previewTurn(axis);
          }}>Seçili kutunun sesli dönüşünü önizle</button>
        </div>}
        {localAxisText?.base === history && <div>
          <p>İncelenen ses metni: {localAxisText.text} Bu metin henüz uygulanmadı. Taşınacak parçayı seç ve önizle.</p>
          <button type="button" className="astral-pill" disabled={!partId || !visible || blocked || busy || reading} onClick={() => {
            if (axisTextScope.current?.draft !== localAxisText || axisTextScope.current.target !== editTarget) return;
            const relative = parsePrimitiveAxisOffsetText(localAxisText.text);
            if (!relative) return;
            axisTextScope.current = null; setLocalAxisText(null);
            previewOffset(relative.axis, relative.distance);
          }}>Seçili parçanın sesli taşımasını önizle</button>
        </div>}
        {partId && <fieldset disabled={blocked || !visible || busy || reading}>
          <legend>Parçayı bir eksen boyunca taşı</legend>
          <p>Mevcut merkezden itibaren kaydırma gir. Örneğin −12,35 mm seçilen eksenin eksi yönüne taşır.
            Yalnız son konumun dış sınırları denetlenir, hareket yolu hesaplanmaz.</p>
          <label className="block">Taşıma ekseni
            <select value={offset.axis} onChange={event => changeOffset("axis", event.currentTarget.value)}>
              <option value="">Eksen seç</option>
              {PRIMITIVE_AXES.map(axis => <option key={axis} value={axis}>{axis}</option>)}
            </select>
          </label>
          <label className="block">Merkezden kaydırma (mm)
            <input type="text" inputMode="text" maxLength={7} value={offset.distance}
              onChange={event => changeOffset("distance", event.currentTarget.value)} />
          </label>
          <button type="button" className="astral-pill" disabled={!offset.axis || !offset.distance.trim()}
            onClick={() => {
              previewOffset(offset.axis, offset.distance);
            }}>Taşımayı önizle</button>
          {(offset.axis || offset.distance) && <button type="button" className="astral-pill" onClick={() => {
            offsetApply.current = null; setOffsetDraft(null); setNotice("");
            if (review?.source === "axis-offset") setReview(null);
          }}>Taşıma seçimini temizle</button>}
        </fieldset>}
        {hasSelectedBox && <fieldset disabled={!visible || blocked || busy || reading}>
          <legend>Kutuyu bir yüzü sabit tutarak boyutlandır</legend>
          <p>Tek eksen ve sabit yüz seç. Yalnız karşı yüz taşınır; diğer parçalar değişmez.
            Son yerleşim denetlenir, hareket yolu veya dayanım hesaplanmaz.</p>
          {visible && gapAnchor?.history === history && gapAnchor.details.movingId === partId && !review
            && !anchor.axis && !anchor.side && !anchor.length && <button type="button" className="astral-pill"
              disabled={blocked || busy || reading}
              onClick={() => {
                if (!editTarget || anchorScope.current?.history !== history || anchorScope.current?.partId !== partId
                  || anchorScope.current?.review || anchorScope.current?.values !== EMPTY_ANCHOR) return;
                const values = anchorFromAppliedFaceGap(history, gapAnchor.details);
                if (!values) return;
                anchorScope.current = null;
                setAnchorDraft({ target: editTarget, values });
                setGapAnchor(null); setNotice("");
              }}>Aralığa bakan yüzü seç</button>}
          <label className="block">Boyutlandırma ekseni
            <select value={anchor.axis} onChange={event => changeAnchor("axis", event.currentTarget.value)}>
              <option value="">Eksen seç</option>
              {ANCHOR_RESIZE_AXES.map(axis => <option key={axis} value={axis}>{axis}</option>)}
            </select>
          </label>
          <label className="block">Sabit tutulacak yüz
            <select value={anchor.side} onChange={event => changeAnchor("side", event.currentTarget.value)}>
              <option value="">Yüz seç</option>
              <option value="min">Koordinatı küçük olan yüz</option>
              <option value="max">Koordinatı büyük olan yüz</option>
            </select>
          </label>
          <label className="block">Yeni uzunluk (2–200 mm)
            <input type="text" inputMode="decimal" maxLength={6} value={anchor.length}
              onChange={event => changeAnchor("length", event.currentTarget.value)} />
          </label>
          <button type="button" className="astral-pill" disabled={!anchor.axis || !anchor.side || !anchor.length.trim()}
            onClick={() => {
              if (anchorScope.current?.history !== history || anchorScope.current?.partId !== partId
                || anchorScope.current?.values !== anchor) return;
              const result = reviewPrimitiveAnchoredResize(history, partId, anchor.axis, anchor.side, anchor.length);
              setReview(result.kind === "ready" ? { source: "anchor-resize", plan: result.plan, details: result } : null);
              setNotice(result.kind === "ready" ? "" :
                result.kind === "precision" ? "Bu ölçüde yüzü 0,01 mm çözünürlükle sabit tutmak mümkün değil." :
                result.kind === "overlap" ? "Yeni boyut başka bir parçayla çakışıyor." :
                result.kind === "bounds" ? "Yeni parça merkezi ±250 mm sınırını aşıyor." :
                result.kind === "unchanged" ? "Kutu zaten bu uzunlukta." : "Eksen, yüz ve uzunluk seçimini kontrol et.");
            }}>Sabit yüzle boyutlandırmayı önizle</button>
        </fieldset>}
        <label className="block">Türkçe yüzey aralığı komutu
          <input type="text" maxLength={120} value={gapText} onChange={event => {
            setLocalGapText({ base: history, text: event.currentTarget.value }); setReview(null); setNotice("");
          }} />
        </label>
        <p>Örnek: “Seçili kutunun aralığını iki buçuk milimetre yap.” Hareket edecek kutuyu, sabit referansı,
          ekseni ve yönü seç. Bu metin tek başına modeli değiştirmez.</p>
        {gapText && (!activeBox || !faceGap.reference || !faceGap.axis || !faceGap.side) &&
          <p role="status">Önizleme için iki kutuyu, ekseni ve yönü seç.</p>}
        {activeBox && referenceBoxes.length > 0 && <fieldset disabled={blocked || !visible || busy || reading}>
          <legend>İki kutunun yüzey aralığını ayarla</legend>
          <p>Seçili kutu yalnızca belirtilen eksende hareket eder. Karşılıklı yüzeyler diğer iki eksende örtüşmeli.
            Son konum denetlenir; hareket yolu ve fiziksel dayanım hesaplanmaz.</p>
          <label className="block">Sabit kalacak referans kutusu
            <select value={faceGap.reference} onChange={event => changeFaceGap("reference", event.currentTarget.value)}>
              <option value="">Referans seç</option>
              {referenceBoxes.map(({ part, id, index }) => <option key={id} value={id}>Parça {index + 1}: {part.color} kutu</option>)}
            </select>
          </label>
          <label className="block">Boşluğun ölçüleceği eksen
            <select value={faceGap.axis} onChange={event => changeFaceGap("axis", event.currentTarget.value)}>
              <option value="">Eksen seç</option>
              {PRIMITIVE_AXES.map(axis => <option key={axis} value={axis}>{axis}</option>)}
            </select>
          </label>
          <label className="block">Seçili kutunun referansa göre yönü
            <select value={faceGap.side} onChange={event => changeFaceGap("side", event.currentTarget.value)}>
              <option value="">Yön seç</option><option value="positive">Artı yönü</option><option value="negative">Eksi yönü</option>
            </select>
          </label>
          <label className="block">Yüzeyler arası boşluk (0–50 mm)
            <input type="text" inputMode="decimal" maxLength={5} value={faceGap.gap} disabled={Boolean(gapText)}
              onChange={event => changeFaceGap("gap", event.currentTarget.value)} />
          </label>
          <button type="button" className="astral-pill" disabled={!faceGap.reference || !faceGap.axis || !faceGap.side || !(gapText || faceGap.gap.trim())} onClick={() => {
            if (!visible || blocked || busy || reading) return;
            const requestedGap = gapText ? parsePrimitiveFaceGapText(gapText) : faceGap.gap;
            if (requestedGap === null) {
              setReview(null); setNotice("Komutu kontrol et: aralık 0–50 mm olmalı."); return;
            }
            const result = reviewPrimitiveFaceGap(history, partId, faceGap.reference, faceGap.axis, faceGap.side, requestedGap);
            setReview(result.kind === "ready" ? { source: "face-gap", plan: result.plan, details: result } : null);
            setNotice(result.kind === "ready" ? "" : result.kind === "not-facing" ? "Yüzeyler diğer iki eksende örtüşmüyor."
              : result.kind === "precision" ? "Bu boşluk 0,01 mm çözünürlükte tam ayarlanamıyor."
              : result.kind === "bounds" ? "Yeni merkez ±250 mm sınırını aşıyor."
              : result.kind === "overlap" ? "Yeni konumda kutu başka bir parçayla çakışıyor."
              : result.kind === "no-change" ? "Kutular zaten bu konumda."
              : "Referans kutusunu, yönü ve boşluk değerini kontrol et.");
          }}>Yüzey aralığını önizle</button>
        </fieldset>}
        {hasSelectedBox && <fieldset className="space-y-2" disabled={blocked || !visible || busy || reading}>
          <legend>Kutuyu 90° döndür</legend>
          <p>Seçili kutu kendi merkezinde döner. Son yerleşim denetlenir; dönüş yolu denetlenmez.</p>
          <label className="block">Dönüş ekseni
            <select value={turnAxis} onChange={event => {
              if (!editTarget || blocked || !visible || busy || reading) return;
              turnApply.current = null;
              setTurnDraft({ target: editTarget, axis: event.currentTarget.value });
              setReview(null); setNotice("");
            }}>
              <option value="">Eksen seç</option>
              {PRIMITIVE_AXES.map(axis => <option key={axis} value={axis}>{axis}</option>)}
            </select>
          </label>
          <button type="button" className="astral-pill" disabled={!turnAxis} onClick={() => previewTurn(turnAxis)}>Çeyrek dönüşü önizle</button>
        </fieldset>}
        {partId && history.current.length < 4 && <fieldset className="space-y-2" disabled={blocked || !visible || busy || reading}>
          <legend>Simetrik kopya ekle</legend>
          <p>Referans parçanın merkezinden geçen bir düzlem seç. Kaynak ve referans yerinde kalır; kopya daha sonra bağımsız düzenlenir.</p>
          <label className="block">Simetri referansı
            <select value={mirror.reference} onChange={event => changeMirror("reference", event.currentTarget.value)}>
              <option value="">Referans seç</option>
              {history.current.map((shape, i) => primitivePartId(i) !== partId &&
                <option key={primitivePartId(i)} value={primitivePartId(i)}>Parça {i + 1}: {shape.color} {shape.kind}</option>)}
            </select>
          </label>
          <label className="block">Simetri düzlemine dik eksen
            <select value={mirror.axis} onChange={event => changeMirror("axis", event.currentTarget.value)}>
              <option value="">Eksen seç</option>
              {PRIMITIVE_AXES.map(axis => <option key={axis} value={axis}>{axis}</option>)}
            </select>
          </label>
          <button type="button" className="astral-pill" disabled={!mirror.axis || !mirror.reference}
            onClick={() => {
              if (!visible || blocked || busy || reading) return;
              mirrorApply.current = null;
              const result = reviewPrimitiveMirrorCopy(history, partId, mirror.reference, mirror.axis);
              setReview(result.kind === "ready" ? { source: "mirror-copy", plan: result.plan, details: result } : null);
              setNotice(result.kind === "ready" ? "" : result.kind === "same-position" ? "Parça merkezi zaten simetri düzleminde."
                : result.kind === "bounds" ? "Kopyanın merkezi ±250 mm sınırını aşıyor."
                : result.kind === "overlap" ? "Simetrik kopyanın dış sınırları bir parçayla çakışıyor."
                : "Simetri için farklı bir referans ve bir eksen seç.");
            }}>Simetrik kopyayı önizle</button>
          {(mirror.axis || mirror.reference) && <button type="button" className="astral-pill" onClick={() => {
            mirrorApply.current = null; setMirrorDraft(null); setNotice("");
            if (review?.source === "mirror-copy") setReview(null);
          }}>Simetri seçimini temizle</button>}
        </fieldset>}
        <details>
          <summary>Seçili parçanın kopyasını ekle</summary>
          {history.current.length >= 4 ? <p>Bu kompozisyon en fazla dört parça alır.</p> : <>
            <p>Kopyanın rengini ve ölçülerini koru. Yeni merkezini X, Y, Z sırasıyla milimetre cinsinden gir.
              Mevcut parçaların numaraları değişmez. Kopyanın dış sınırları diğer parçaların içine giremez.</p>
            <div className="flex flex-wrap gap-2">
              {(["X", "Y", "Z"] as const).map((axis, i) => <label key={axis}>Kopyanın {axis} merkezi (mm)
                <input type="text" inputMode="decimal" maxLength={7} className="block w-24" value={copyAxes[i]} disabled={!partId}
                  onChange={event => {
                    if (!editTarget || !partId) return;
                    const axes: [string, string, string] = [...copyAxes];
                    axes[i] = event.currentTarget.value;
                    cancelProjectRead(); setCopyDraft({ target: editTarget, axes }); setReview(null); setNotice("");
                  }} />
              </label>)}
            </div>
            <button type="button" className="astral-pill" disabled={!partId || !copyAxes.every(value => value.trim())}
              onClick={() => {
                if (blocked || !partId) return;
                cancelProjectRead();
                const result = reviewPrimitiveDuplicate(history, partId, copyAxes);
                if (result.kind === "ready") {
                  setReview({ plan: result.plan, source: "duplicate", partId, newId: result.newId });
                  setNotice("");
                } else {
                  setReview(null);
                  setNotice(result.kind === "overlap" ? "Kopyanın dış sınırları başka bir parçayla çakışıyor."
                    : "Kopya önizlenemedi. X, Y, Z merkezleri −250 ile 250 mm arasında olmalı.");
                }
              }}>Kopyayı önizle</button>
            {copyAxes.some(Boolean) && <button type="button" className="astral-pill" onClick={() => {
              setCopyDraft(null);
    setAnchorDraft(null); setNotice("");
              if (review?.source === "duplicate") setReview(null);
            }}>Kopya konumunu temizle</button>}
          </>}
        </details>
      </fieldset>
      <button type="button" className="astral-pill" disabled={busy} onClick={() => void download()}>
        {busy ? "Model hazırlanıyor…" : "Uygulanan modeli GLB olarak indir"}
      </button>
      <button type="button" className="astral-pill" disabled={blocked} onClick={downloadProject}>
        Uygulanan modeli düzenlenebilir proje olarak indir
      </button>
      {history.past.length > 0 && <button type="button" className="astral-pill" disabled={blocked || !visible} onClick={downloadHistory}>
        Modeli geçmişiyle indir ({Math.min(history.past.length, MAX_PORTABLE_UNDO)} adım)
      </button>}
    </section>}
    {!!history.past.length && <button type="button" className="astral-pill" onClick={() => commit(undoPrimitivePlan(history))}>
      Son uygulamayı geri al
    </button>}
  </section>;
}
