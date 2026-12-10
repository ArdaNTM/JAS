import { parseStackedShelfBrief, type StackedShelf } from "./spatial/stackedShelfBrief";
import OneWayRecordControl from "./components/OneWayRecordControl";
import ContinuousListenControl, { ContinuousRecognitionSkip } from "./components/ContinuousListenControl";
import { inspectToyArmBrief, parseToyArmPitch, parseToyArmChoice, resolveToyArmChoice,
  type ToyArmId, type ToyArmOperation, type ToyArmPitchOperation, type ToyArmQuestion } from "./components/toyArmOperation";
import { ToyArmClarification } from "./components/ToyArmClarification";
import { parseDecorativeReliefBrief, reliefTitle } from "./components/decorativeReliefBrief";
import AstralCore from "./components/AstralCore";
import AstralCaptureStop from "./components/AstralCaptureStop";
import AstralAtmosphere from "./components/AstralAtmosphere";
import AstralHomeUtility from "./components/AstralHomeUtility";
import { restoreAstralDisclosureFocus } from "./components/astralDisclosureFocus";
import { astralCapturePresentation } from "./components/astralCapturePresentation";
import { astralActivity, astralCrestCoversVoiceActivity } from "./spatial/astralActivity";
import { astralSignals } from "./components/astralSignals";
import { cutWithAstralFocus } from "./components/astralVoiceCutFocus";
import { astralAcousticStopNotice, astralCoreConnection, astralPresence, astralVoiceOutputNotice, crestOwnsActivityNotice, crestSessionWithReplay } from "./components/astralPresence";
import SystemDrawer, { type DrawerSection } from "./components/SystemDrawer";
import "./astral-hud.css";
import DynamicHologram3D from "./components/DeferredHologram3D";
import type { HologramControls, VisualizationModelId } from "./components/DynamicHologram3D";
import { parseDeskPlacementIntent } from "./components/officeDeskRevision";
import { hologramIntentStatus, parseHologramIntent, type HologramAction } from "./components/hologramIntent";
import LocalToyRobotProject from "./components/LocalToyRobotProject";
import LocalLampProject from "./components/LocalLampProject";
import { parseLampFinishBrief, previewLampFinish, confirmLampFinish, type LampFinishPlan, type LampFinishScope } from "./components/lampFinishBrief";
import { applyLampProject } from "./components/lampProject";
import ToyShoulderReview from "./components/ToyShoulderReview";
import { applyShoulderWidth } from "./components/toyShoulderAssembly";
import { changeToyRobot, parseToyRobotDesign, toyRobotTitle, type ToyRobotHistory } from "./components/toyRobotDesign";
import DeferredSceneBoundary from "./components/DeferredSceneBoundary";
import LampSurfaceReview from "./components/LampSurfaceReview";
import LampArrangementControls from "./components/LampArrangementControls";
import { parseLampDesign, changeLamp, lampSceneKey, lampRenderStyle, lampFinishLabel, lampBodyLength, lampPartLabel, formatShadeWidth, LAMP_BODY_LENGTH, SHADE_WIDTH, type LampArrangement, type LampDesign, type LampHistory } from "./components/lampDesign";
import { isCreativeModel } from "./components/creativeSceneKind";
import { describeSceneFileRequest, parseSceneFileRequest } from "./spatial/sceneFileRequest";
import CapabilityWorkbench from "./components/CapabilityWorkbench";
import CapabilityAndToolCenter from "./components/CapabilityAndToolCenter";
import { replaceWaitingVoiceTurn, type WaitingVoiceTurn } from "./voice/replacementVoiceTurn";
import { createVoiceContextFence, pairedConversationHistory, pruneIncompleteVoicePair, type IncompleteVoiceReason } from "./voice/replyContextClaims";
import { createAcousticAnswerReplay, isAcousticAnswerReplay, type ScopedAcousticReplay } from "./voice/acousticAnswerReplay";
import ChatTranscript, { type ChatTurn } from "./components/ChatTranscript";
import EvolutionReviewPanel from "./components/EvolutionReviewPanel";
import SemanticIntentReview from "./components/SemanticIntentReview";
import { parseLocalPanelIntent } from "./components/localPanelIntent";
import { canonicalReviewedPrimitivePlan, parsePrimitiveFaceGapText, parsePrimitiveAxisOffsetText, parsePrimitiveQuarterTurnText, type ScopedAxisOffsetText, type ScopedQuarterTurnText, type ScopedFaceGapText, type ScopedPrimitiveVoicePart } from "./spatial/primitiveVoicePlan";
import { emptyPlanHistory, type PlanHistory } from "./spatial/localPrimitivePlan";
import type { ShelfDimensionCommand } from "./spatial/deskShelfCommand";
import LocalAsteroidPreview from "./components/LocalAsteroidPreview";
import { isAsteroidPreviewRequest } from "./spatial/asteroidFlight";
import LocalDocumentPreview from "./components/LocalDocumentPreview";
import ScheduleDraftPreview from "./components/ScheduleDraftPreview";
import { useDiskWarning } from "./automation/useDiskWarning";
import { useSessionReminder } from "./automation/useSessionReminder";
import LocalCalendarPreview from "./components/LocalCalendarPreview";
import LocalMailReview from "./components/LocalMailReview";
import LocalReplyPreview from "./components/LocalReplyPreview";
import LocalTaskPreview from "./components/LocalTaskPreview";
import DuckingPreview from "./components/DuckingPreview";
import LocalRoutePreview from "./components/LocalRoutePreview";
import LocalModelReadiness from "./components/LocalModelReadiness";
import LocalParallelResearch from "./components/LocalParallelResearch";
import DeviceInventoryPreview from "./components/DeviceInventoryPreview";
import LocalPluginManifest from "./components/LocalPluginManifest";
import LocalPatchReview from "./components/LocalPatchReview";
import StageCControlPanel from "./components/StageCControlPanel";
import { lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";

import {
  AuraApiError,
  createTask,
  generateTaskPlan,
  getHealth,
  getTask,
  getUIContract,
  runSelfDiscovery,
  getContinuousEvolutionStatus, setContinuousEvolution,
  type ContinuousEvolutionStatus,
  type HealthResponse,
  type TaskStep,
} from "./api/client";
import {
  captureToSessionState,
  operationToSessionState,
  sessionStateLabel,
  type VoiceSessionState,
} from "./voice/sessionState";

import AuraVoiceComposer from "./components/AuraVoiceComposer";
import { astralDraftCanSubmit } from "./components/astralDraftLimits";
import LocalNavigationHelp from "./components/LocalNavigationHelp";
import VoiceTranscriptReview from "./components/VoiceTranscriptReview";
import { appendReviewedText, stageVoiceReview, voiceHudShortcut, type ReviewedTranscript, type VoiceCaptureSource, type VoiceHudShortcut } from "./voice/reviewTranscript";
import { useSpeechReplay } from "./voice/useSpeechReplay";
import SpeechReplayRetryOptions from "./components/SpeechReplayRetryOptions";
import SpeechReplaySegments from "./components/SpeechReplaySegments";
import { useAuraVoice } from "./voice/useAuraVoice";
import { useContinuousAuraVoice } from "./voice/useContinuousAuraVoice";
import { useFullDuplexAura } from "./voice/useFullDuplexAura";
import FullDuplexPanel from "./FullDuplexPanel";
import type { AcousticTurnTrace } from "./voice/acousticTurnTrace";
import type { AcousticReplyCapture, ConversationReplyProbe, ConversationReplyTiming } from "./voice/conversationReplyTiming";
import AuraJarvisBridge from "./AuraJarvisBridge";
import { useTaskEvents } from "./hooks/useTaskEvents";
import { useEventAnnouncements } from "./voice/useEventAnnouncements";

const LocalImageStudio = lazy(() => import("./components/LocalImageStudio"));
const LampHorizontalSection = lazy(() => import("./components/LampHorizontalSection"));

const projectionMessages: Record<HologramAction, string> = {
  "zoom-in": "3B görünüm yakınlaştırıldı.",
  "zoom-out": "3B görünüm uzaklaştırıldı.",
  "rotate-left": "3B model sola döndürüldü.",
  "rotate-right": "3B model sağa döndürüldü.",
  split: "Sahne parçalarına ayrıldı.", assemble: "Sahne parçaları birleştirildi.",
  reset: "Kamera başlangıç görünümüne döndü.", "pause-animation": "Motor animasyonu duraklatıldı.",
  "resume-animation": "Motor animasyonu devam ediyor.", "show-flow": "Temsili enerji akışı açık.",
  "hide-flow": "Temsili enerji akışı kapalı.",
};

function makeId(): string {
  return crypto.randomUUID?.() ?? `task-${Date.now()}`;
}

function durumMetni(value: string): string {
  const labels: Record<string, string> = {
    ok: "tamam",
    healthy: "sağlıklı",
    ready: "hazır",
    running: "çalışıyor",
    connected: "bağlı",
    configured: "yapılandırıldı",
    unknown: "bilinmiyor",
    not_configured: "yapılandırılmadı",
    disabled: "devre dışı",
    stopped: "durduruldu",
    offline: "çevrimdışı",
    standby: "beklemede",
    queued: "kuyrukta",
    processing: "işleniyor",
    planning: "planlanıyor",
    executing: "yürütülüyor",
    succeeded: "başarılı",
    failed: "başarısız",
    cancelled: "iptal edildi",
    timed_out: "zaman aşımına uğradı",
    awaiting_approval: "onay bekliyor",
    pending_approval: "onay bekliyor",
    error: "hata",
    idle: "boşta",
  };
  return labels[value.toLowerCase()] ?? value;
}

function StatusItem({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const online = [
    "ok",
    "healthy",
    "ready",
    "running",
    "connected",
  ].includes(value.toLowerCase());

  return (
    <div className="flex items-center justify-between border-b border-cyan-950/60 py-2">
      <span className="text-[9px] tracking-[.18em] text-slate-500">
        {label}
      </span>

      <span className="flex items-center gap-2 text-[9px] uppercase tracking-[.12em] text-cyan-300">
        <span
          className={[
            "h-1.5 w-1.5 rounded-full",
            online
              ? "bg-cyan-300 shadow-[0_0_10px_rgba(103,232,249,.9)]"
              : "bg-amber-400",
          ].join(" ")}
        />
        {value}
      </span>
    </div>
  );
}
/*  */






function ContinuousEvolutionQuickControl() {
  const [status, setStatus] = useState<ContinuousEvolutionStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      void getContinuousEvolutionStatus().then(result => {
        if (mounted) setStatus(result);
      }).catch(() => { if (mounted) setStatus(null); });
    };
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);
  const toggle = async () => {
    if (!status || busy) return;
    setBusy(true);
    try {
      setStatus(await setContinuousEvolution(status.state !== "RUNNING"));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sürekli mod kullanılamıyor");
    } finally {
      setBusy(false);
    }
  };
  return <div className="flex items-center gap-2">
    <button type="button"
      aria-label="Kendini Geliştirme: sürekli MCP yetenek keşfini aç veya kapat"
      aria-pressed={status?.state === "RUNNING"}
      disabled={busy || !status}
      title={error || "Sürekli MCP keşfi; yeni yetenekler Owner izni ve bağımsız attestasyon gerektirir"}
      onClick={() => void toggle()}
      className={"rounded border px-3 py-2 text-[9px] disabled:opacity-50 " +
        (status?.state === "RUNNING" ? "border-cyan-400 text-cyan-200" :
         "border-cyan-950 text-slate-400")}>
      <span className={status?.state === "RUNNING" ? "animate-pulse" : ""}>
        {status?.state === "RUNNING" ? "● " : "○ "}
      </span>
      KENDİNİ GELİŞTİRME
    </button>
    {status && <span role="status" className="text-[9px] tracking-normal text-cyan-400">
      {status.scanned_candidates} taranan · {status.queued_packages} kuyrukta · {status.active_count} aktif
    </span>}
    {error && <span role="alert" className="max-w-36 truncate text-amber-300" title={error}>
      İŞLEM BAŞARISIZ
    </span>}
  </div>;
}

