import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useAuraVoice } from "./voice/useAuraVoice";
import { useContinuousAuraVoice } from "./voice/useContinuousAuraVoice";
import DynamicHologram3D, { type VisualizationModelId } from "./components/DynamicHologram3D";
import { classifyCreativeScene } from "./components/creativeScenes";
import { releaseAcknowledgedHudDrag } from "./components/hudDragRelease";
import { connectHudScene } from "./components/hudSceneConnection";
import { createHudStatusRefresh } from "./components/hudStatusRefresh";
import HudDisplayStatus, { type HudDisplayPosition } from "./components/HudDisplayStatus";
import HudCommandControls from "./components/HudCommandControls";
import { activeHudCaptureSession, describeHudBriefingRows, HudRequestFailure, hudRequestError, type HudCaptureSession } from "./components/hudCommandState";
import { astralAttestorLabel } from "./components/AstralAttestorHealth";
import HudGameStudio from "./components/HudGameStudio";
import HudPanelNavigator from "./components/HudPanelNavigator";
import { focusVisibleHudPanel, settleHudDismissal, type HudDismissal } from "./components/hudPanelFocus";
import HudPanelDisplayTransfer, { type PlacementTopology, type TransferResult } from "./components/HudPanelDisplayTransfer";
import HudPanelPlacement, { type PlacementAction, type PlacementResult } from "./components/HudPanelPlacement";
import HudPanelKeyboardMove, { type PanelDirection, type PanelMoveResult } from "./components/HudPanelKeyboardMove";
import { getContinuousEvolutionStatus, setContinuousEvolution,
  type ContinuousEvolutionStatus } from "./api/client";
import "./hud.css";

const panelKindLabels = new Map([
  ["object", "NESNE"], ["game", "OYUN"], ["hologram", "HOLOGRAM"], ["briefing", "GÜNÜN PLANI"],
]);
type Region = {
  label: string; x: number; y: number; width: number; height: number;
  verified: false; source: "model_estimate";
};
type MediaAsset = { url: string; page: string; artist: string; license: string };
type Panel = {
  id: string; displayId: number; x: number; y: number; canUndoPlacement?: boolean;
  title: string; kind: string; copy: string; media: MediaAsset | null;
};
type Scene = {
  displayId: number; primary: boolean; interactive: boolean;
  placementTopology?: PlacementTopology | null;
  displayPosition?: HudDisplayPosition | null;
  bounds: { x: number; y: number; width: number; height: number } | null;
  panels: Panel[]; regions: Region[]; screenRevision: number | null;
};
type HUDDesktop = {
  hudSetInteractive?: (enabled: boolean) => Promise<boolean>;
  onHudInteractive?: (listener: (value: boolean) => void) => () => void;
  hudGetScene?: () => Promise<Scene | null>;
  onHudScene?: (listener: (value: Scene) => void) => () => void;
  hudPublishPanel?: (panel: { title: string; kind: string; copy?: string }) => Promise<string | null>;
  hudUpdatePanel?: (id: string, media: MediaAsset) => Promise<boolean>;
  hudDismissPanel?: (id: string) => Promise<boolean>;
  hudSetRegions?: (regions: Region[], screenRevision: number) => Promise<boolean>;
  hudNudgePanel?: (id: string, direction: PanelDirection, fine: boolean) => Promise<PanelMoveResult>;
  hudTransferPanel?: (id: string, target: number, revision: number) => Promise<TransferResult>;
  hudPanelPlacement?: (id: string, action: PlacementAction) => Promise<PlacementResult>;
  hudDragStart?: (id: string) => Promise<boolean>;
  hudDragEnd?: () => Promise<boolean>;
};
declare global {
  interface Window { auraDesktop?: HUDDesktop & {
    minimize?: () => Promise<void>; maximize?: () => Promise<void>; close?: () => Promise<void>;
  }; }
}
async function postHUD<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    credentials: "same-origin", body: JSON.stringify(body),
  });
  if (!response.ok) throw hudRequestError(response.status);
  return response.json() as Promise<T>;
}