export default function App() {
  const localReminder = useSessionReminder();
  const diskWarning = useDiskWarning();
  const [mainView, setMainView] = useState<"capabilities" | "hud">("hud");
  const capabilityHeading = useRef<HTMLHeadingElement>(null);
  const focusCapabilityView = useRef(false);
  useLayoutEffect(() => {
    if (mainView !== "capabilities" || !focusCapabilityView.current) return;
    focusCapabilityView.current = false;
    capabilityHeading.current?.focus();
  }, [mainView]);
  const [drawer, setDrawer] = useState(false);
  const [drawerSection, setDrawerSection] = useState<DrawerSection>("system");
  const drawerReturnFocus = useRef<HTMLElement | null>(null);
  function showDrawer(section: DrawerSection = "system", restoreFocusTo?: HTMLElement | null) {
    if (section !== "image") setStackedShelfVoice(null);
    if (!drawer) drawerReturnFocus.current = restoreFocusTo ?? null;
    setDrawerSection(section); setDrawer(true);
  }
  useEffect(() => {
    if (drawer) return;
    const opener = drawerReturnFocus.current;
    drawerReturnFocus.current = null;
    // The disappearing crest shortcut is not a valid native return target.
    restoreAstralDisclosureFocus(opener);
  }, [drawer]);
  const [primitiveVoiceInput, setPrimitiveVoiceInput] = useState<string | null>(null);
  const [primitiveHistory, setPrimitiveHistory] = useState(emptyPlanHistory);
  const primitiveHistoryRef = useRef(primitiveHistory);
  const [primitiveVoicePart, setPrimitiveVoicePart] = useState<ScopedPrimitiveVoicePart | null>(null);
  const [faceGapText, setFaceGapText] = useState<ScopedFaceGapText | null>(null);
  const [axisOffsetText, setAxisOffsetText] = useState<ScopedAxisOffsetText | null>(null);
  const [quarterTurnText, setQuarterTurnText] = useState<ScopedQuarterTurnText | null>(null);
  const consumeQuarterTurnText = useCallback((draft: ScopedQuarterTurnText) => {
    setQuarterTurnText(current => current === draft ? null : current);
  }, []);
  const consumeAxisOffsetText = useCallback((draft: ScopedAxisOffsetText) => {
    setAxisOffsetText(current => current === draft ? null : current);
  }, []);
  const consumeFaceGapText = useCallback((draft: ScopedFaceGapText) => {
    setFaceGapText(current => current === draft ? null : current);
  }, []);
  const commitPrimitiveHistory = useCallback((history: PlanHistory) => {
    primitiveHistoryRef.current = history;
    setPrimitiveHistory(history);
  }, []);
  const [shelfVoiceInput, setShelfVoiceInput] = useState<ShelfDimensionCommand | null>(null);
  const [stackedShelfVoice, setStackedShelfVoice] = useState<StackedShelf | null>(null);
  const dropStackedShelfVoice = useCallback(() => setStackedShelfVoice(null), []);
  const consumeStackedShelfVoice = useCallback((draft: StackedShelf) => {
    setStackedShelfVoice(current => current === draft ? null : current);
  }, []);
  const closeDrawer = useCallback(() => {
    setAxisOffsetText(null); setQuarterTurnText(null);
    setStackedShelfVoice(null); setShelfVoiceInput(null); setPrimitiveVoiceInput(null); setPrimitiveVoicePart(null); setFaceGapText(null); setDrawer(false);
  }, []);
  const consumePrimitiveVoicePart = useCallback((input: ScopedPrimitiveVoicePart) => {
    setPrimitiveVoicePart(current => current === input ? null : current);
  }, []);
  const consumePrimitiveVoiceInput = useCallback((input: string) => {
    setPrimitiveVoiceInput(current => current === input ? null : current);
  }, []);
  const [speechEnabled, setSpeechEnabled] = useState(true);
  const [llmOffline, setLlmOffline] = useState(false);
  const [audioEnergy, setAudioEnergy] = useState(0);
  const [micEnergy, setMicEnergy] = useState(0);
  const executionRef = useRef(false);
  const [chatHistory, setChatHistory] = useState<ChatTurn[]>([]);
  const visibleChatHistory = useMemo(() => chatHistory.filter(turn => !turn.acousticSessionId), [chatHistory]);
  const privateReplySessionRef = useRef<string | null>(null);
  const waitingVoiceTurn = useRef<WaitingVoiceTurn | null>(null);
  const voiceContextFence = useRef(createVoiceContextFence());
  const acousticAnswerReplay = useRef(createAcousticAnswerReplay());
  const [localAcousticReplay, setLocalAcousticReplay] = useState<ScopedAcousticReplay>();
  useEffect(() => { voiceContextFence.current.releaseRenderedAdmissions(chatHistory); }, [chatHistory]);
  const [assistantHistory, setAssistantHistory] = useState<Array<{role: "user" | "assistant"; content: string}>>([]);
  const activeReplyId = useRef<string | null>(null);
  const visibleReplyProbeRef = useRef<ConversationReplyProbe | undefined>(undefined);
  const [replyProbe, setReplyProbe] = useState<ConversationReplyProbe>();
  const [voiceReplyNotice, setVoiceReplyNotice] = useState<string | null>(null);
  const [replyMeasurement, setReplyMeasurement] = useState<{ probe: ConversationReplyProbe; timing: ConversationReplyTiming } | null>(null);
  const [turnTraceMeasurement, setTurnTraceMeasurement] = useState<{ probe: ConversationReplyProbe; trace: AcousticTurnTrace } | null>(null);
  const handleTurnTrace = useCallback((probe: ConversationReplyProbe, trace: AcousticTurnTrace) => {
    if (activeReplyId.current !== probe.replyId || visibleReplyProbeRef.current !== probe) return;
    setTurnTraceMeasurement({ probe, trace });
  }, []);
  const handleReplyTiming = useCallback((probe: ConversationReplyProbe, timing: ConversationReplyTiming | null) => {
    if (activeReplyId.current !== probe.replyId || visibleReplyProbeRef.current !== probe) return;
    setReplyMeasurement(timing ? { probe, timing } : null);
  }, []);
  const handleVoiceLimit = useCallback((probe: ConversationReplyProbe, completePrefix: string) => {
    if (activeReplyId.current !== probe.replyId || visibleReplyProbeRef.current !== probe) return;
    if (!voiceContextFence.current.retire(probe.replyId)) return;
    // Private responses need no display prefix. For older visible voice,
    // retain only the complete text, without adding it back to model history.
    setChatHistory(current => pruneIncompleteVoicePair(current, probe.replyId, completePrefix));
  }, []);
  const handleVoiceContextReady = useCallback((probe: ConversationReplyProbe, spokenText: string,
    replaySegments: readonly string[] | null) => {
    if (!voiceContextFence.current.admit(probe.replyId, spokenText)) return;
    if (probe.acousticCapture && visibleReplyProbeRef.current === probe && activeReplyId.current === probe.replyId) {
      acousticAnswerReplay.current.complete(probe.sessionId, probe.replyId, replaySegments);
    }
    setChatHistory(current => current.map(turn => turn.conversationReplyId === probe.replyId
      ? { ...turn, voiceContext: "ready",
          ...(turn.id === probe.replyId ? { voiceContextText: spokenText } : {}) }
      : turn));
  }, []);
  const handleVoiceIncomplete = useCallback((probe: ConversationReplyProbe, reason: IncompleteVoiceReason) => {
    // Reply ids come from the bridge and its exact playback tickets. A late
    // old ticket never changes the active reply's lifecycle or content.
    if (!voiceContextFence.current.retire(probe.replyId)) return;
    setChatHistory(current => pruneIncompleteVoicePair(current, probe.replyId, reason === "cut"
      ? "Sesli yanıt kesildi." : "Sesli yanıt tamamlanamadı."));
  }, []);
  const handlePrivateModelActivity = useCallback((replyId: string) => {
    if (activeReplyId.current === replyId && privateReplySessionRef.current) setLlmOffline(false);
  }, []);
  const handleAssistantDelta = useCallback((delta: string, replyId?: string | null) => {
    if (!replyId || activeReplyId.current !== replyId) return;
    setLlmOffline(false);
    // A private voice turn never needs an unspoken transcript, even if a
    // renderer did not negotiate the newer first-clip evidence.
    if (privateReplySessionRef.current) return;
    setChatHistory((current) => current.map((turn) =>
      turn.id === replyId && voiceContextFence.current.acceptsDelta(turn) ? { ...turn, content: turn.content + delta } : turn
    ));
  }, []);
  const [researchOutput, setResearchOutput] =
    useState<unknown>(null);

  const [assistantDirective, setAssistantDirective] =
    useState("");

  const [assistantRequestId, setAssistantRequestId] =
    useState(0);

  const [ambientPaused, setAmbientPaused] = useState(false);
  const [composerMode, setComposerMode] = useState<"chat" | "task">("chat");
  const [chatDraft, setChatDraft] = useState("");
  const [voiceTaskDraft, setVoiceTaskDraft] = useState(false);
  const [conversationOnly, setConversationOnly] = useState(false);
  const conversationPending = useRef(false);
  const [command, setCommand] = useState("");
  const [taskDraftOffer, setTaskDraftOffer] = useState<{ candidate: string; previous: string } | null>(null);
  const visibleTaskDraftOffer = composerMode === "task" && taskDraftOffer?.previous === command ? taskDraftOffer : null;
  const commandInputRef = useRef<HTMLTextAreaElement>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const composerToggleRef = useRef<HTMLButtonElement>(null);
  const composerCloseRef = useRef<HTMLButtonElement>(null);
  const composerOpenerRef = useRef<HTMLElement | null>(null);
  const composerFocusRequested = useRef(false);
  const composerReturnFocusRequested = useRef(false);
  function openComposer() {
    revealComposer(false);
  }
  function revealComposer(afterModeOrViewChange: boolean) {
    if (!composerOpen) {
      composerOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      composerFocusRequested.current = true;
      setComposerOpen(true);
    } else if (afterModeOrViewChange) {
      composerFocusRequested.current = true;
    } else {
      (commandInputRef.current?.disabled ? composerCloseRef.current : commandInputRef.current)?.focus();
    }
  }
  function openComposerAtMode(mode: "chat" | "task") {
    revealComposer(composerMode !== mode || mainView !== "hud");
    setComposerMode(mode);
  }
  function openComposerFrom(opener: HTMLElement | null) {
    openComposer();
    if (!composerOpen && opener) composerOpenerRef.current = opener;
  }
  function closeComposer(latch?: HTMLButtonElement) {
    // When the persistent latch itself closes the panel, it remains the
    // actionable control. Escape or the interior close button still return
    // to the opener that launched the writing surface.
    if (latch) composerOpenerRef.current = latch;
    composerFocusRequested.current = false;
    composerReturnFocusRequested.current = true;
    setComposerOpen(false);
  }
  useLayoutEffect(() => {
    if (composerOpen || !composerReturnFocusRequested.current) return;
    composerReturnFocusRequested.current = false;
    const opener = composerOpenerRef.current;
    composerOpenerRef.current = null;
    // The collapse changes both layout and scroll bounds. Re-evaluate only
    // afterwards, and reveal the new focus if the magnified viewport clips it.
    restoreAstralDisclosureFocus(opener, "center-clipped");
    if (!opener || document.activeElement !== opener) {
      restoreAstralDisclosureFocus(composerToggleRef.current, "center-clipped");
    }
  }, [composerOpen]);
  useLayoutEffect(() => {
    if (!composerOpen || !composerFocusRequested.current) return;
    composerFocusRequested.current = false;
    (commandInputRef.current?.disabled ? composerCloseRef.current : commandInputRef.current)?.focus();
  }, [composerOpen, composerMode, mainView]);

  function prepareTaskDraft(candidate: string) {
    if (blocked || !astralDraftCanSubmit(candidate)) return;
    if (candidate === command) {
      setTaskDraftOffer(null);
    } else if (command.trim()) {
      // Preserve the draft (including its undo/selection) until asked to replace it.
      setTaskDraftOffer({ candidate, previous: command });
    } else {
      setTaskDraftOffer(null);
      setCommand(candidate);
      setVoiceTaskDraft(false);
    }
    openComposerAtMode("task");
    setMainView("hud");
  }

  function resolveTaskDraftOffer(replace: boolean) {
    if (!visibleTaskDraftOffer || blocked) return;
    if (replace) {
      setCommand(visibleTaskDraftOffer.candidate);
      setVoiceTaskDraft(false);
    }
    setTaskDraftOffer(null);
    commandInputRef.current?.focus();
  }

  const [voiceReview, setVoiceReview] = useState<(ReviewedTranscript & { primitiveBase: PlanHistory }) | null>(null);
  const [replayRate, setReplayRate] = useState(1);
  const stageTranscript = useCallback((value: string, source: VoiceCaptureSource) => {
    const primitiveBase = primitiveHistoryRef.current;
    setVoiceReview(pending => {
      if (pending) return pending;
      const next = stageVoiceReview(null, value, source);
      return next ? { ...next, primitiveBase } : null;
    });
  }, []);
  const [toyRobotHistory, setToyRobotHistory] = useState<ToyRobotHistory | null>(null);
  type ArmClarification = { revision: ToyRobotHistory; question: ToyArmQuestion };
  type ToyPitchReview = { revision: ToyRobotHistory; operation: ToyArmPitchOperation };
  const [toyPitchReview, setToyPitchReview] = useState<ToyPitchReview | null>(null);
  const pendingToyPitch = useRef<ToyPitchReview | null>(null);
  const activeToyPitch = useRef<ToyRobotHistory | null>(null);
  const [armQuestion, setArmQuestion] = useState<ArmClarification | null>(null);
  const pendingArm = useRef<ArmClarification | null>(null);

  const [lampHistory, setLampHistory] = useState<LampHistory | null>(null);
  const lampDesign = lampHistory?.current;
  const lampSceneState = useMemo(() => lampDesign ? { modelId: "lamp-v1" as const, design: lampDesign } : undefined, [lampDesign]);
  const [hologramTarget, setHologramTarget] = useState("");
  const workspaceActionsRef = useRef<HTMLDivElement>(null);
  const workspaceFocusRequest = useRef<"enter" | "return" | null>(null);
  useLayoutEffect(() => {
    if (hologramTarget && workspaceFocusRequest.current === "enter" && workspaceActionsRef.current) {
      workspaceFocusRequest.current = null;
      workspaceActionsRef.current.focus();
    } else if (!hologramTarget && workspaceFocusRequest.current === "return") {
      workspaceFocusRequest.current = null;
      const writer = commandInputRef.current?.disabled ? composerCloseRef.current : commandInputRef.current;
      (composerOpen ? writer : composerToggleRef.current)?.focus();
    }
  }, [hologramTarget, composerOpen]);
  const toyDesign = toyRobotHistory?.current;
  const toySceneState = useMemo(() => toyDesign ? { modelId: "toy-robot-v1" as const, design: toyDesign } : undefined, [toyDesign]);
  const hologramControls = useRef<HologramControls>(null);
  const [localSceneStatus, setLocalSceneStatus] = useState("");
  const [hologramModelId, setHologramModelId] =
    useState<VisualizationModelId>("procedural-object-v1");
  const [plan, setPlan] = useState<TaskStep[]>([]);
  const [health, setHealth] =
    useState<HealthResponse | null>();

  const [systemState, setSystemState] =
    useState<"idle" | "thinking" | "executing">("idle");

  const [taskState, setTaskState] =
    useState("BEKLEMEDE");

  const [taskId, setTaskId] =
    useState<string | null>(null);

  const [error, setError] =
    useState<string | null>(null);

  const [sessionState, setSessionState] =
    useState<VoiceSessionState>("idle");

  const { events, connected: eventsConnected } =
    useTaskEvents(taskId);

  const liveEvents = events.slice(-8).reverse();
  const sources = liveEvents.filter((event) =>
    /source|research|search/i.test(event.event ?? event.type ?? ""),
  );
  const approvals = liveEvents.filter((event) =>
    /approval|permission|authoriz/i.test(event.event ?? event.type ?? ""),
  );

  const [telemetry, setTelemetry] =
    useState<string[]>([]);

  const voice = useAuraVoice((directive) => stageTranscript(directive, "microphone"));
  const continuousVoice = useContinuousAuraVoice((directive) => stageTranscript(directive, "continuous"));

  const fullDuplex = useFullDuplexAura(
    (directive, liveConversation, source, capture) => {
      if (source === "acoustic") return capture ? sendConversation(directive, "live", true, capture)
        : sendConversation(directive, "live", true);
      if ((!liveConversation || !sendConversation(directive, "live"))) {
        stageTranscript(directive, "full-duplex");
      }
    },
    (status) => {
      if (status === "speaking") setSessionState("speaking");
      else if (status === "listening") setSessionState(current => current === "processing" || current === "responding" || current === "awaiting_approval" ? current : "listening");
      else if (status === "idle") setSessionState("idle");
      else if (status === "error") setSessionState("error");
    },
    () => {
      if (drawer || blocked || mainView !== "hud" || voiceReview) return false;
      openComposerAtMode("chat");
      return true;
    },
  );

  useEffect(() => {
    const id = fullDuplex.sessionId;
    acousticAnswerReplay.current.keepOnlySession(id);
    setLocalAcousticReplay(current => current?.sessionId === id ? current : undefined);
    voiceContextFence.current.clearAdmissionPreviews();
    if (!id) setVoiceReplyNotice(null);
    setChatHistory(turns => {
      const current = turns.filter(turn => !turn.acousticSessionId || turn.acousticSessionId === id);
      return current.length === turns.length ? turns : current;
    });
    if (privateReplySessionRef.current && privateReplySessionRef.current !== id) {
      if (waitingVoiceTurn.current?.sessionId === privateReplySessionRef.current) {
        waitingVoiceTurn.current = null;
        conversationPending.current = false;
      }
      privateReplySessionRef.current = null;
      activeReplyId.current = null;
      setAssistantHistory([]);
      setAssistantDirective("");
    }
  }, [fullDuplex.sessionId]);

  const validReplyProbe = fullDuplex.conversationActive && replyProbe?.sessionId === fullDuplex.sessionId
    && replyProbe?.replyId === activeReplyId.current ? replyProbe : undefined;
  visibleReplyProbeRef.current = validReplyProbe;
  const visibleReplyTiming = validReplyProbe && replyMeasurement?.probe === validReplyProbe ? replyMeasurement.timing : null;
  const visibleTurnTrace = validReplyProbe && validReplyProbe === turnTraceMeasurement?.probe
    ? turnTraceMeasurement.trace : null;
  useEffect(() => {
    setTurnTraceMeasurement(current => fullDuplex.conversationActive && current?.probe.sessionId === fullDuplex.sessionId ? current : null);
    setReplyProbe(current => fullDuplex.conversationActive && current?.sessionId === fullDuplex.sessionId ? current : undefined);
    setReplyMeasurement(current => fullDuplex.conversationActive && current?.probe.sessionId === fullDuplex.sessionId ? current : null);
  }, [fullDuplex.conversationActive, fullDuplex.sessionId]);

  const handleVoiceStatus = useCallback((
    status: "processing" | "ready" | "speaking" | "partial" | "interrupted" | "error",
    errorMessage?: string,
    degraded?: boolean,
    replyId?: string | null,
  ) => {
    if (!replyId || activeReplyId.current !== replyId) return;
    if (status === "ready" || status === "partial" || status === "interrupted" || status === "error") {
      conversationPending.current = false;
      waitingVoiceTurn.current = null;
    }
    if (status === "error") setLlmOffline(Boolean(degraded));
    if (status === "speaking") setLlmOffline(false);
    setSessionState(status === "ready" || status === "partial" || status === "interrupted" ? "idle" : status);
    if (status === "processing") setVoiceReplyNotice(null);
    if (status === "partial") {
      setSystemState("idle");
      setTaskState("HAZIR");
      setError(null);
      setVoiceReplyNotice(errorMessage ?? "Sesli yanıt kısa kesildi.");
      pushTelemetry("SESLİ YANIT KISA KESİLDİ");
    }
    if (status === "ready") {
      setSystemState("idle");
      setTaskState("HAZIR");
      setError(null);
      pushTelemetry("ASİSTAN YANITI TAMAMLANDI · HAZIR");
    }
    if (status === "interrupted") {
      setSystemState("idle");
      setTaskState("HAZIR");
      setError(null);
      setVoiceReplyNotice(null);
      pushTelemetry("ASİSTAN YANITI KESİLDİ");
    }
    if (status === "error") {
      setChatHistory(current => current.map(turn => turn.id === replyId && !turn.content
        ? { ...turn, content: errorMessage ?? "Yerel model yanıtı alınamadı." }
        : turn));
      // A successful task can still fail while generating or playing its answer.
      // Keep the task summary and lifecycle state consistent with that failure.
      setTaskState("ERROR");
      setSystemState("idle");
      setSessionState("error");
      setError(errorMessage ?? "Sesli yanıt tamamlanamadı. Hata ayrıntılarını inceleyip yeniden deneyin.");
      pushTelemetry("ASİSTAN YANITI BAŞARISIZ");
    }
  }, []);

  useEffect(() => {
    const update = (event: Event) => setAudioEnergy(Number((event as CustomEvent<number>).detail) || 0);
    window.addEventListener("aura:audio-energy", update);
    return () => window.removeEventListener("aura:audio-energy", update);
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => setMicEnergy(Math.max(continuousVoice.amplitudeRef.current, fullDuplex.amplitudeRef.current)), 70);
    return () => clearInterval(timer);
  }, [continuousVoice.amplitudeRef, fullDuplex.amplitudeRef]);
  const captureSessionState = captureToSessionState(voice.state);
  const visibleSessionState =
    captureSessionState === "listening" ||
    (captureSessionState === "processing" && sessionState === "idle") ||
    (captureSessionState === "error" && sessionState === "idle")
      ? captureSessionState
      : fullDuplex.speaking ? "speaking" : (continuousVoice.active || fullDuplex.active) && sessionState === "idle" ? "listening" : sessionState;

  const sessionBusy =
    visibleSessionState === "processing" ||
    visibleSessionState === "responding" ||
    visibleSessionState === "speaking" ||
    visibleSessionState === "awaiting_approval";

  useEffect(() => {
    if (systemState !== "idle" || sessionBusy) {
      continuousVoice.stop();
    }
  }, [systemState, sessionBusy, continuousVoice.stop]);

  useEffect(() => {
    let mounted = true;

    let issuedProbe = 0;
    let latestObservation = 0;
    const refresh = async () => {
      const probe = ++issuedProbe;
      let observation: HealthResponse | null = null;
      try {
        observation = await getHealth();
      } catch {
        // This probe did not establish Core health.
      }
      // A newer response can arrive while a previous request is still in
      // flight. The older observation cannot undo what was learned later.
      if (mounted && probe > latestObservation) {
        latestObservation = probe;
        setHealth(observation);
      }
    };

    void refresh();

    void getUIContract().then((contract) => {
      if (mounted) {
        setTelemetry((current) => [
          `ARAYÜZ SÖZLEŞMESİ v${contract.contract_version} HAZIR`,
          ...current,
        ].slice(0, 8));
      }
    }).catch((cause: unknown) => {
      if (mounted) {
        const message = cause instanceof AuraApiError
          ? `${cause.message}${cause.requestId ? ` (istek kimliği: ${cause.requestId})` : ""}`
          : "Arayüz-Core sözleşmesi alınamadı.";
        setError(message);
        setSessionState("error");
      }
    });

    const timer = window.setInterval(
      () => void refresh(),
      5000,
    );

    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, []);

  function pushTelemetry(message: string) {
    setTelemetry((current) => [
      message,
      ...current,
    ].slice(0, 8));
  }

  async function executeDirective(
    directive: string,
  ) {
    const text = directive.trim();

    if (!text || executionRef.current || sessionBusy || systemState !== "idle") return;
    executionRef.current = true;
    privateReplySessionRef.current = null;
    setConversationOnly(false);
    setLocalSceneStatus("");
    setHologramTarget("");
    setLampHistory(null);
    setToyRobotHistory(null);
    setAssistantHistory(visibleChatHistory.filter((turn) =>
      (turn.role === "user" || turn.role === "assistant") && voiceContextFence.current.accepts(turn) && voiceContextFence.current.contextText(turn).trim()
    ).slice(-8).map((turn) => ({ role: turn.role as "user" | "assistant", content: voiceContextFence.current.contextText(turn).slice(0, 4000) })));
    setChatHistory((current) => [...current, { id: makeId(), role: "user" as const, content: text }].slice(-40));
    setError(null);
    setSessionState("processing");
    setSystemState("thinking");
    setTaskState("PLANLANIYOR");

    pushTelemetry(
      `DİREKTİF ALINDI: ${text}`,
    );

    try {
      let generated = await generateTaskPlan(text);
      let projection: { target: string; model: VisualizationModelId } | null = null;

      if (generated.resource_scope === "local-discovery" && generated.steps.length === 0) {
        setTaskId(null);
        setPlan([]);
        setResearchOutput(null);
        setSystemState("executing");
        setTaskState("GITHUB KEŞFİ");
        try {
          const found = await runSelfDiscovery();
          const descriptions = found.items.slice(0, 9).map((item) => [
            "**" + item.repository + "** · ⭐ " +
              (typeof item.stars === "number" ? item.stars : "bilinmiyor") +
              " · Lisans: " + item.license,
            item.description,
            "AURA'ya katkısı: " + item.capability_hint,
            item.url,
            "Paket: " + (item.package_status ?? "Staging bekleniyor") +
              (item.package_error ? " — " + item.package_error : ""),
            "Durum: Owner Control Plane inceleme kuyruğunda (aktivasyon yapılmadı).",
          ].join("\n"));
          const stagingFailures = (found.staging_rejected ?? []).map((failure) =>
            "⚠ Staging reddedildi: " + failure.repository + " — " + failure.reason
          );
          const warnings = (found.failed_queries ?? []).map((failure) =>
            "⚠ GitHub sorgusu başarısız: " + failure.query +
            " — " + failure.reason
          );
          const reply = [
            found.partial
              ? "SelfDiscoveryEngine GitHub taraması kısmen tamamlandı; başarılı sorguların gerçek sonuçları kaydedildi."
              : "SelfDiscoveryEngine gerçek GitHub Public Search taramasını tamamladı.",
            "Yeni öneri: " + (found.new_count ?? 0) +
              " · Kalıcı öneri kuyruğu: " + found.proposal_count,
            "Staging denemesi: " + (found.staging_attempted ?? 0) +
              " · İndirilen: " + (found.staged_count ?? 0) +
              " · Statik doğrulanan: " + (found.verified_count ?? 0) +
              " · Toplam hazır paket: " + (found.static_ready_count ?? 0),
            ...stagingFailures,
            ...warnings,
            ...descriptions,
            descriptions.length === 0
              ? "Bu canlı taramada lisans ve yerel çalışabilirlik filtresini geçen repo bulunamadı."
              : "Repo kayıtları GitHub metadata/README kanıtıdır; güvenli staging kaynak arşivi indirebilir ancak kod çalıştırılmadı.",
            "Bağımsız Owner Control Plane ve sandbox incelemesi olmadan entegrasyon yapılmaz.",
          ].join("\n\n");
          setChatHistory((current) => [...current, {
            id: makeId(), role: "tool" as const,
            content: reply, source: "SelfDiscoveryEngine · GitHub Keşif",
            reviewAvailable: true,
          }].slice(-40));
          setResearchOutput(found);
          const replyId = makeId();
          activeReplyId.current = replyId;
          setChatHistory(current => [...current, { id: replyId, role: "assistant" as const, content: "", source: "Ollama · keşif özeti" }].slice(-40));
          setAssistantDirective("Keşif sonuçlarını doğal Türkçe ile özetle; ham bağlantıları okuma.");
          setAssistantRequestId(current => current + 1);
          setTaskState("HAZIR");
          pushTelemetry(found.partial
            ? "GITHUB TARAMASI KISMİ BAŞARILI · SORGULAR: " + (found.successful_queries ?? 0)
            : "GERÇEK GITHUB REPO TARAMASI TAMAMLANDI");
        } catch (cause) {
          const reason = cause instanceof Error ? cause.message
            : "GitHub keşif hizmeti yanıt vermedi.";
          setChatHistory((current) => [...current, {
            id: makeId(), role: "assistant" as const,
            content: "Canlı GitHub keşfi başarısız: " + reason,
            source: "SelfDiscoveryEngine · GitHub Keşif",
          }].slice(-40));
          setTaskState("BAŞARISIZ");
          setError(reason);
          pushTelemetry("GITHUB KEŞFİ BAŞARISIZ: " + reason);
        } finally {
          setSystemState("idle");
          setSessionState("idle");
        }
        return;
      }

      if (generated.resource_scope === "local-assistant" &&
          generated.steps.length === 0) {
        // A conversation is not an agent task: no task creation, no MCP
        // permissions, no automatic computer/browser action.
        setPlan([]);
        setTaskId(null);
        setResearchOutput(null);
        const replyId = makeId();
        activeReplyId.current = replyId;
        setChatHistory((current) => [...current, { id: replyId, role: "assistant" as const, content: "", source: "Ollama · yerel model" }].slice(-40));
        setAssistantDirective(text.replace(/^aura(?:[\s,:;.!?-]+|$)/i, "").trim() || text);
        setAssistantRequestId((current) => current + 1);
        setSystemState("idle");
        setTaskState("YANIT ÜRETİLİYOR");
        pushTelemetry("YEREL ASİSTAN: STREAMING YANIT BAŞLATILDI");
        return;
      }

      const visualizationStep = generated.steps.find(
        (step) => step.capability_id === "3d.visualize"
      );

      if (visualizationStep) {
        const args = visualizationStep.arguments as Record<string, unknown>;
        const allowedModelIds: readonly VisualizationModelId[] = [
          "procedural-object-v1",
          "gear-v1",
          "sphere-v1",
          "motor-v1",
          "house-v1",
          "character-v1",
          "room-v1",
        ];

        const modelId = args?.model_id;
        const rawTarget = args?.target;

        if (
          typeof modelId !== "string" ||
          !allowedModelIds.some((allowed) => allowed === modelId)
        ) {
          throw new Error("Desteklenmeyen görselleştirme modeli kimliği.");
        }

        projection = {
          target: typeof rawTarget === "string" && rawTarget.trim() ? rawTarget.trim().slice(0, 120) : "AURA yordamlı modeli",
          model: modelId as VisualizationModelId,
        };
        if (isCreativeModel(projection.model)) {
          // Original fictional designs are rendered locally. No research or
          // photos are needed, and no new capability or provider is invoked.
          setToyRobotHistory(null);
          setLampHistory(null);
          setHologramTarget(projection.target);
          setHologramModelId(projection.model);
          setResearchOutput({ presentation: "local parametric concept; not a generated CAD asset" });
          setPlan(generated.steps);
          setTaskId(null);
          setTaskState("3B TASARIM HAZIR");
          setSystemState("idle");
          setSessionState("idle");
          setChatHistory(current => [...current, {
            id: makeId(), role: "assistant" as const,
            content: "Yerel 3B taslak hazır. Modeli döndürebilir, parçalarını ayırabilir ve ayrıntılarını inceleyebilirsin.",
            source: "AURA · yerel 3B sahne",
          }].slice(-40));
          return;
        }
        // The deterministic visualization service is presentation-only. For
        // an external object obtain a real governed research plan first.
        if (/matris|matrix/i.test(text)) {
          setToyRobotHistory(null);
          setLampHistory(null);
          setHologramTarget(projection.target);
          setHologramModelId(projection.model);
          setResearchOutput({ presentation: "illustrative procedural model", health });
          setPlan(generated.steps);
          setTaskId(null);
          const replyId = makeId();
          activeReplyId.current = replyId;
          setChatHistory(current => [...current, { id: replyId, role: "assistant" as const, content: "", source: "Core · yordamlı matris" }].slice(-40));
          setAssistantDirective("AURA çekirdek durumunu mevcut bağlama göre açıkla ve bir takip sorusu sor.");
          setAssistantRequestId(current => current + 1);
          setSystemState("idle");
          return;
        }
        const subject = projection.target.replace(/\b(?:göster|goster|çiz|ciz|yansıt|yansit|visualize|draw|create|make|3b|3d)\b/gi, "").trim();
        generated = await generateTaskPlan("Araştır: " + subject);
        if (!generated.steps.length || generated.steps.some(step => step.capability_id !== "internet.search")) {
          throw new Error("Görselleştirme için doğrulanmış araştırma planı oluşturulamadı.");
        }

      }

      if (
        !generated.steps ||
        generated.steps.length === 0
      ) {
        throw new Error(
          "AURA boş bir yürütme planı oluşturdu.",
        );
      }

      setPlan(generated.steps);

      pushTelemetry(
        `PLAN OLUŞTURULDU: ${generated.steps.length} ADIM`,
      );

      setSystemState("executing");
      setTaskState("YÜRÜTÜLÜYOR");

      const submittedId = makeId();
      setTaskId(submittedId);
      const submitted = await createTask({
        task_id: submittedId,
        principal_id: "local_owner",
        title: text,
        resource_scope:
          generated.resource_scope ||
          "local_default",
        steps: generated.steps,
      });

      // Read authoritative persisted task state; events are observation only.
      const result = await getTask(submitted.task_id);
      setTaskId(result.task_id);
      setTaskState(durumMetni(result.state).toLocaleUpperCase("tr-TR"));
      const nextSessionState = operationToSessionState(result.state);
      setSessionState(nextSessionState);

      pushTelemetry(
        `GÖREV ${result.task_id} → ${result.state.toUpperCase()}`,
      );

      if (result.state === "awaiting_approval" || result.state === "pending_approval" || result.steps.some(step => step.approval_id)) {
        setSessionState("awaiting_approval");
        setTaskState("ONAY BEKLENİYOR");
        setSystemState("idle");
        setChatHistory((current) => [...current, {
          id: makeId(), role: "assistant" as const,
          content: "Görev beklemeye alındı. Ayrı yetkili Owner incelemesi gerekli.",
          source: generated.steps.map((step) => step.capability_id).join(", "),
          approvalId: result.steps.find((step) => step.approval_id)?.approval_id ?? null,
        }].slice(-40));
        pushTelemetry("YÜRÜTME ENGELLENDİ — AÇIK ONAY GEREKLİ");
        return;
      }

      if (["failed", "cancelled", "timed_out"].includes(result.state)) {
        setSystemState("idle");
        setTaskState("BAŞARISIZ");
        setSessionState("idle");
        // Only server-returned, bounded step error metadata is shown. Never
        // fabricate a completed result or leave a blank assistant bubble.
        const detail = result.steps.find((step) => step.reason)?.reason;
        const reason = typeof detail === "string" ? detail.slice(0, 280) : "Sağlayıcı veya yetki denetimi tamamlanamadı.";
        const message = `Görev ${result.state}: ${reason}`;
        setChatHistory((current) => [...current, {
          id: makeId(), role: "assistant" as const,
          content: message,
          source: generated.steps.map((step) => step.capability_id).join(", "),
        }].slice(-40));
        setError(message);
        pushTelemetry(`GÖREV SONLANDIRILDI: ${result.state.toUpperCase()}`);
        return;
      }

      if (result.state === "succeeded") {
        setSystemState("idle");
        if (projection) {
          setToyRobotHistory(null);
          setLampHistory(null);
          setHologramTarget(projection.target);
          setHologramModelId(projection.model);
        }
        setResearchOutput(result.steps);
        const replyId = makeId();
        activeReplyId.current = replyId;
        setChatHistory((current) => [...current, {
          id: replyId, role: "assistant" as const, content: "",
          source: "MCP Gateway · " + generated.steps.map((step) => step.capability_id).join(", "),
        }].slice(-40));
        setAssistantDirective(projection ? text + " — Araştırma sonuçlarına dayanarak açıkla. 3B model temsili ve ölçeksizdir; doğrulanmış CAD ya da termal ölçüm değildir. Kullanıcıya hangi bölümü incelemek istediğini sor." : text);
        setAssistantRequestId(
          (current) => current + 1,
        );

        pushTelemetry("YÜRÜTME TAMAMLANDI");
      }
    } catch (cause) {
      setSystemState("idle");
      setTaskState("BAŞARISIZ");
      setSessionState("error");

      const message = cause instanceof AuraApiError
        ? `${cause.message}${cause.requestId ? ` (istek kimliği: ${cause.requestId})` : ""}`
        : cause instanceof Error
          ? cause.message
          : "AURA yürütmesi başarısız oldu.";

      setError(message);
      setChatHistory((current) => [...current, {
        id: makeId(), role: "assistant" as const, content: message, source: "Core hata tanısı",
      }].slice(-40));
      pushTelemetry(`HATA: ${message}`);
    } finally { executionRef.current = false; }
  }

  function sendConversation(text: string, origin: "typed" | "live" = "typed", acoustic = false,
    acousticCapture?: AcousticReplyCapture): boolean {
    const acousticSessionId = acoustic ? fullDuplex.sessionId : undefined;
    if (acoustic && !acousticSessionId) return false;
    if (!text.trim() || text.length > 4000) return false;
    const repeat = origin === "live" && acousticSessionId && acousticCapture
      && fullDuplex.conversationActive && isAcousticAnswerReplay(text);
    if (repeat && !speechEnabled) {
      setVoiceReplyNotice("Yanıt sesi kapalı. Son yanıt seslendirilmedi.");
      return true;
    }
    const previous = waitingVoiceTurn.current;
    const candidateReplacement = previous && conversationPending.current && acousticCapture
      && previous.sessionId === acousticSessionId && previous.replyId === activeReplyId.current
      && systemState === "idle" && !executionRef.current && fullDuplex.conversationActive
      && fullDuplex.eventConnected && !fullDuplex.speaking && speechEnabled;
    // Do not queue or overwrite a written/task reply. A newer confirmed
    // acoustic final may retire a same-session reply that hasn't spoken.
    const replaced = candidateReplacement && replaceWaitingVoiceTurn(previous) ? previous : null;
    if ((blocked || conversationPending.current) && !replaced) return false;
    const acceptedAt = performance.now();
    conversationPending.current = true;
    privateReplySessionRef.current = acousticSessionId ?? null;
    const excludeRetired = (turn: ChatTurn) => !replaced || (turn.id !== replaced.replyId && turn.id !== replaced.userId);
    const history = pairedConversationHistory(chatHistory, acousticSessionId,
      turn => excludeRetired(turn) && voiceContextFence.current.accepts(turn),
      voiceContextFence.current.contextText);
    const replyId = makeId();
    const userId = makeId();
    waitingVoiceTurn.current = acousticSessionId && acousticCapture ? { sessionId: acousticSessionId, replyId, userId } : null;
    if (repeat && acousticSessionId) {
      setLocalAcousticReplay(acousticAnswerReplay.current.take(acousticSessionId, activeReplyId.current, replyId));
    } else {
      acousticAnswerReplay.current.begin(acousticSessionId && acousticCapture ? acousticSessionId : null, replyId);
      setLocalAcousticReplay(undefined);
    }
    activeReplyId.current = replyId;
    setTurnTraceMeasurement(null);
    setReplyMeasurement(null);
    setReplyProbe(origin === "live" && fullDuplex.sessionId
      ? { replyId, sessionId: fullDuplex.sessionId, acceptedAt, ...(acousticCapture ? { acousticCapture } : {}) }
      : undefined);
    setAssistantHistory(repeat ? [] : history);
    setChatHistory(current => {
      // Replaying is listening again, not a second model exchange. Keep
      // existing history beyond any superseded in-flight acoustic pair.
      if (repeat) return replaced ? current.filter(excludeRetired) : current;
      const turns: ChatTurn[] = [...current.filter(excludeRetired),
        { id: userId, role: "user", content: text, conversation: true, conversationReplyId: replyId, ...(origin === "live" ? { voiceContext: "pending" as const } : {}), ...(acousticSessionId ? { acousticSessionId } : {}) },
        { id: replyId, role: "assistant", content: "", source: "Ollama · yerel sohbet", conversation: true, conversationReplyId: replyId, ...(origin === "live" ? { voiceContext: "pending" as const } : {}), ...(acousticSessionId ? { acousticSessionId } : {}) },
      ];
      if (!acousticSessionId) return turns.slice(-40);
      // Private conversation must not evict ordinary written chat.
      return [
        ...turns.filter(turn => !turn.acousticSessionId).slice(-40),
        ...turns.filter(turn => turn.acousticSessionId === acousticSessionId).slice(-4),
      ];
    });
    // No planner or task submission; preserve any active 3B scene.
    setResearchOutput(null);
    setError(null);
    setSessionState("processing");
    setConversationOnly(true);
    setAssistantDirective(text);
    setAssistantRequestId(current => current + 1);
    if (origin === "typed") setChatDraft("");
    return true;
  }

  const openToyRevision = mainView === "hud" && hologramModelId === "toy-robot-v1" && hologramTarget
    ? toyRobotHistory : null;
  useEffect(() => {
    pendingArm.current = null;
    setArmQuestion(null);
  }, [openToyRevision, composerMode]);
  function clearArmQuestion() {
    pendingToyPitch.current = null;
    setToyPitchReview(null);
    pendingArm.current = null;
    setArmQuestion(null);
  }
  function applyArm(operation: ToyArmOperation) {
    if (!openToyRevision || blocked) return;
    const pose = changeToyRobot(openToyRevision, operation);
    if (pose && pose !== openToyRevision) {
      setToyRobotHistory(pose);
      setLocalSceneStatus("Kol açısı güncellendi.");
    } else setLocalSceneStatus("Kol zaten bu açıda.");
  }
  function choosePendingArm(partId: ToyArmId) {
    const operation = blocked || composerMode !== "task" ? null
      : resolveToyArmChoice(pendingArm.current, openToyRevision, partId);
    clearArmQuestion();
    if (operation) applyArm(operation);
    else setLocalSceneStatus("Etkin kol seçimi yok. Hedefi ve açıyı birlikte belirt.");
  }

  const blocked = systemState !== "idle" || sessionBusy;
  const toyPitchScope = !blocked && !drawer && composerMode === "task" ? openToyRevision : null;
  useLayoutEffect(() => {
    activeToyPitch.current = toyPitchScope;
    setToyPitchReview(null);
    return () => { activeToyPitch.current = null; pendingToyPitch.current = null; };
  }, [toyPitchScope]);
  const lampFinishScope = useMemo<LampFinishScope | null>(() => {
    if (blocked || drawer || composerMode !== "task" || mainView !== "hud") return null;
    if (!hologramTarget) return { kind: "empty" };
    return hologramModelId === "lamp-v1" && lampHistory ? { kind: "lamp", history: lampHistory } : null;
  }, [blocked, drawer, composerMode, mainView, hologramTarget, hologramModelId, lampHistory]);
  const activeLampFinishScope = useRef<LampFinishScope | null>(null);
  const pendingLampFinish = useRef<LampFinishPlan | null>(null);
  const [shownLampFinish, setShownLampFinish] = useState<LampFinishPlan | null>(null);
  useLayoutEffect(() => {
    activeLampFinishScope.current = lampFinishScope;
    return () => { activeLampFinishScope.current = null; pendingLampFinish.current = null; };
  }, [lampFinishScope]);
  const visibleLampFinish = shownLampFinish?.scope === lampFinishScope ? shownLampFinish : null;
  function clearLampFinish() {
    pendingLampFinish.current = null;
    setShownLampFinish(null);
  }
  function handleSubmit(
    event: FormEvent<HTMLFormElement>
,
  ) {
    event.preventDefault();

    const text = (composerMode === "chat" ? chatDraft : command).trim();

    if (blocked || !astralDraftCanSubmit(text)) {
      return;
    }

    const sceneFile = composerMode === "task" ? parseSceneFileRequest(text) : null;
    if (sceneFile) {
      const current = mainView === "hud" && !drawer && hologramTarget && isCreativeModel(hologramModelId)
        ? hologramModelId : null;
      const separated = current === "lamp-v1" && lampRenderStyle(hologramTarget, lampSceneState).separated;
      setLocalSceneStatus(describeSceneFileRequest(sceneFile, current, separated));
      setVoiceTaskDraft(false);
      setCommand("");
      return;
    }

    replay.stop();
    clearLampFinish();
    if (composerMode === "chat") {
      sendConversation(text);
      return;
    }
    setVoiceTaskDraft(false);
    const navigation = voiceHudShortcut(text);
    if (navigation) {
      navigateHudShortcut(navigation);
      setCommand("");
      return;
    }
    const finish = parseLampFinishBrief(text);
    if (finish) {
      const plan = previewLampFinish(activeLampFinishScope.current, finish);
      if (plan) {
        pendingLampFinish.current = plan;
        setShownLampFinish(plan);
        setLocalSceneStatus("");
      } else {
        setLocalSceneStatus(lampFinishScope?.kind === "lamp" && finish.kind === "edit"
          ? "Lamba zaten bu yüzeye sahip."
          : finish.kind === "new" ? "Yeni lamba için önce açık 3B çalışma alanını kapat."
            : "Yüzeyi değiştirmek için önce yerel masa lambası taslağını aç.");
      }
      setCommand("");
      return;
    }
    const deskSide = parseDeskPlacementIntent(text);
    if (deskSide) {
      clearArmQuestion();
      const result = mainView === "hud" && hologramModelId === "room-v1" && hologramTarget
        ? hologramControls.current?.previewDesk(deskSide, hologramTarget) : undefined;
      setLocalSceneStatus(result === "ready" ? "Masa konumu önerisi hazır. Değişikliği uygulamadan önce planı incele."
        : result === "unchanged" ? "Çalışma masası zaten bu konumda."
        : "Masa konumu önerisi için önce 3B çalışma odası taslağını aç.");
      setCommand("");
      return;
    }
    const armChoice = parseToyArmChoice(text);
    if (armChoice) {
      choosePendingArm(armChoice);
      setCommand("");
      return;
    }
    clearArmQuestion();
    if (isAsteroidPreviewRequest(text)) {
      showDrawer("games");
      setCommand("");
      return;
    }
    const localPanel = parseLocalPanelIntent(text);
    if (localPanel) {
      showDrawer(localPanel === "agenda" ? "agenda" : "system");
      setCommand("");
      return;
    }
    const relief = parseDecorativeReliefBrief(text);
    if (relief) {
      setLampHistory(null);
      setToyRobotHistory(null);
      setHologramModelId("relief-v1");
      setHologramTarget(reliefTitle(relief));
      setMainView("hud");
      setLocalSceneStatus("2B konturdan yerel dekoratif rölyef oluşturuldu.");
      setCommand("");
      return;
    }
    const toyOpen = mainView === "hud" && hologramModelId === "toy-robot-v1" && Boolean(hologramTarget);
    const pitch = parseToyArmPitch(text);
    if (pitch) {
      const current = activeToyPitch.current;
      if (pitch === "invalid") setLocalSceneStatus("X ekseni için kolu ve −60 ile 60 arasında tam dereceyi belirt. Örnek: Sol kolu X ekseninde 15 derece döndür.");
      else if (!current) setLocalSceneStatus("X ekseni dönüşü için önce yerel oyuncak robot taslağını aç.");
      else if (changeToyRobot(current, pitch) === current) setLocalSceneStatus("Seçilen kol X ekseninde zaten bu açıda.");
      else {
        const review = { revision: current, operation: pitch };
        pendingToyPitch.current = review;
        setToyPitchReview(review);
        setLocalSceneStatus("");
      }
      setCommand("");
      return;
    }
    const armOperation = inspectToyArmBrief(text);
    if (armOperation && armOperation !== "invalid" && armOperation.kind === "arm-length") {
      if (openToyRevision || armOperation.target !== "unspecified") {
        const { target, amount } = armOperation;
        if (!openToyRevision || drawer) setLocalSceneStatus("Kol uzunluğunu değiştirmek için önce yerel oyuncak robotun 3B sahnesine dön.");
        else if (target === "unspecified") setLocalSceneStatus("Sol kolu mu, sağ kolu mu kastettin? Ne kadar değişmesini istiyorsun? Model değişmedi.");
        else if (!amount || amount === "invalid") setLocalSceneStatus("Kolu ve tam bir yüzde belirt. Örnek: Sağ kolu yüzde yirmi uzat. Uzunluk, başlangıç boyunun %80–%140 aralığında kalmalı.");
        else {
          const next = changeToyRobot(openToyRevision, { kind: "set-arm-length", partId: target, amount });
          if (!next) setLocalSceneStatus("Model değişmedi. Kol uzunluğu başlangıç boyunun %80–%140 aralığında kalmalı.");
          else if (next === openToyRevision) setLocalSceneStatus("Kol zaten bu uzunlukta.");
          else {
            setToyRobotHistory(next);
            const label = target === "toy.arm.left" ? "Sol kol" : "Sağ kol";
            setLocalSceneStatus(`${label} uzunluğu güncellendi: başlangıç boyunun %${next.current.armLength?.[target] ?? 100} kadarı.`);
          }
        }
        setCommand("");
        return;
      }
    } else if (armOperation) {
      if (armOperation === "invalid") setLocalSceneStatus("Kol açısı için 0–60 arasında tam derece kullan. Örnek: Sol kolu 30 derece kaldır.");
      else if (!openToyRevision) setLocalSceneStatus("Kol açısını değiştirmek için önce yerel oyuncak robot taslağını aç.");
      else if (armOperation.kind === "choose-arm") {
        const pending = { revision: openToyRevision, question: armOperation };
        pendingArm.current = pending;
        setArmQuestion(pending);
        setLocalSceneStatus("");
      } else if (armOperation.kind === "set-shoulder-angle") applyArm(armOperation);
      setCommand("");
      return;
    }
    const robotAction = parseToyRobotDesign(text);
    if (robotAction && (robotAction.kind === "new" || toyOpen && toyRobotHistory)) {
      const next = changeToyRobot(toyOpen ? toyRobotHistory : null, robotAction);
      if (next && next !== toyRobotHistory) {
        setLampHistory(null);
        setToyRobotHistory(next);
        setHologramModelId("toy-robot-v1");
        if (robotAction.kind === "new") setHologramTarget("Oyuncak robot");
        setMainView("hud");
        setLocalSceneStatus(robotAction.kind === "new" ? "Yerel 3B oyuncak robot taslağı hazır." : "Oyuncak robot revizyonu uygulandı.");
      } else setLocalSceneStatus("Oyuncak robotta uygulanabilir değişiklik yok. Ölçek %50 ile %200 arasında kalmalı.");
      setCommand("");
      return;
    }
    const lampAction = parseLampDesign(text);
    const lampOpen = mainView === "hud" && hologramModelId === "lamp-v1" && Boolean(hologramTarget);
    if (lampAction?.kind === "shade" && (!lampOpen || !lampHistory)) {
      setLocalSceneStatus("Abajur genişliğini değiştirmek için önce yerel masa lambası taslağını aç.");
      setCommand("");
      return;
    }
    if (lampAction?.kind === "arrangement" && (!lampOpen || !lampHistory)) {
      setLocalSceneStatus("Parça yerleşimini değiştirmek için önce yerel masa lambası taslağını aç.");
      setCommand("");
      return;
    }
    if (lampAction?.kind === "select-part") {
      const label = lampPartLabel(lampAction.partId);
      setLocalSceneStatus(lampOpen && lampSceneState && hologramTarget && label
        && hologramControls.current?.selectLampPart(lampAction.partId, hologramTarget, lampSceneKey(lampSceneState))
        ? `${label} seçildi.` : "Lamba parçası seçmek için yerel masa lambası taslağını aç.");
      setCommand("");
      return;
    }
    if (lampAction?.kind === "body-length" && (!lampOpen || !lampHistory)) {
      setLocalSceneStatus("Gövde çubuğunun uzunluğunu değiştirmek için yerel masa lambası taslağını aç.");
      setCommand("");
      return;
    }
    if (lampAction && (lampAction.kind === "new" || lampOpen)) {
      const next = changeLamp(lampOpen ? lampHistory : null, lampAction);
      if (next && next !== lampHistory) {
        setToyRobotHistory(null);
        setLampHistory(next);
        setHologramModelId("lamp-v1");
        if (lampAction.kind === "new") setHologramTarget("Masa lambası");
        setMainView("hud");
        setLocalSceneStatus(lampAction.kind === "new" ? "Yerel 3B masa lambası taslağı hazır." : "Yerel model revizyonu uygulandı.");
      } else setLocalSceneStatus(lampAction.kind === "shade"
        ? "Değişiklik yok. Abajur genişliği 0,80 ile 1,80 model birimi arasında olmalı."
        : lampAction.kind === "body-length"
          ? lampAction.expected !== undefined && lampHistory && lampAction.expected !== lampBodyLength(lampHistory.current)
            ? `Değişiklik yok. Önceki uzunluk eşleşmedi; gövde çubuğu şu anda ${formatShadeWidth(lampBodyLength(lampHistory.current))} model birimi.`
            : `Değişiklik yok. ${formatShadeWidth(LAMP_BODY_LENGTH.min)} ile ${formatShadeWidth(LAMP_BODY_LENGTH.max)} model birimi arasında farklı bir uzunluk gir.`
        : lampAction.kind === "arrangement" ? "Lamba zaten bu yerleşimde."
        : "Uygulanabilir değişiklik yok. Ölçek %50 ile %200 arasında kalmalı.");
      setCommand("");
      return;
    }
    const sceneCommand = parseHologramIntent(text);
    if (sceneCommand) {
      const match = hologramIntentStatus(sceneCommand, mainView === "hud" && hologramTarget ? hologramModelId : null);
      const message = match === "no-scene" ? "Önce 3B sahneyi aç."
        : match === "wrong-scene" ? "Bu komut için ilgili modeli aç."
        : match === "requires-engine" ? "Bu kontrol yalnızca motor animasyonunda kullanılabilir."
        : hologramControls.current?.perform(sceneCommand.action) ? projectionMessages[sceneCommand.action]
        : "3B sahne henüz hazır değil.";
      setLocalSceneStatus(message);
    } else {
      void executeDirective(text);
    }
    setCommand("");
  }

  const gatewayStatus =
    health?.components?.gateway?.status ??
    "unknown";

  const permissionStatus =
    health?.components?.permission_engine?.status ??
    "unknown";

  const kernelStatus =
    health?.components?.kernel?.status ?? "unknown";
  const eventBusStatus =
    health?.components?.event_bus?.status ?? "unknown";
  const learningStatus =
    health?.components?.learning?.status ?? "unknown";

  const latestReply = [...visibleChatHistory].reverse().find(turn => turn.role === "assistant");
  const stackedVoiceSource = useRef<ReviewedTranscript | null>(null);
  useLayoutEffect(() => {
    stackedVoiceSource.current = !drawer && !blocked ? voiceReview : null;
    return () => { stackedVoiceSource.current = null; };
  }, [drawer, blocked, voiceReview]);
  const taskHandoffVisible = !voiceReview && voiceTaskDraft && composerMode === "task" && Boolean(command.trim());
  const localNavigationDraft = composerMode === "task" && Boolean(voiceHudShortcut(command));
  const localToyPitchDraft = composerMode === "task" && Boolean(parseToyArmPitch(command));
  const localSceneFileDraft = composerMode === "task" && Boolean(parseSceneFileRequest(command));
  const localLampFinishDraft = composerMode === "task" && Boolean(parseLampFinishBrief(command));
  const localDeskDraft = composerMode === "task" && Boolean(parseDeskPlacementIntent(command));
  const micCapturing = voice.state === "recording" || voice.state === "starting";
  const duplexMicBusy = fullDuplex.active || fullDuplex.starting;
  const continuousMicBusy = continuousVoice.active || continuousVoice.starting;
  const canReplay = speechEnabled && !blocked && !micCapturing && !duplexMicBusy && !continuousMicBusy;
  const replay = useSpeechReplay(canReplay, latestReply);
  const announcements = useEventAnnouncements(taskId, events, visibleSessionState === "awaiting_approval",
    !speechEnabled || systemState !== "idle" || micCapturing || duplexMicBusy || continuousMicBusy
      || replay.active || ["processing", "responding", "speaking", "listening"].includes(visibleSessionState),
    fullDuplex.operationalNotice);

  function insertVoiceReview(destination: "chat" | "task", reviewed: string, keepReview = false): boolean {
    if (!voiceReview || blocked) return false;
    const next = appendReviewedText(destination === "chat" ? chatDraft : command, reviewed);
    if (next === null) return false;
    if (destination === "chat") setChatDraft(next);
    else { setCommand(next); setVoiceTaskDraft(true); }
    if (!keepReview) {
      setVoiceReview(null);
      openComposerAtMode(destination);
    } else {
      setComposerMode(destination);
    }
    return true;
  }
  function navigateHudShortcut(shortcut: VoiceHudShortcut) {
    // Keep this a closed, UI-only switch. Never forward a recognized shortcut to Core.
    clearArmQuestion();
    switch (shortcut) {
      case "status":
        showDrawer();
        break;
      case "agenda":
        showDrawer("agenda");
        break;
      case "capabilities":
        setMainView("capabilities");
        closeDrawer();
        break;
      case "hud":
        setMainView("hud");
        closeDrawer();
        break;
    }
  }
  function applyVoiceHudShortcut(shortcut: VoiceHudShortcut) {
    if (!voiceReview || blocked) return;
    navigateHudShortcut(shortcut);
    setVoiceReview(null);
  }
  function applyReviewedLampFinish(plan: LampFinishPlan) {
    if (pendingLampFinish.current !== plan) return;
    clearLampFinish();
    const next = confirmLampFinish(activeLampFinishScope.current, plan);
    if (!next) return;
    setToyRobotHistory(null);
    setLampHistory(next);
    setHologramModelId("lamp-v1");
    setHologramTarget("Masa lambası");
    setLocalSceneStatus("Lamba yüzeyi uygulandı. Renk ve ölçüler değişmedi.");
  }

  function applyToyPitch(review: ToyPitchReview) {
    if (pendingToyPitch.current !== review || activeToyPitch.current !== review.revision) return;
    clearArmQuestion();
    const next = changeToyRobot(review.revision, review.operation);
    if (!next || next === review.revision) return;
    setToyRobotHistory(next);
    setLocalSceneStatus("Seçilen kolun X ekseni açısı güncellendi. Diğer kol değişmedi.");
  }
  function setOpenLampArrangement(value: LampArrangement) {
    if (blocked || mainView !== "hud" || hologramModelId !== "lamp-v1" || !hologramTarget || !lampHistory) return;
    const next = changeLamp(lampHistory, { kind: "arrangement", value });
    if (!next || next === lampHistory) return;
    setLampHistory(next);
    setLocalSceneStatus(value === "separated" ? "Üç lamba parçası ayrı konumlara taşındı." : "Üç parça başlangıç konumlarına döndü.");
  }
  function adjustOpenLampShade(delta: number) {
    if (blocked || mainView !== "hud" || hologramModelId !== "lamp-v1" || !hologramTarget || !lampHistory) return;
    const width = Math.min(SHADE_WIDTH.max, Math.max(SHADE_WIDTH.min, lampHistory.current.shadeWidth + delta));
    const next = changeLamp(lampHistory, { kind: "shade", width });
    if (!next || next === lampHistory) return;
    setLampHistory(next);
    setLocalSceneStatus("Abajur genişliği güncellendi.");
  }
  const quick = ["Sarı daireden dekoratif rozet oluştur", "Sarı altıgenden dekoratif rozet oluştur", "Bir masa lambası tasarla", "Küçük modern mavi ev tasarla", "Fütüristik yeşil robot karakter oluştur", "Bir sarı oyuncak robot tasarla", "Küçük modern çalışma odası tasarla", "Porsche 911'in motorunu göster"];
  function focusWorkspaceAfterExplicitImport() {
    if (workspaceActionsRef.current) workspaceActionsRef.current.focus();
    else workspaceFocusRequest.current = "enter";
  }

  function closeWorkspace() {
    workspaceFocusRequest.current = "return";
    setLocalSceneStatus("");
    setHologramTarget(""); setLampHistory(null); setToyRobotHistory(null);
  }

  function openLampProject(design: LampDesign, expected: LampHistory | null) {
    if (blocked || mainView !== "hud" || (hologramTarget && (hologramModelId !== "lamp-v1" || !lampHistory))) return;
    const current = hologramTarget ? lampHistory : null;
    const next = applyLampProject(current, expected, design);
    if (!next || next === current) return;
    setToyRobotHistory(null);
    setLampHistory(next);
    setHologramModelId("lamp-v1");
    setHologramTarget("Masa lambası");
    setLocalSceneStatus("Yerel lamba taslağı uygulandı.");
    focusWorkspaceAfterExplicitImport();
  }
  function openToyRobotProject(history: ToyRobotHistory) {
    if (blocked || mainView !== "hud" || (hologramTarget && (hologramModelId !== "toy-robot-v1" || !toyRobotHistory))) return;
    setLampHistory(null);
    setToyRobotHistory(history);
    setHologramModelId("toy-robot-v1");
    setHologramTarget("Oyuncak robot");
    setLocalSceneStatus("Yerel robot taslağı ve düzenleme geçmişi açıldı.");
    focusWorkspaceAfterExplicitImport();
  }
  function inspectPart(part: string) {
    if (blocked || !hologramTarget) return;
    privateReplySessionRef.current = null;
    const title = hologramModelId === "toy-robot-v1" && toyDesign ? toyRobotTitle(toyDesign) : hologramTarget;
    const text = title + " — " + part + " bölümünü açıkla; araştırma kanıtı ile temsili geometrinin farkını belirt.";
    setAssistantHistory(visibleChatHistory.filter(turn => (turn.role === "user" || turn.role === "assistant") && voiceContextFence.current.accepts(turn) && voiceContextFence.current.contextText(turn).trim()).slice(-8).map(turn => ({role: turn.role as "user" | "assistant", content: voiceContextFence.current.contextText(turn).slice(0, 4000)})));
    const replyId = makeId();
    activeReplyId.current = replyId;
    setChatHistory(current => [...current, {id: makeId(), role: "user" as const, content: part + " bölümünü incele"}, {id: replyId, role: "assistant" as const, content: "", source: "Ollama · araştırma bağlamı"}].slice(-40));
    setSessionState("processing");
    setConversationOnly(false);
    setAssistantDirective(text);
    setAssistantRequestId(current => current + 1);
  }
  const crestSession = crestSessionWithReplay(visibleSessionState, replay.state === "playing");
  // Only legacy full-duplex exposes an acknowledged final ASR wait. Do not
  // infer it from acoustic packets, microphone permission, or model work.
  const recognizingVoice = fullDuplex.active && fullDuplex.busy;
  const activity = astralActivity({
    session: crestSession,
    waitingForWake: fullDuplex.waitingForWake,
    recognizingVoice,
    task: systemState,
    discoveryRunning: taskState === "GITHUB KEŞFİ",
    sceneVisible: mainView === "hud" && Boolean(hologramTarget),
    operationError: Boolean(error),
  });
  const quietHome = mainView === "hud" && !hologramTarget && !composerOpen;
  const coreConnection = astralCoreConnection(health);
  const capture = astralCapturePresentation({duplex:fullDuplex,dictation:voice.state,continuous:continuousVoice});
  const preparingCapture = capture?.active === false;
  const hasCrest = mainView === "hud" && !hologramTarget;
  const acousticStop = astralAcousticStopNotice(fullDuplex.acousticStopReason, Boolean(capture));
  const voiceOutput = astralVoiceOutputNotice({
    active: fullDuplex.active, enabled: speechEnabled, eventConnected: fullDuplex.eventConnected,
  });
  const crestMode = astralPresence(crestSession, coreConnection, fullDuplex.waitingForWake, preparingCapture, recognizingVoice, !!acousticStop);
  const crestOwnsNotice = crestOwnsActivityNotice(hasCrest, activity.label, crestMode.label);
  const taskActive = systemState !== "idle" || visibleSessionState === "awaiting_approval";
  const quietVoiceOnly = quietHome && !taskActive && astralCrestCoversVoiceActivity(activity.mode, crestMode.mode);
  const continuousDetail = continuousVoice.active && continuousVoice.message;
  const crestAnnouncesPreparation = hasCrest && !drawer && crestMode.mode === "arming";
  const captureStop = capture && <AstralCaptureStop active={capture.active} status={capture.status} label={capture.label}
    announce={!crestAnnouncesPreparation} onStop={() => {
    for (const source of capture.ready) {
      if (source.id === "duplex") void fullDuplex.stop();
      else if (source.id === "continuous") continuousVoice.stop();
      else if (source.active) voice.stop();
      else voice.cancelStarting();
    }
  }}/>;

  return <>
    <div className="astral-dashboard" data-quiet-home={quietHome} data-scene-open={mainView === "hud" && Boolean(hologramTarget)}>
      <AstralAtmosphere paused={ambientPaused} />
      <header className="astral-top">
        <div className="astral-brand" data-connection={coreConnection}>
          <i aria-hidden="true" /><b>AURA</b><small>{coreConnection === "checking" ? "Bağlantı kontrolü" : coreConnection === "online" ? "Bağlı" : coreConnection === "limited" ? "Çekirdek sınırlı" : astralSignals.offline.label}</small>
          {!quietVoiceOnly && (!quietHome || activity.mode !== "standby") &&
            <span className="astral-activity-badge" data-mode={activity.mode} role="status" aria-live={crestOwnsNotice ? "off" : "polite"}>
              {activity.label}
              {!hasCrest && voiceOutput && <span className="astral-activity-output" data-astral-voice-output={voiceOutput.mode}> · {voiceOutput.label}</span>}
              {!hasCrest && acousticStop && <span className="astral-activity-output" data-astral-acoustic-ended={acousticStop.reason}>
                {" · "}{astralSignals.acoustic_stopped.label}: {acousticStop.label}
              </span>}
            </span>}
        </div>
        <div className="astral-actions">
          {llmOffline && <span className="astral-degraded" role="status">Yerel dil modeli kullanılamıyor</span>}
          {fullDuplex.conversationActive && (fullDuplex.speaking || visibleSessionState === "processing" || visibleSessionState === "responding") &&
            <button type="button" className="astral-pill" data-astral-voice-cut
              onClick={event => cutWithAstralFocus({source:event.currentTarget, trusted:event.isTrusted}, () => {
                void fullDuplex.interruptAndListen();
              })}>Kes ve dinle</button>}
          {!drawer && captureStop}
          <AstralHomeUtility>{choose=><>
            <section aria-label="Ses ayarları">
              <h2>Ses ve izin</h2><p>Ses ayarlarını açmak mikrofonu başlatmaz.</p>
              <button type="button" className="astral-pill" onClick={() => choose(opener => showDrawer("voice", opener))}>Sesli sohbet</button>
            </section>
            <section aria-label="Diğer paneller">
              <h2>Diğer paneller</h2>
              <button type="button" className="astral-pill" onClick={() => choose(opener => {
                if (mainView === "hud") {
                  focusCapabilityView.current = true;
                  setMainView("capabilities");
                } else {
                  setMainView("hud");
                  opener.focus({preventScroll:true});
                }
              })}>{mainView === "hud" ? "Yetenek merkezi" : "Ana ekran"}</button>
              <button type="button" className="astral-pill" onClick={() => choose(opener => showDrawer("image", opener))}>Görüntü stüdyosu</button>
              <button type="button" className="astral-pill" onClick={() => choose(opener => showDrawer("documents", opener))}>Belgeler</button>
              <button type="button" className="astral-pill" onClick={() => choose(opener => showDrawer("system", opener))}>
                Sistem Çekirdeği ve Evrim{approvals.length ? " · " + approvals.length : ""}
              </button>
              <button type="button" className="astral-pill" aria-pressed={ambientPaused}
                title="Yalnızca arka planı etkiler; sistemin azaltılmış hareket ayarı her zaman geçerlidir."
                onClick={() => setAmbientPaused(value => !value)}>Arka planı sabitle</button>
              <a className="astral-pill" href="./recovery.html">Arayüz kurtarma</a>
            </section>
          </>}</AstralHomeUtility>
        </div>
      </header>
      {mainView === "capabilities" ? <CapabilityAndToolCenter headingRef={capabilityHeading} onInsertDirective={prepareTaskDraft} /> :
        <main className={"astral-stage" + (hologramTarget ? " astral-stage-projection" : "")}>
          {!hologramTarget && <AstralCore state={crestSession} amplitude={crestSession === "speaking" ? audioEnergy : Math.max(micEnergy, voice.amplitude)} docked={false}
            coreConnection={coreConnection}
            voiceOutput={voiceOutput}
            acousticStop={acousticStop}
            onDismissAcousticStop={fullDuplex.dismissAcousticStopReason}
            waitingForWake={fullDuplex.waitingForWake}
            recognizingVoice={recognizingVoice}
            preparingCapture={preparingCapture}
            silencePreparationNotice={Boolean(drawer)}
            onFocusComposer={openComposerFrom}
            onOpenVoice={opener => showDrawer("voice", opener)} />}
          {hologramTarget && <div className="astral-projection">
            <div className="astral-workspace-actions" ref={workspaceActionsRef} tabIndex={-1}
              role="group" aria-label="Çalışma alanı işlemleri">
              <button type="button" className="astral-pill" disabled={blocked} onClick={openComposer}>
                Yazı alanına git
              </button>
              <button type="button" className="astral-pill" onClick={closeWorkspace}>3B çalışma alanını kapat</button>
            </div>
            <DynamicHologram3D ref={hologramControls} target={hologramTarget} toySceneState={toySceneState}
              lampSceneState={hologramModelId === "lamp-v1" ? lampSceneState : undefined}
              modelId={hologramModelId} active={true} handInputSuspended={drawer} onInspect={blocked ? undefined : inspectPart} />
          </div>}
        </main>}
      <footer className="astral-bottom">
        {mainView === "hud" && hologramTarget && hologramModelId === "toy-robot-v1" && toyRobotHistory &&
          <LocalToyRobotProject history={toyRobotHistory} busy={blocked} onOpen={openToyRobotProject} />}

        {mainView === "hud" && hologramTarget && hologramModelId === "lamp-v1" && lampHistory &&
          <LocalLampProject history={lampHistory} busy={blocked} onApply={openLampProject} />}

        {openToyRevision && <ToyShoulderReview history={openToyRevision} busy={blocked}
          onApply={review => {
            if (blocked) return;
            setToyRobotHistory(current => current ? applyShoulderWidth(current, review) : null);
          }}
          onStep={kind => {
            if (blocked) return;
            setToyRobotHistory(current => current === openToyRevision ? changeToyRobot(current, { kind }) : current);
          }} />}

        {error && <div role="alert" className="astral-degraded">{error}</div>}
        {voiceReplyNotice && !error && <div role="status" className="astral-degraded">{voiceReplyNotice}</div>}
        {voiceReview && <VoiceTranscriptReview pending={voiceReview} blocked={blocked}
          chatDraft={chatDraft} taskDraft={command}
          onChat={reviewed => insertVoiceReview("chat", reviewed)} onTask={reviewed => insertVoiceReview("task", reviewed)}
          onDiscard={() => setVoiceReview(null)} onShortcut={applyVoiceHudShortcut}
          onPrimitivePreview={reviewed => {
            if (!voiceReview || blocked || drawer) return;
            const plan = canonicalReviewedPrimitivePlan(reviewed);
            if (!plan) return;
            setPrimitiveVoiceInput(plan); setVoiceReview(null); showDrawer("image");
          }}
          primitiveRevisionBase={voiceReview.primitiveBase === primitiveHistory ? primitiveHistory : null}
          onPrimitivePartPreview={draft => {
            if (!voiceReview || blocked || drawer || voiceReview.primitiveBase !== draft.base
                || primitiveHistoryRef.current !== draft.base) return;
            setPrimitiveVoicePart(draft); setVoiceReview(null); showDrawer("image");
          }}
          onAxisOffsetText={draft => {
            if (!voiceReview || blocked || drawer || voiceReview.primitiveBase !== draft.base
                || primitiveHistoryRef.current !== draft.base || !parsePrimitiveAxisOffsetText(draft.text)) return;
            setAxisOffsetText(draft); setVoiceReview(null); showDrawer("image");
          }}
          onQuarterTurnText={draft => {
            if (!voiceReview || blocked || drawer || voiceReview.primitiveBase !== draft.base
                || primitiveHistoryRef.current !== draft.base || !parsePrimitiveQuarterTurnText(draft.text)) return;
            setQuarterTurnText(draft); setVoiceReview(null); showDrawer("image");
          }}
          onFaceGapText={draft => {
            if (!voiceReview || blocked || drawer || voiceReview.primitiveBase !== draft.base
                || primitiveHistoryRef.current !== draft.base || !parsePrimitiveFaceGapText(draft.text)) return;
            setFaceGapText(draft); setVoiceReview(null); showDrawer("image");
          }}
          onSelection={(destination, part) => insertVoiceReview(destination, part, true)}
          onStackedShelfPreview={!drawer && !blocked ? (source, corrected) => {
            if (stackedVoiceSource.current !== source) return;
            const parsed = parseStackedShelfBrief(corrected);
            if (parsed.kind !== "ready") return;
            stackedVoiceSource.current = null;
            setStackedShelfVoice(parsed.draft); setVoiceReview(null); showDrawer("image");
          } : undefined}
          onShelfPreview={edit => {
            if (!voiceReview || blocked) return;
            clearArmQuestion();
            setShelfVoiceInput(edit); setVoiceReview(null); showDrawer("image");
          }} />}
        {taskHandoffVisible && <section className="astral-card" aria-label="Sesli görev taslağı">
          <h3>Sesli görev taslağı</h3>
          <p>Gönderilmedi. Gerekli izinler ayrıca istenir.</p>
        </section>}
        {!voiceReview && !taskHandoffVisible && ((latestReply && (!latestReply.conversation || composerOpen)) || (!latestReply && blocked)) &&
          <section className="astral-subtitle" aria-label={latestReply?.conversation ? "Sohbet yanıtı" : "Son AURA sonucu"}>
            <small>{latestReply?.conversation ? "YEREL SOHBET" : "SON AURA SONUCU"}</small>
            <div className="whitespace-pre-wrap">{latestReply?.content || sessionStateLabel(visibleSessionState)}</div>
          </section>}
        {latestReply?.content && (replay.active || ((!latestReply.conversation || composerOpen) && !voiceReview && !taskHandoffVisible)) && <div className="astral-chips">
          <label className="flex items-center gap-2 text-xs">
            Okuma hızı
            <select className="astral-pill" value={replayRate} disabled={replay.active}
              onChange={event => setReplayRate(Number(event.target.value))}>
              <option value="0.8">0,8×</option><option value="1">1×</option><option value="1.2">1,2×</option>
            </select>
          </label>
          {replay.active
            ? <>
              <button type="button" className="astral-pill" onClick={replay.stop}>Okumayı durdur</button>
              {replay.pauseAvailable && <button type="button" className="astral-pill"
                disabled={replay.pausePending} onClick={replay.pauseAfterChapter}>Bölüm bitince duraklat</button>}
            </>
            : <button type="button" className="astral-pill" disabled={!canReplay || announcements.playing}
                title={!canReplay ? "Tekrar okumak için sesi aç, etkin mikrofonu durdur ve yanıtı bekle." : undefined}
                onClick={() => replay.play(latestReply.content, replayRate)}>Son yanıtı seslendir</button>}
          {replay.retryAvailable && replay.retryPreview && !replay.active && <SpeechReplayRetryOptions
            preview={replay.retryPreview} continuing={replay.retryContinues} disabled={announcements.playing}
            onRetry={() => replay.retry(replayRate)} onRetryOne={() => replay.retry(replayRate, true)}
            onDiscard={replay.stop} />}
          <SpeechReplaySegments key={latestReply.id} raw={latestReply.content}
            disabled={replay.active || !canReplay || announcements.playing}
            onPlay={(index, scope) => replay.play(latestReply.content, replayRate, index, scope)} />
          {replay.message && <span role={replay.state === "error" ? "alert" : "status"} className="text-xs">{replay.message}</span>}
        </div>}
        {visibleSessionState === "awaiting_approval" && <div className="astral-chips"><button type="button" className="astral-pill" onClick={() => showDrawer()}>Bağımsız Owner onayı gerekiyor · İncele</button><button type="button" className="astral-pill" onClick={() => { setSessionState("idle"); setTaskId(null); setTaskState("BEKLEMEDE"); }}>Yeni komut (onayı değiştirmez)</button></div>}
        {composerOpen && composerMode === "task" && <details>
          <summary className="astral-status cursor-pointer">Görev ve 3B örnekleri</summary>
          <div className="astral-chips">{quick.map(value => <button type="button" className="astral-pill" key={value} disabled={blocked}
            onClick={() => prepareTaskDraft(value)}>{value}</button>)}
            <button type="button" className="astral-pill" onClick={() => showDrawer()}>Sistem durumu</button>
            <button type="button" className="astral-pill" onClick={() => showDrawer("evolution")}>Evrim önerileri</button></div>
        </details>}
        {diskWarning.active && diskWarning.reading?.warning && <div className="astral-chips">
          <span role="alert">{diskWarning.reading.band === "unavailable"
            ? "Son disk uyarısı açık; yeni ölçüm alınamıyor."
            : "AURA Core’un çalıştığı bilgisayarda disk alanı düşük."}</span>
          <button type="button" className="astral-pill" onClick={diskWarning.stop}>Disk izlemesini durdur</button>
        </div>}
        {localReminder.notice && <div className="astral-chips">
          <span role="status">{localReminder.notice.job === "daily-summary"
            ? "Günün planını gözden geçirme zamanı." : "Disk alanını kontrol etme zamanı."}</span>
          <button type="button" className="astral-pill" onClick={() => {
            if (localReminder.notice?.job === "daily-summary") showDrawer("agenda");
            else showDrawer();
            localReminder.dismiss();
          }}>{localReminder.notice.job === "daily-summary" ? "Ajandayı aç" : "Sistem panelini aç"}</button>
          <button type="button" className="astral-pill" onClick={localReminder.dismiss}>Hatırlatmayı kapat</button>
          <button type="button" className="astral-pill" onClick={localReminder.stop}>Kuralı durdur</button>
        </div>}
        {armQuestion && armQuestion.revision === openToyRevision && composerMode === "task" &&
          <ToyArmClarification angle={armQuestion.question.angleDegrees} busy={blocked}
            onChoose={choosePendingArm} onCancel={() => { clearArmQuestion(); setLocalSceneStatus("Kol seçimi iptal edildi."); }} />}
        {toyPitchReview && toyPitchReview.revision === toyPitchScope && <section className="astral-card" aria-label="Kolun X ekseni önerisi">
          <p role="status">{toyPitchReview.operation.partId === "toy.arm.left" ? "Sol" : "Sağ"} kol: X ekseni açısı {toyPitchReview.operation.angleDegrees}°. Diğer kol ve yana kaldırma açısı değişmez.</p>
          <button type="button" className="astral-pill" onClick={() => applyToyPitch(toyPitchReview)}>X ekseni dönüşünü uygula</button>
          <button type="button" className="astral-pill" onClick={() => { if (pendingToyPitch.current === toyPitchReview) clearArmQuestion(); }}>Dönüşten vazgeç</button>
        </section>}
        {localSceneStatus && <p className="astral-status" role="status">{localSceneStatus}</p>}
        <div className="astral-composer-toggle-row">
          <button ref={composerToggleRef} type="button" className="astral-pill astral-composer-toggle"
            aria-expanded={composerOpen} aria-controls="aura-text-panel"
            onClick={event => composerOpen ? closeComposer(event.currentTarget) : openComposer()}>
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m3 10 5-5 5 5" /></svg>
            {composerOpen ? "Yazı panelini gizle" : "Yazı panelini aç"}
          </button>
        </div>
        <section id="aura-text-panel" className="astral-text-panel" aria-label="AURA yazı paneli" hidden={!composerOpen}
          onKeyDown={event => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            closeComposer();
          }}>
          <div className="astral-text-panel-heading">
            <h2>Yazı paneli</h2>
            <button type="button" ref={composerCloseRef} className="astral-pill" onClick={() => closeComposer()}>Yazıyı gizle</button>
          </div>
        <div className="astral-chips" role="group" aria-label="AURA ile ne yapmak istiyorsun?">
          <button type="button" className="astral-pill" aria-pressed={composerMode === "chat"}
            onClick={() => setComposerMode("chat")}>Sohbet</button>
          <button type="button" className="astral-pill" aria-pressed={composerMode === "task"}
            onClick={() => setComposerMode("task")}>Görev / 3B</button>
        </div>
        <form className="astral-command" onSubmit={handleSubmit}>
          {/* Keep both editors mounted: replacing one textarea's controlled
              value on mode changes clears the browser's undo transaction. */}
          <AuraVoiceComposer inputRef={composerMode === "chat" ? commandInputRef : null}
            mode="chat" active={composerMode === "chat"} sceneOpen={false}
            value={chatDraft} blocked={blocked} onChange={setChatDraft} />
          <AuraVoiceComposer inputRef={composerMode === "task" ? commandInputRef : null}
            mode="task" active={composerMode === "task"} sceneOpen={Boolean(hologramTarget) && mainView === "hud"}
            value={command} blocked={blocked} extraHelp={visibleTaskDraftOffer ? "aura-task-draft-offer" : undefined} onChange={value => {
              setTaskDraftOffer(null);
              setCommand(value);
              if (!value.trim()) setVoiceTaskDraft(false);
            }} />
          <button type="submit" className="astral-pill astral-send" disabled={blocked || !astralDraftCanSubmit(composerMode === "chat" ? chatDraft : command)}>{composerMode === "chat" ? "Sohbeti gönder" : localSceneFileDraft ? "Dosya biçimini kontrol et" : localNavigationDraft ? "Yerel kısayolu aç" : localDeskDraft ? "Masa konumunu önizle" : localLampFinishDraft ? "Lamba yüzeyini önizle" : localToyPitchDraft ? "Kol dönüşünü önizle" : "Görevi gönder"}</button>
        </form>
        {visibleTaskDraftOffer && <section className="astral-task-draft-offer" aria-label="Görev taslağı önerisi">
          <p id="aura-task-draft-offer" role="status">Mevcut 3B taslağın değişmedi. İstersen aşağıdaki öneriyle değiştir.</p>
          <p className="astral-task-draft-candidate">{visibleTaskDraftOffer.candidate}</p>
          <div className="astral-chips">
            <button type="button" className="astral-pill" disabled={blocked} onClick={() => resolveTaskDraftOffer(false)}>Mevcut taslağı koru</button>
            <button type="button" className="astral-pill" disabled={blocked} onClick={() => resolveTaskDraftOffer(true)}>Taslağı öneriyle değiştir</button>
          </div>
        </section>}
        {mainView === "hud" && !hologramTarget && <section className="astral-local-projects"
          aria-label="Yerel 3B taslakları" hidden={composerMode !== "task"}>
          <h3>Yerel 3B taslakları</h3>
          <p>Bu cihazdaki robot ve lamba dosyalarını önce inceleyip istersen açabilirsin.</p>
          <LocalToyRobotProject history={null} busy={blocked} onOpen={openToyRobotProject} />
          <LocalLampProject history={null} busy={blocked} onApply={openLampProject} />
        </section>}
        {composerMode === "task" && <LocalNavigationHelp />}
        <p id="aura-composer-key-help" className="astral-status">Enter gönderir. Shift + Enter yeni satır açar.</p>
        {composerMode === "task" && hologramTarget && mainView === "hud" && <p id="aura-scene-command-help" className="astral-status">{hologramModelId === "lamp-v1" ? "Lamba: Modeli yüzde 20 büyüt · Rengini mavi yap · Abajur genişliğini 1,40 model birimi yap · Gövde uzunluğunu 1,40 model birimi yap · Abajuru seç · Lambanın yüzeyini mat yap · Geri al · Yinele" : hologramModelId === "toy-robot-v1" ? "Oyuncak robot: Rengini mavi yap · Robotu yüzde 20 büyüt · Sol kolu 30 derece kaldır · Sol kolu X ekseninde 15 derece döndür · Geri al · Yinele" : "3B komutları: Parçaları ayır · Birleştir · Sola döndür"}</p>}
        </section>
        {composerOpen && !capture && <div className="astral-chips" role="group" aria-label="Yerel mikrofon başlatma seçenekleri">
          <OneWayRecordControl className="astral-pill" voice={voice} idleLabel="Mikrofon" stopLabel="Durdur"
            blocked={blocked || duplexMicBusy || continuousMicBusy || replay.active} />
          <ContinuousListenControl className="astral-pill" voice={continuousVoice} idleLabel="Sürekli dinle"
            blocked={blocked || duplexMicBusy || micCapturing || replay.active} />
        </div>}
        {continuousVoice.active && continuousVoice.skipPiece && <div className="astral-chips">
          <ContinuousRecognitionSkip className="astral-pill" voice={continuousVoice} />
        </div>}
        {continuousVoice.starting && !(quietHome && preparingCapture) && <p className="astral-status" role="status"
          aria-live={preparingCapture ? "off" : undefined}>Yerel dinleme hazırlanıyor. İstersen iptal edebilirsin.</p>}
        {continuousVoice.problem && <p className="astral-status" role="status">{continuousVoice.problem}</p>}
        {visibleLampFinish && <LampSurfaceReview plan={visibleLampFinish} onApply={applyReviewedLampFinish}
          onCancel={plan => { if (pendingLampFinish.current === plan) clearLampFinish(); }} />}
        {mainView === "hud" && hologramModelId === "lamp-v1" && hologramTarget && lampHistory && (
          <><LampArrangementControls arrangement={lampHistory.current.arrangement ?? "assembled"} blocked={blocked} onChange={setOpenLampArrangement} />
          <DeferredSceneBoundary surface="section">
            <LampHorizontalSection key={lampSceneState ? lampSceneKey(lampSceneState) : hologramTarget} target={hologramTarget} blocked={blocked} lampSceneState={lampSceneState} />
          </DeferredSceneBoundary>
          <p className="astral-status">Dış yüzey: {lampHistory.current.finish ? lampFinishLabel(lampHistory.current.finish) : "Özgün yüzey"}.</p>
          <p className="astral-status">Gövde çubuğu: {formatShadeWidth(lampBodyLength(lampHistory.current))} model birimi (sahne ölçeği öncesi).</p></>
        )}
        {mainView === "hud" && hologramModelId === "lamp-v1" && hologramTarget && lampHistory && (
          <section aria-label="Abajur genişliği ayarı" className="astral-chips">
            <button type="button" className="astral-pill" disabled={blocked || lampHistory.current.shadeWidth <= SHADE_WIDTH.min}
              onClick={() => adjustOpenLampShade(-10)}>Abajuru daralt</button>
            <span>Abajur: {formatShadeWidth(lampHistory.current.shadeWidth)} model birimi (sahne ölçeği öncesi)</span>
            <button type="button" className="astral-pill" disabled={blocked || lampHistory.current.shadeWidth >= SHADE_WIDTH.max}
              onClick={() => adjustOpenLampShade(10)}>Abajuru genişlet</button>
          </section>
        )}
        {voice.state === "transcribing" && <button type="button" className="astral-pill"
          onClick={voice.cancelTranscription}>Ses metni beklemeyi iptal et</button>}
        {voice.message && !(quietHome && preparingCapture && voice.state === "starting") &&
          <div role={voice.state === "error" ? "alert" : "status"} className="astral-status"
            aria-live={preparingCapture && voice.state === "starting" ? "off" : undefined}>{voice.message}</div>}
        <div className="astral-status" data-voice-session-status
          hidden={quietVoiceOnly && !continuousDetail ||
            (quietHome && activity.mode === "standby" && (preparingCapture || (!continuousVoice.active && !micCapturing)))}>
          {!quietVoiceOnly && (crestMode.mode === "recognizing" ? crestMode.label : visibleSessionState === "listening" && fullDuplex.waitingForWake
            ? astralSignals.wake.label : sessionStateLabel(visibleSessionState))}
          {taskActive && taskState !== "BEKLEMEDE" && <> · {taskState}{eventsConnected && " · GÜVENLİ OLAY BAĞLANTISI"}</>}
          {continuousDetail && <>{!quietVoiceOnly && " · "}{continuousDetail}</>}
        </div>
      </footer>
      <SystemDrawer open={drawer} captureStop={drawer ? captureStop : null} startSection={drawerSection} onClose={closeDrawer} onLeaveImage={dropStackedShelfVoice} sections={{
        system: <section className="astral-card"><h3>CANLI CORE DURUMU</h3>
          <section className="space-y-2" aria-label="Yerel disk alanı uyarısı">
            <h4>Disk alanı uyarısı</h4>
            <p>Bu oturumda AURA Core’un izlediği diskin boş alanını kontrol eder. Dosyaları taramaz veya değiştirmez.</p>
            {diskWarning.available ? <>
              <button type="button" className="astral-pill" aria-pressed={diskWarning.active}
                onClick={diskWarning.active ? diskWarning.stop : diskWarning.start}>
                {diskWarning.active ? "Disk izlemesini durdur" : "Bu oturumda disk alanını izle"}
              </button>
              {diskWarning.active && <p role="status">{!diskWarning.reading ? "Ölçüm bekleniyor."
                : diskWarning.reading.band === "unavailable" ? "Güncel AURA Core ölçümü alınamadı."
                : diskWarning.reading.warning ? "Düşük disk alanı uyarısı etkin." : "Düşük disk alanı uyarısı yok."}</p>}
            </> : <p>Yalnızca aynı cihazdaki yerel AURA oturumunda kullanılabilir.</p>}
          </section>
          <StatusItem label="Çekirdek" value={kernelStatus} /><StatusItem label="Gateway" value={gatewayStatus} /><StatusItem label="PermissionEngine" value={permissionStatus} /><StatusItem label="EventBus" value={eventBusStatus} /><StatusItem label="Öğrenme" value={learningStatus} />
          <p>Görev: {taskState} {taskId && <small>{taskId}</small>}</p><p>Plan: {plan.map(step => step.tool_name).join(" → ") || "Direktif bekleniyor"}</p><p>{sources.length} araştırma olayı · {approvals.length} yetki olayı</p>
          {approvals.map((event, index) => <p key={event.id ?? index}>{event.event ?? event.type}</p>)}
          <a href="http://localhost:8766/" target="_blank" rel="noopener noreferrer">Bağımsız Owner incelemesini aç</a>
          <details><summary>Olay günlüğü</summary>{telemetry.map((line, index) => <p key={index}>{line}</p>)}</details>
        </section>,
        voice: <><section className="astral-card" aria-label="Yanıt sesi ve yerel süreler">
          <h3>Yanıt sesi</h3>
          <button type="button" className="astral-pill" aria-pressed={speechEnabled} onClick={() => {
            const enabled = !speechEnabled;
            fullDuplex.setOutputEnabled(enabled);
            if (!enabled) window.dispatchEvent(new Event("aura:voice-mute"));
            setSpeechEnabled(enabled);
          }} aria-label="Yanıt sesi">{speechEnabled ? "Yanıt sesi açık" : "Yanıt sesi kapalı"}</button>
        {voice.available && <details className="astral-status">
          <summary>Yerel ses süresi karşılaştırması</summary>
          <label><input type="checkbox" checked={voice.timingSummary.enabled}
            onChange={event => voice.enableTimingSummary(event.currentTarget.checked)} /> Oturumda süreleri karşılaştır</label>
          <p>Yalnızca Durdur sonrası başarılı son 12 yerel metin dönüşümünün süreleri. Ses ve metin bu ölçüme kaydedilmez.</p>
          {voice.timingSummary.enabled && <>
            <button type="button" className="astral-pill" onClick={voice.resetTimingSummary}>Ölçümleri temizle</button>
            {voice.timingSummary.metrics ? <dl>
              <dt>Başarılı örnek</dt><dd>{voice.timingSummary.metrics.count}</dd>
              <dt>Durdur → metin sonucu ortancası</dt><dd>{voice.timingSummary.metrics.totalMedianMs} ms</dd>
              <dt>En kısa / en uzun</dt><dd>{voice.timingSummary.metrics.totalMinMs} / {voice.timingSummary.metrics.totalMaxMs} ms</dd>
              <dt>Kayıt kapanışı / yerel istek ortancası</dt>
              <dd>{voice.timingSummary.metrics.recordingFinishMedianMs} / {voice.timingSummary.metrics.requestMedianMs} ms</dd>
            </dl> : <p>Henüz başarılı bir ölçüm yok.</p>}
          </>}
        </details>}
        {voice.timing && <details className="astral-status">
          <summary>Son yerel ses metni süresi</summary>
          <p>Durdur → metin sonucu: {voice.timing.totalMs} ms</p>
          <p>Kayıt kapanışı: {voice.timing.recordingFinishMs} ms · Yerel istek: {voice.timing.requestMs} ms</p>
          <p>Bu ölçüm AURA yanıtını veya ilk sesini içermez. Yalnızca son deneme için oturumda görünür.</p>
        </details>}
        </section><SemanticIntentReview draft={command} blocked={blocked} sceneOpen={Boolean(hologramTarget)}
          onNavigate={(target) => {
            if (target === "system_status") showDrawer();
            if (target === "agenda") showDrawer("agenda");
            if (target === "scene_view" && hologramTarget) { setMainView("hud"); closeDrawer(); }
          }} /><section className="astral-card" aria-label="Sesli olay bildirimleri">
          <h3>SESLİ OLAY BİLDİRİMLERİ</h3>
          <p>Bu oturumda görev bitişlerini, onay bekleyen görevleri ve yerel servis uyarılarını ayrıntı okumadan bildirir.</p>
          <button type="button" className="astral-pill" aria-pressed={announcements.enabled}
            disabled={!speechEnabled} onClick={announcements.toggle}>{announcements.enabled ? "Bildirimleri sustur" : "Sesli bildirimleri aç"}</button>
          {announcements.feedback && <p role="status">{announcements.feedback}</p>}
        </section><ChatTranscript turns={visibleChatHistory} /><FullDuplexPanel voice={fullDuplex} goal={command} replayActive={replay.active} replyTiming={visibleReplyTiming} turnTrace={visibleTurnTrace} outputEnabled={speechEnabled}
          conversationStartBlocked={blocked || micCapturing || continuousMicBusy}
          persistentCaptureStop={Boolean(capture)} /></>,
        evolution: <><ContinuousEvolutionQuickControl /><EvolutionReviewPanel /></>,
        image: <LocalImageStudio contourVoiceSource={voiceReview} shelfVoiceInput={shelfVoiceInput}
          stackedShelfVoice={stackedShelfVoice} onStackedShelfVoiceUsed={consumeStackedShelfVoice}
          onShelfVoiceInputUsed={input => setShelfVoiceInput(current => current === input ? null : current)}
          primitiveVoiceInput={primitiveVoiceInput} onPrimitiveVoiceInputUsed={consumePrimitiveVoiceInput}
          appliedHistory={primitiveHistory} onHistoryChange={commitPrimitiveHistory}
          axisOffsetText={axisOffsetText} onAxisOffsetTextUsed={consumeAxisOffsetText}
          quarterTurnText={quarterTurnText} onQuarterTurnTextUsed={consumeQuarterTurnText}
          faceGapText={faceGapText} onFaceGapTextUsed={consumeFaceGapText}
          voicePart={primitiveVoicePart} onVoicePartUsed={consumePrimitiveVoicePart} blocked={blocked} />,
        games: <LocalAsteroidPreview />,
        documents: <LocalDocumentPreview />,
        agenda: <LocalCalendarPreview />,
        tools: <><StageCControlPanel /><ScheduleDraftPreview reminder={localReminder} /><LocalMailReview /><details><summary>Kurgusal e-posta örneği</summary><LocalReplyPreview /></details><LocalTaskPreview /><DuckingPreview /><LocalModelReadiness /><details><summary>Model yönlendirme örneği</summary><LocalRoutePreview /></details><LocalParallelResearch /><DeviceInventoryPreview /><LocalPluginManifest /><LocalPatchReview /><CapabilityWorkbench /></>,
      }} />
    </div>
    <AuraJarvisBridge conversationOnly={conversationOnly} directive={assistantDirective} researchOutput={researchOutput} requestId={assistantRequestId} replyIdentity={activeReplyId.current} onStatus={handleVoiceStatus} speakThroughSession={fullDuplex.speak} stopSessionSpeech={(sessionId) => fullDuplex.interrupt(false, sessionId)} sessionActive={fullDuplex.active} speechSessionId={fullDuplex.sessionId} enableSpeech={speechEnabled} history={assistantHistory} onDelta={handleAssistantDelta} onPrivateModelActivity={handlePrivateModelActivity} replyProbe={validReplyProbe} onReplyTiming={handleReplyTiming} onTurnTrace={handleTurnTrace} onVoiceLimit={handleVoiceLimit} onVoiceIncomplete={handleVoiceIncomplete} onVoiceContextReady={handleVoiceContextReady} localAcousticReplay={localAcousticReplay?.replyId === activeReplyId.current ? localAcousticReplay : undefined} />
  </>;
}