function splitShowRequest(transcript: string): string[] {
  const request = transcript.trim().replace(/^aura[\s,:;.!?-]*/i, "")
    .replace(/^bana\s+/i, "").replace(/\s+(göster(?:ir misin)?|show(?: me)?)\s*[.!?]*$/i, "").trim();
  return request.split(/\s*(?:,|\s+ve\s+|\s+and\s+|\s*&\s*)\s*/i)
    .map(value => value.trim().slice(0, 100))
    .filter(Boolean).slice(0, 5);
}

function localVisualizationModel(title: string): VisualizationModelId {
  // A closed set of illustrative local models; no model choice grants tool permission.
  const request = title.toLocaleLowerCase("tr-TR");
  const creative = classifyCreativeScene(request);
  if (creative) return creative;
  return /motor/.test(request) ? "motor-v1"
    : /(dişli|gear)/.test(request) ? "gear-v1"
    : /(küre|sphere)/.test(request) ? "sphere-v1"
    : "procedural-object-v1";
}

function Schematic({ title }: { title: string }) {
  return <div className="hud-schematic" aria-label={"Temsili teknik çizim: " + title}>
    <svg viewBox="0 0 320 125" role="img" aria-label="Genel nesne şeması; gerçek CAD veya fotoğraf değil">
      <path d="M16 86 L52 70 L84 65 L115 34 Q158 18 213 36 L246 66 L289 71 L306 91 L300 101 L19 101 Z" />
      <path d="M103 65 L123 40 Q162 28 208 42 L232 66 Z M119 72 L245 72 M23 91 L305 91" />
      <circle cx="85" cy="102" r="20" /><circle cx="251" cy="102" r="20" />
      <path d="M145 42 L145 70 M39 77 L65 77 M270 77 L290 77" />
    </svg>
    <span>TEMSİLİ ÇİZİM · NESNENİN KİMLİĞİ DOĞRULANMADI</span>
  </div>;
}

export default function HudOverlay() {
  const [scene, setScene] = useState<Scene | null>(null);
  const currentScene = useRef(scene);
  currentScene.current = scene;
  const [transferStatus, setTransferStatus] = useState("");
  const [connected, setConnected] = useState(false);
  const [topic, setTopic] = useState("Porsche 911");
  const [question, setQuestion] = useState("Ekranda hangi nesneler var?");
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [continuous, setContinuous] = useState<ContinuousEvolutionStatus | null>(null);
  const [continuousBusy, setContinuousBusy] = useState(false);
  const continuousAction = useRef(false);
  const continuousRefresh = useRef<{ pause: () => void; sync: () => void } | null>(null);
  const monitorContinuous = Boolean(scene?.primary && scene.interactive);
  const [trusted, setTrusted] = useState<HudCaptureSession | null>(null);
  const panelArticles = useRef(new Map<string, HTMLElement>());
  const panelNavigator = useRef<HTMLSelectElement>(null);
  const emptyPanelStatus = useRef<HTMLParagraphElement>(null);
  const [dismissal, setDismissal] = useState<HudDismissal | null>(null);

  const trustedRef = useRef(trusted);
  trustedRef.current = trusted;

  useEffect(() => connectHudScene<Scene>(window.auraDesktop, setScene), []);

  useEffect(() => {
    if (!monitorContinuous) return;
    const refresh = createHudStatusRefresh(getContinuousEvolutionStatus, setContinuous,
      (run, delay) => window.setTimeout(run, delay), timer => window.clearTimeout(timer));
    const syncVisibility = () => refresh.setActive(document.visibilityState === "visible" && !continuousAction.current);
    const controls = { pause: () => refresh.setActive(false), sync: syncVisibility };
    continuousRefresh.current = controls;
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      if (continuousRefresh.current === controls) continuousRefresh.current = null;
      controls.pause();
    };
  }, [monitorContinuous, scene?.displayId]);

  const toggleContinuous = async () => {
    if (!continuous || continuousAction.current || !monitorContinuous || document.visibilityState !== "visible") return;
    continuousAction.current = true;
    continuousRefresh.current?.pause();
    setContinuousBusy(true);
    try {
      await setContinuousEvolution(continuous.state !== "RUNNING");
      setError("");
    } catch {
      setError("Kendini geliştirme durumu değiştirilemedi.");
    } finally {
      continuousAction.current = false;
      setContinuousBusy(false);
      continuousRefresh.current?.sync();
    }
  };

  const publishObject = useCallback(async (name: string) => {
    if (!name.trim()) return;
    try {
      await postHUD<{ status: string }>("/api/hud/panel",
        { title: name.trim().slice(0, 100), kind: "object" });
    } catch (cause) {
      setError(cause instanceof HudRequestFailure ? cause.message : "Panel gösterilemedi.");
    }
  }, []);

  const publishVisualization = useCallback(async (title: string, kind: "game" | "hologram") => {
    // The HUD remains a presentation surface. Only the authenticated Core endpoint
    // can create a panel; it must pass the existing PermissionEngine/MCP Gateway.
    const bounded = title.trim().slice(0, 100);
    if (!bounded) return;
    try {
      await postHUD<{ status: string }>("/api/hud/panel", { title: bounded, kind });
    } catch (cause) {
      setError(cause instanceof HudRequestFailure ? cause.message : "Görselleştirme paneli açılamadı.");
    }
  }, []);

  const readScreen = useCallback(async (prompt: string, session?: HudCaptureSession) => {
    const source = currentScene.current;
    const desktop = window.auraDesktop;
    if (!source?.primary || source.screenRevision == null || !desktop?.hudSetRegions) return;
    const sameScreen = () => currentScene.current?.displayId === source.displayId &&
      currentScene.current?.screenRevision === source.screenRevision;
    const skipped = () => setError("Ekran düzeni değişti; eski sonuç gösterilmedi.");
    setError(""); setScanning(true);
    try {
      const usable = activeHudCaptureSession(session ?? null, Date.now());
      const result = await postHUD<{ description: string; regions?: Region[]; bounding_boxes_verified: false }>(
        "/api/hud/screen/read",
        { prompt: prompt.slice(0, 400), confirmed: true,
          ...(usable ? { trusted_session_token: usable.token } : {}) });
      if (usable) setTrusted(previous => previous && previous.token === usable.token ?
        { ...previous, remaining: Math.max(0, previous.remaining - 1) } : previous);
      const regions = Array.isArray(result.regions) ? result.regions.filter(region =>
        region && region.verified === false && region.source === "model_estimate" &&
        [region.x, region.y, region.width, region.height].every(value =>
          typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1) &&
        region.x + region.width <= 1.001 && region.y + region.height <= 1.001
      ).slice(0, 8) : [];
      if (!sameScreen() || !await desktop.hudSetRegions(regions, source.screenRevision) || !sameScreen()) {
        skipped();
        return;
      }
      if (regions.length) {
        for (const item of regions) {
          if (!sameScreen()) { skipped(); return; }
          await desktop.hudPublishPanel?.({
            title: item.label, kind: "vision · unverified", copy: result.description.slice(0, 4000),
          });
        }
      } else {
        await desktop.hudPublishPanel?.({
          title: "YEREL EKRAN İNCELEMESİ", kind: "vision",
          copy: result.description.slice(0, 4000),
        });
      }
    } catch (cause) {
      setError(cause instanceof HudRequestFailure ? cause.message : "Ekran incelenemedi.");
      if (session) setTrusted(null);
    } finally { setScanning(false); }
  }, []);

  const showBriefing = async () => {
    try {
      setError("");
      const response = await fetch("/api/jarvis/briefing", { credentials: "same-origin", cache: "no-store" });
      if (response.status !== 200) throw new Error("Günlük özet kullanılamıyor (" + response.status + ")");
      const data = await response.json() as { plan?: unknown; alerts?: unknown };
      for (const [title, rows] of [["Günün Planı", data.plan], ["Kritik Uyarılar", data.alerts]] as const) {
        if (!Array.isArray(rows)) throw new Error("Geçersiz günlük özet");
        const copy = describeHudBriefingRows(rows);
        await window.auraDesktop?.hudPublishPanel?.({ title, kind: "briefing", copy: copy.slice(0, 4000) });
      }
    } catch (cause) {
      setError("Günlük özet alınamadı.");
    }
  };

  const handleTranscript = (transcript: string, wakeRequired: boolean) => {
    const phrase = transcript.trim();
    const command = wakeRequired ? /(?:^|\s)aura[\s,:;.!?-]*(.*)$/i.exec(phrase)?.[1]?.trim() : phrase;
    if (!command) return;
    if (["günün planı", "günaydın", "morning briefing", "kritik uyarılar"].includes(command.toLocaleLowerCase("tr-TR").replace(/[.!?]+$/, "").trim())) {
      void showBriefing();
    } else if (/(oyun|game).*(oluştur|başlat|yap|create|start)/i.test(command)) {
      void publishVisualization(command, "game");
    } else if (/(hologram|3d|3b|üç boyut)/i.test(command) ||
      (classifyCreativeScene(command) && /(tasarla|oluştur|modelle|çiz|yap|design|create|make)/i.test(command))) {
      void publishVisualization(command, "hologram");
    } else if (/\b(göster|show)\b/i.test(command)) {
      for (const name of splitShowRequest(command)) void publishObject(name);
    } else if (/ekran.*(oku|analiz|tara)|screen.*(read|analy[sz]e)/i.test(command)) {
      setQuestion(command.slice(0, 400));
      const session = trustedRef.current;
      if (session && Date.now() < session.until && session.remaining > 0) {
        void readScreen(command, session);
      } else {
        setError("Ekran okumak için masaüstü denetimlerinden oturum aç veya bir defalık onay ver.");
      }
    } else {
      setQuestion(command.slice(0, 400));
    }
  };
  const voice = useAuraVoice(text => handleTranscript(text, false));
  const wake = useContinuousAuraVoice(text => handleTranscript(text, true));

  useEffect(() => {
    if (!scene?.primary) return;
    const source = new EventSource("/api/events/stream", { withCredentials: true });
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    source.onmessage = event => {
      try {
        const item = JSON.parse(event.data) as { event?: string; data?: Record<string, unknown> };
        if (item.event === "HUDPanelShown" && typeof item.data?.title === "string") {
          const title = item.data.title.slice(0, 100);
          const kind = typeof item.data.kind === "string" ? item.data.kind : "object";
          void (async () => {
            const id = await window.auraDesktop?.hudPublishPanel?.({ title, kind });
            if (!id || kind !== "object") return;
            // User-initiated keyword only. No screenshot text is sent to Commons.
            try {
              const reply = await postHUD<{ results: MediaAsset[] }>(
                "/api/hud/media/search", { query: title });
              if (reply.results?.[0]) await window.auraDesktop?.hudUpdatePanel?.(id, reply.results[0]);
            } catch {
              // Keep explicitly-labelled, local illustrative wireframe on lookup failure.
            }
          })();
        }
        if (item.event === "HUDVisionScanStarted") setScanning(true);
        if (item.event === "HUDVisionScanEnded") setScanning(false);
      } catch { /* malformed events are ignored */ }
    };
    return () => { source.close(); setConnected(false); };
  }, [scene?.primary]);

  const armTrusted = async () => {
    try {
      const response = await postHUD<{ token: string; expires_in: number; captures_remaining: number }>(
        "/api/hud/session/start", { confirmed: true });
      setTrusted({ token: response.token, until: Date.now() + response.expires_in * 1000,
        remaining: response.captures_remaining });
      setError("");
    } catch (cause) { setError(cause instanceof HudRequestFailure ? cause.message : "Ekran okuma oturumu açılamadı."); }
  };
  const revokeTrusted = async () => {
    const session = trustedRef.current;
    setTrusted(null);
    if (session) await postHUD("/api/hud/session/revoke", { token: session.token }).catch(() => undefined);
  };
  const dragRoot = useRef<HTMLDivElement>(null);
  const dragPointer = useRef<{ pointerId: number; host: HTMLElement; started: Promise<boolean>; finishing: boolean } | null>(null);
  const finishDrag = useCallback((pointerId?: number, notify = true) => {
    const current = dragPointer.current;
    if (!current || current.finishing || (pointerId !== undefined && current.pointerId !== pointerId)) return;
    current.finishing = true;
    try {
      if (current.host.hasPointerCapture(current.pointerId)) current.host.releasePointerCapture(current.pointerId);
    } catch { /* A closed or detached renderer still requests native release. */ }
    if (!notify) { dragPointer.current = null; return; }
    // Drain this renderer's acknowledgement before a second gesture can start.
    void releaseAcknowledgedHudDrag(current.started, () => window.auraDesktop?.hudDragEnd?.()).finally(() => {
      if (dragPointer.current === current) dragPointer.current = null;
    });
  }, []);
  const startDrag = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    const host = dragRoot.current, desktop = window.auraDesktop;
    if (!scene?.interactive || !host || !desktop?.hudDragStart || dragPointer.current || !e.isPrimary || e.button !== 0) return;
    // Keep clicks on any nested panel control with the control, not the HUD root.
    const control = e.target instanceof Element ? e.target.closest(
      'button, a[href], input, select, textarea, summary, [contenteditable], [tabindex], [role="button"], [role="link"]',
    ) : null;
    if (control && e.currentTarget.contains(control)) return;
    try { host.setPointerCapture(e.pointerId); } catch { return; }
    const pending = { pointerId: e.pointerId, host,
      started: desktop.hudDragStart(id).catch(() => false), finishing: false };
    dragPointer.current = pending;
    // The originating renderer remains mounted after the panel leaves its screen.
    void pending.started.then(started => {
      if (!started && dragPointer.current === pending) finishDrag(pending.pointerId, false);
    });
  };
  useEffect(() => {
    const blur = () => finishDrag();
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("blur", blur); finishDrag(); };
  }, [finishDrag]);
  useEffect(() => { if (!scene?.interactive) finishDrag(); }, [scene?.interactive, finishDrag]);

  async function dismissPanel(id: string, button: HTMLButtonElement) {
    const desktop = window.auraDesktop;
    if (!scene?.interactive || !desktop?.hudDismissPanel) return;
    const attempt: HudDismissal = { panelId: id, displayId: scene.displayId, phase: "pending",
      recoverFocus: document.activeElement === button };
    setDismissal(attempt);
    let confirmed = false;
    try { confirmed = await desktop.hudDismissPanel(id); } catch { /* Shown locally below. */ }
    setDismissal(current => current === attempt
      ? { ...attempt, phase: confirmed ? "confirmed" : "failed" } : current);
  }

  useLayoutEffect(() => {
    if (!dismissal) return;
    if (dismissal.phase === "failed" && scene?.interactive && scene.displayId === dismissal.displayId
        && scene.panels.some(panel => panel.id === dismissal.panelId)) return;
    const result = settleHudDismissal(dismissal, scene, {
      stillInWindow: document.hasFocus(),
      viewportHasFocus: document.activeElement === document.body || document.activeElement === null,
      navigator: panelNavigator.current, empty: emptyPanelStatus.current,
    });
    if (result === "finished") setDismissal(null);
  }, [dismissal, scene]);


  const isPrimary = Boolean(scene?.primary);
  const activeSession = activeHudCaptureSession(trusted, Date.now());
  useEffect(() => {
    if (!trusted) return;
    if (!activeHudCaptureSession(trusted, Date.now())) {
      setTrusted(current => current === trusted ? null : current);
      return;
    }
    const timer = window.setTimeout(
      () => setTrusted(current => current === trusted ? null : current),
      Math.min(90_000, Math.max(0, trusted.until - Date.now())));
    return () => window.clearTimeout(timer);
  }, [trusted]);

  return <div ref={dragRoot} className={"hud-root hud-canvas" + (scanning ? " is-scanning" : "")}
    onPointerUp={event => finishDrag(event.pointerId)} onPointerCancel={event => finishDrag(event.pointerId)}
    onLostPointerCapture={event => finishDrag(event.pointerId)}>
    <div className="hud-identity">
      <b>A.U.R.A.</b>
      <HudDisplayStatus layerAvailable={connected || Boolean(scene)} primary={scene?.primary} position={scene?.displayPosition} />
      {isPrimary && scene?.interactive && (
        <button type="button" className="hud-evolution-top"
          aria-pressed={continuous?.state === "RUNNING"}
          disabled={continuousBusy || !continuous}
          aria-busy={continuousBusy}
          onClick={() => void toggleContinuous()}>
          <span className={continuous?.state === "RUNNING" ? "hud-evolution-pulse" : ""}>
            {continuous?.state === "RUNNING" ? "●" : "○"}
          </span>{" "}KENDİNİ GELİŞTİRME
          {!continuous && <small role="status">{continuousBusy ? "Değişiklik bekleniyor…" : "Durum bekleniyor…"}</small>}
          {continuous && <small>
            {continuous.scanned_candidates} TARANAN · {continuous.queued_packages} KUYRUKTA · {continuous.active_count} AKTİF
            <span title="Bağımsız doğrulayıcı durumu; işlem izni göstermez.">
              {" · Doğrulayıcı: "}{astralAttestorLabel(continuous.attestor_health?.state)}
            </span>
          </small>}
        </button>
      )}
    </div>
    {isPrimary && <div className="hud-orbit" aria-hidden="true"><i /><i /><i /></div>}
    {scanning && isPrimary && <div className="hud-sweep" aria-label="Görsel analiz sürüyor" />}
    {(scene?.regions ?? []).map((region, index) => <div key={index} className="hud-region"
      style={{ left: region.x * 100 + "%", top: region.y * 100 + "%",
        width: region.width * 100 + "%", height: region.height * 100 + "%" }}>
      <span className="hud-region-tag">{region.label} · MODEL TAHMİNİ</span>
      <div className="hud-region-reticle" />
    </div>)}
    {scene?.interactive && scene.panels.length > 0 && <HudPanelNavigator panels={scene.panels} selectRef={panelNavigator}
      onJump={id => focusVisibleHudPanel(scene.panels, id, key => panelArticles.current.get(key))} />}
    {scene?.interactive && scene.panels.length === 0 &&
      <p className="hud-no-panels" ref={emptyPanelStatus} tabIndex={-1}>Bu ekranda açık panel yok.</p>}
    {(scene?.panels ?? []).map(panel => <article aria-label={panel.title} tabIndex={scene?.interactive ? -1 : undefined}
      ref={node => {
        if (node) panelArticles.current.set(panel.id, node);
        else panelArticles.current.delete(panel.id);
      }} className={"hud-float" + (scene?.interactive ? " is-interactive" : "")} key={panel.id}
      style={{ left: panel.x - (scene?.bounds?.x ?? 0),
        top: panel.y - (scene?.bounds?.y ?? 0),
        maxHeight: Math.max(0, (scene?.bounds?.height ?? 145) - (panel.y - (scene?.bounds?.y ?? 0)) - 8) }}>
      <header className={scene?.interactive ? "can-drag" : ""}
        onPointerDown={e => startDrag(e, panel.id)}>
        <span>✧ {panel.kind.startsWith("vision") ? "GÖRSEL TAHMİN" : panelKindLabels.get(panel.kind) ?? "PANEL"}</span>
        {scene?.interactive && <div className="hud-float-actions">
          {window.auraDesktop?.hudNudgePanel && <HudPanelKeyboardMove title={panel.title}
            move={(direction, fine) => window.auraDesktop?.hudNudgePanel?.(panel.id, direction, fine)} />}
          {window.auraDesktop?.hudDismissPanel && <button type="button" onPointerDown={e => e.stopPropagation()}
            aria-label={panel.title + " panelini kapat"}
            aria-disabled={dismissal?.panelId === panel.id && dismissal.phase === "pending"}
            onClick={event => {
              if (dismissal?.panelId !== panel.id || dismissal.phase !== "pending") {
                void dismissPanel(panel.id, event.currentTarget);
              }
            }}>×</button>}
        </div>}
      </header>
      <h2 className="hud-float-title">{panel.title}</h2>
      {scene?.interactive && dismissal?.displayId === scene.displayId
        && dismissal.panelId === panel.id && dismissal.phase === "failed" &&
        <p role="alert">Panel kapatılamadı. Yeniden deneyebilirsin.</p>}
      {panel.kind === "game" ? <HudGameStudio interactive={Boolean(scene?.interactive)} /> :
       panel.kind === "hologram" ? <div className="hud-hologram">
         <DynamicHologram3D target={panel.title} modelId={localVisualizationModel(panel.title)} active={true} />
       </div> : panel.media ? <div className="hud-media">
        <img src={panel.media.url} alt={panel.title + " — Wikimedia Commons görseli"}
          referrerPolicy="no-referrer" loading="lazy" />
        <div className="hud-media-meta">{panel.media.license} · {panel.media.artist || "Wikimedia Commons"}</div>
        <div className="hud-media-source">WIKIMEDIA COMMONS · HARİCÎ ARAMA · KAYNAK MEVCUT</div>
      </div> : panel.copy ? <p tabIndex={scene?.interactive ? 0 : undefined} style={panel.kind === "briefing" ? { whiteSpace: "pre-wrap" } : undefined}>{panel.copy}</p> : <Schematic title={panel.title} />}
      {panel.copy && panel.media && <p tabIndex={scene?.interactive ? 0 : undefined}>{panel.copy}</p>}
      {scene?.interactive && window.auraDesktop?.hudPanelPlacement &&
        <HudPanelPlacement title={panel.title} canUndo={panel.canUndoPlacement === true}
          change={action => window.auraDesktop?.hudPanelPlacement?.(panel.id, action)} />}
      {scene?.interactive && scene.placementTopology?.targets.length && window.auraDesktop?.hudTransferPanel
        ? <HudPanelDisplayTransfer key={scene.placementTopology.revision} title={panel.title}
          topology={scene.placementTopology}
          move={(target, revision) => window.auraDesktop?.hudTransferPanel?.(panel.id, target, revision)}
          announce={setTransferStatus} /> : null}
      <footer>{panel.kind.startsWith("vision") ? "MODEL TAHMİNİ · DOĞRULANMADI" :
        panel.kind === "briefing" ? "GÖREV DURUMU · SALT OKUNUR" : panel.media ? "KAYNAKLI GÖRSEL · ATIF YUKARIDA" : "TEMSİLİ GÖSTERİM"}</footer>
    </article>)}
    <span className="sr-only" role="status">{scene?.interactive ? transferStatus : ""}</span>
    <div className="hud-hint">CTRL + ALT + H · {scene?.interactive ? "ETKİLEŞİM AÇIK" : "TIKLAMA MASAÜSTÜNE GEÇER"}</div>
    {isPrimary && scene?.interactive && <HudCommandControls
      topic={topic} question={question} scanning={scanning} sessionRemaining={activeSession?.remaining}
      recording={voice.state === "recording"} wakeActive={wake.active} error={error}
      onClose={() => void window.auraDesktop?.hudSetInteractive?.(false)} onTopic={setTopic} onQuestion={setQuestion}
      onImage={() => splitShowRequest(topic).forEach(name => void publishObject(name))}
      onHologram={() => void publishVisualization(topic, "hologram")}
      onGame={() => void publishVisualization(topic, "game")} onBriefing={() => void showBriefing()}
      onRead={() => void readScreen(question, activeSession ?? undefined)}
      onSession={() => activeSession ? void revokeTrusted() : void armTrusted()}
      onRecord={() => voice.state === "recording" ? voice.stop() : voice.start()}
      onWake={() => wake.active ? wake.stop() : void wake.start()} />}
  </div>;
}
