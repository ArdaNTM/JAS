import OneWayRecordControl from "./components/OneWayRecordControl";
import ContinuousListenControl, { ContinuousRecognitionSkip } from "./components/ContinuousListenControl";
import { lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { useAuraVoice } from "./voice/useAuraVoice";
import { useContinuousAuraVoice } from "./voice/useContinuousAuraVoice";
import DynamicHologram3D from "./components/DeferredHologram3D";
import type { VisualizationModelId } from "./components/DynamicHologram3D";
import { classifyCreativeScene } from "./components/creativeSceneKind";
import DeferredSceneBoundary from "./components/DeferredSceneBoundary";
import { getContinuousEvolutionStatus, setContinuousEvolution,
  type ContinuousEvolutionStatus } from "./api/client";
import { astralAttestorLabel } from "./components/AstralAttestorHealth";
import { hudActionError, HudHttpError, hudPanelLabel } from "./components/hudTurkishCopy";
import { createDesktopHudDrag } from "./spatial/desktopHudDrag";
import { subscribeDesktopHudScene } from "./spatial/desktopHudSceneSubscription";
import "./hud.css";

const HudGameStudio = lazy(() => import("./components/HudGameStudio"));

type Region = {
  label: string; x: number; y: number; width: number; height: number;
  verified: false; source: "model_estimate";
};
type MediaAsset = { url: string; page: string; artist: string; license: string };
type Panel = {
  id: string; displayId: number; x: number; y: number;
  title: string; kind: string; copy: string; media: MediaAsset | null;
};
const panelDirections = [["left", "Sola"], ["right", "Sağa"], ["up", "Yukarı"], ["down", "Aşağı"]] as const;
type PanelDirection = typeof panelDirections[number][0];
type DisplayChoice = { id: number; number: number; primary: boolean };
type ScreenArea = { x: number; y: number; width: number; height: number };
type Scene = {
  displayId: number; primary: boolean; interactive: boolean;
  bounds: ScreenArea | null;
  workArea?: ScreenArea | null;
  displayNumber?: number;
  otherDisplays?: DisplayChoice[];
  panels: Panel[]; regions: Region[]; displayRevision: number; regionsOutdated?: boolean;
};
type HUDDesktop = {
  hudSetInteractive?: (enabled: boolean) => Promise<boolean>;
  onHudInteractive?: (listener: (value: boolean) => void) => () => void;
  hudGetScene?: () => Promise<Scene | null>;
  onHudScene?: (listener: (value: Scene) => void) => () => void;
  hudPublishPanel?: (panel: { title: string; kind: string; copy?: string }) => Promise<string | null>;
  hudUpdatePanel?: (id: string, media: MediaAsset) => Promise<boolean>;
  hudMovePanel?: (id: string, displayId: number) => Promise<boolean>;
  hudNudgePanel?: (id: string, direction: PanelDirection) => Promise<"moved" | "edge" | "unavailable">;
  hudDismissPanel?: (id: string) => Promise<boolean>;
  hudSetRegions?: (regions: Region[], displayRevision: number) => Promise<boolean>;
  hudDragStart?: (id: string, ticket: string) => Promise<boolean>;
  hudDragEnd?: (ticket: string, commit: boolean) => Promise<boolean>;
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
  if (!response.ok) throw new HudHttpError(response.status);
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
    <span>Temsili tel kafes · Nesnenin gerçek modeli değil</span>
  </div>;
}

type HudScreenLease = { token: string; until: number; remaining: number };
function usableLease(lease: HudScreenLease | null) {
  return lease !== null && lease.remaining > 0 && Date.now() < lease.until;
}

export default function HudOverlay() {
  const panelHeadings = useRef(new Map<string, HTMLHeadingElement>());
  const jumpButton = useRef<HTMLButtonElement>(null);
  const closeDeck = useRef<HTMLButtonElement>(null);
  const overlayIdentity = useRef<HTMLDivElement>(null);
  const pendingPanelActions = useRef(new Set<string>());
  const [scene, setScene] = useState<Scene | null>(null);
  const panelDrag = useRef<ReturnType<typeof createDesktopHudDrag> | null>(null);
  useEffect(() => {
    const drag = createDesktopHudDrag(window, () => window.crypto.randomUUID());
    panelDrag.current = drag;
    return () => { drag.cancel(); panelDrag.current = null; };
  }, []);
  useLayoutEffect(() => { if (!scene?.interactive) panelDrag.current?.cancel(); }, [scene?.interactive]);
  const [connected, setConnected] = useState(false);
  const [topic, setTopic] = useState("Porsche 911");
  const [question, setQuestion] = useState("Ekranda hangi nesneler var?");
  const [scanning, setScanning] = useState(false);
  const scanningRef = useRef(false);
  const [error, setError] = useState("");
  const [continuous, setContinuous] = useState<ContinuousEvolutionStatus | null>(null);
  const [continuousBusy, setContinuousBusy] = useState(false);
  const [trusted, setTrusted] = useState<HudScreenLease | null>(null);
  const trustedRef = useRef<HudScreenLease | null>(null);
  const startingRef = useRef(false);
  const [starting, setStarting] = useState(false);
  const expiredRef = useRef<string | null>(null);
  const [expired, setExpired] = useState<string | null>(null);
  const revocationAttempt = useRef<object | null>(null);
  const [revocation, setRevocation] = useState<"pending" | "confirmed" | "unknown" | null>(null);
  const updateLease = useCallback((lease: HudScreenLease | null) => {
    trustedRef.current = lease;
    setTrusted(lease);
  }, []);

  useEffect(() => {
    if (!trusted || trusted.remaining <= 0) return;
    let timer: number | undefined;
    const wake = () => {
      if (trustedRef.current?.token !== trusted.token) return;
      const left = trusted.until - Date.now();
      if (left > 0) timer = window.setTimeout(wake, left);
      else {
        expiredRef.current = trusted.token;
        setExpired(trusted.token);
      }
    };
    wake();
    return () => { if (timer !== undefined) window.clearTimeout(timer); };
  }, [trusted, setExpired]);

  useEffect(() => subscribeDesktopHudScene<Scene>(window.auraDesktop, setScene), []);

  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      void getContinuousEvolutionStatus().then(status => {
        if (mounted) setContinuous(status);
      }).catch(() => { if (mounted) setContinuous(null); });
    };
    refresh();
    const interval = window.setInterval(refresh, 5000);
    return () => { mounted = false; window.clearInterval(interval); };
  }, []);

  const toggleContinuous = async () => {
    if (!continuous || continuousBusy) return;
    setContinuousBusy(true);
    try {
      setContinuous(await setContinuousEvolution(continuous.state !== "RUNNING"));
      setError("");
    } catch (cause) {
      setError(hudActionError("evolution", cause));
    } finally {
      setContinuousBusy(false);
    }
  };

  const publishObject = useCallback(async (name: string) => {
    if (!name.trim()) return;
    try {
      await postHUD<{ status: string }>("/api/hud/panel",
        { title: name.trim().slice(0, 100), kind: "object" });
    } catch (cause) {
      setError(hudActionError("panel", cause));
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
      setError(hudActionError("visualization", cause));
    }
  }, []);

  const displayRevision = scene?.displayRevision;
  const readScreen = useCallback(async (prompt: string, session?: HudScreenLease) => {
    if (scanningRef.current) return;
    const current = trustedRef.current;
    const usable = session && current?.token === session.token && expiredRef.current !== current.token && usableLease(current) ? current : null;
    if (session && !usable) {
      // A stale timer or rendered button must not silently become single-read consent.
      setError("Oturum artık kullanılamıyor. Yeni okumayı ayrıca onayla veya yeni bir oturum aç.");
      return;
    }
    scanningRef.current = true;
    setError(""); setScanning(true);
    try {
      const result = await postHUD<{ description: string; regions?: Region[]; bounding_boxes_verified: false }>(
        "/api/hud/screen/read",
        { prompt: prompt.slice(0, 400), confirmed: true,
          ...(usable ? { trusted_session_token: usable.token } : {}) });
      if (usable) {
        const latest = trustedRef.current;
        if (latest?.token !== usable.token) return;
        updateLease({ ...latest, remaining: Math.max(0, latest.remaining - 1) });
      }
      const regions = Array.isArray(result.regions) ? result.regions.filter(region =>
        region && region.verified === false && region.source === "model_estimate" &&
        typeof region.label === "string" && region.label.trim().length > 0 &&
        [region.x, region.y, region.width, region.height].every(value =>
          typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1) &&
        region.width > 0 && region.height > 0 &&
        region.x + region.width <= 1.001 && region.y + region.height <= 1.001
      ).slice(0, 8).map(region => ({ ...region, label: region.label.trim().slice(0, 80) })) : [];
      const marked = displayRevision === undefined ? false
        : await window.auraDesktop?.hudSetRegions?.(regions, displayRevision) === true;
      if (usable && trustedRef.current?.token !== usable.token) return;
      const title = regions.length
        ? marked ? `Yerel ekran incelemesi · ${regions.length} bölge tahmini`
          : "Yerel ekran incelemesi · Bölgeler işaretlenmedi"
        : "Yerel ekran incelemesi";
      // One screen read consumes one panel. Overlay markers carry the individual
      // region labels, not another copy of the complete screen description.
      await window.auraDesktop?.hudPublishPanel?.({
        title, kind: "vision", copy: result.description.slice(0, 4000),
      });
    } catch (cause) {
      if (usable && trustedRef.current?.token !== usable.token) return;
      setError(hudActionError("screen", cause));
      if (usable) updateLease(null);
    } finally { scanningRef.current = false; setScanning(false); }
  }, [displayRevision, updateLease]);

  const showBriefing = async () => {
    try {
      setError("");
      const response = await fetch("/api/jarvis/briefing", { credentials: "same-origin", cache: "no-store" });
      if (response.status !== 200) throw new HudHttpError(response.status);
      const data = await response.json() as { plan?: unknown; alerts?: unknown };
      for (const [title, rows] of [["Günün Planı", data.plan], ["Kritik Uyarılar", data.alerts]] as const) {
        if (!Array.isArray(rows)) throw new Error("Geçersiz günlük özet");
        const copy = rows.slice(0, 12).map(row => {
          if (!row || typeof row.goal !== "string" || typeof row.state !== "string") return "";
          return row.goal.slice(0, 240) + " · " + row.state.slice(0, 40) +
            (typeof row.reason === "string" ? " · " + row.reason.slice(0, 40) : "");
        }).filter(Boolean).join("\n") || "Kayıt yok.";
        await window.auraDesktop?.hudPublishPanel?.({ title, kind: "briefing", copy: copy.slice(0, 4000) });
      }
    } catch (cause) {
      setError(hudActionError("briefing", cause));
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
      if (session && expiredRef.current !== session.token && usableLease(session)) {
        void readScreen(command, session);
      } else {
        setError("Ekranı okumak için bu panelden tek okumayı onayla veya süreli oturum aç.");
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
    const current = trustedRef.current;
    if (startingRef.current || (current && expiredRef.current !== current.token && usableLease(current))) return;
    const startedAt = Date.now();
    revocationAttempt.current = null;
    setRevocation(null);
    startingRef.current = true;
    setStarting(true);
    try {
      const response = await postHUD<{ token: string; expires_in: number; captures_remaining: number }>(
        "/api/hud/session/start", { confirmed: true });
      if (typeof response.token !== "string" || !response.token || !Number.isInteger(response.expires_in) ||
          response.expires_in <= 0 || !Number.isInteger(response.captures_remaining) || response.captures_remaining < 0) {
        throw new Error("Invalid screen session");
      }
      // Server lease started no later than its response; never grant a fresh full interval when that response was delayed.
      expiredRef.current = null;
      setExpired(null);
      updateLease({ token: response.token, until: startedAt + Math.min(response.expires_in, 90) * 1000,
        remaining: Math.min(response.captures_remaining, 3) });
      setError("");
    } catch (cause) { setError(hudActionError("session", cause)); }
    finally { startingRef.current = false; setStarting(false); }
  };
  const revokeTrusted = async (session: HudScreenLease) => {
    if (trustedRef.current?.token !== session.token) return;
    const attempt = {};
    revocationAttempt.current = attempt;
    updateLease(null);
    setRevocation("pending");
    try {
      const result = await postHUD<{ status?: string }>("/api/hud/session/revoke", { token: session.token });
      if (revocationAttempt.current === attempt) {
        setRevocation(result?.status === "revoked" ? "confirmed" : "unknown");
      }
    } catch {
      if (revocationAttempt.current === attempt) setRevocation("unknown");
    }
  };
  const startDrag = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (!scene?.interactive) return;
    panelDrag.current?.start(e, id, window.auraDesktop);
  };

  const isPrimary = Boolean(scene?.primary);
  const workArea = scene?.workArea ?? scene?.bounds;
  const bounds = scene?.bounds;
  const workAreaInsets = workArea && bounds ? {
    right: bounds.x + bounds.width - workArea.x - workArea.width,
    bottom: bounds.y + bounds.height - workArea.y - workArea.height,
  } : null;
  const openPanels = (scene?.panels ?? []).filter(panel => panel.displayId === scene?.displayId);
  const recentPanel = openPanels.at(-1);
  const [pickedPanelId, setPickedPanelId] = useState("");
  const pickedPanel = openPanels.length > 1 ? openPanels.find(panel => panel.id === pickedPanelId) : undefined;
  useEffect(() => {
    if (pickedPanelId && !scene?.panels.some(panel => panel.displayId === scene?.displayId && panel.id === pickedPanelId)) setPickedPanelId("");
  }, [scene?.panels, pickedPanelId, setPickedPanelId]);
  function focusChosenPanel() {
    if (!scene?.interactive) return;
    const target = pickedPanel ?? recentPanel;
    if (target) panelHeadings.current.get(target.id)?.focus();
  }
  function returnToPanelNavigation(event: ReactKeyboardEvent<HTMLElement>, panel: Panel, disclosure?: HTMLDetailsElement) {
    if (event.key !== "Escape" || event.defaultPrevented || event.repeat || event.nativeEvent?.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        !scene?.interactive || scene.displayId !== panel.displayId) return;
    if (panelDrag.current?.cancel(panel.id)) {
      event.preventDefault();
      event.stopPropagation();
      setPanelNotice("Panel sürüklemesi durduruldu. Son konum korundu.");
      return;
    }
    if (disclosure?.open) {
      const summary = disclosure.querySelector("summary");
      if (!summary) return;
      event.preventDefault();
      event.stopPropagation();
      disclosure.open = false;
      summary.focus();
      return;
    }
    const target = jumpButton.current;
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    target.focus();
  }
  const inactiveReason = !trusted ? null : expired === trusted.token || trusted.until <= Date.now() ? "expired"
    : trusted.remaining <= 0 ? "depleted" : null;
  const activeSession = inactiveReason ? null : trusted;
  const [panelNotice, setPanelNotice] = useState("");
  async function nudgePanel(panel: Panel, direction: PanelDirection) {
    if (!scene?.interactive || scene.displayId !== panel.displayId ||
        pendingPanelActions.current.has(panel.id)) return;
    pendingPanelActions.current.add(panel.id);
    setPanelNotice("");
    try {
      const result = await window.auraDesktop?.hudNudgePanel?.(panel.id, direction);
      setPanelNotice(result === "moved" ? `${panel.title} panelinin konumu değişti.`
        : result === "edge" ? `${panel.title} paneli bu yönde ekranın çalışma alanı sınırında.`
        : "Panelin konumu değiştirilemedi.");
    } catch { setPanelNotice("Panelin konumu değiştirilemedi."); }
    finally { pendingPanelActions.current.delete(panel.id); }
  }
  function handlePanelHeadingKey(event: ReactKeyboardEvent<HTMLHeadingElement>, panel: Panel) {
    if (event.key === "Escape") {
      returnToPanelNavigation(event, panel);
      return;
    }
    const direction = event.key === "ArrowLeft" ? "left" : event.key === "ArrowRight" ? "right"
      : event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : null;
    if (!direction || event.defaultPrevented || event.nativeEvent?.isComposing || event.altKey || event.ctrlKey ||
        event.metaKey || event.shiftKey || !scene?.interactive || scene.displayId !== panel.displayId ||
        !window.auraDesktop?.hudNudgePanel || event.target !== event.currentTarget ||
        panelHeadings.current.get(panel.id) !== event.currentTarget ||
        document.activeElement !== event.currentTarget || !document.hasFocus()) return;
    event.preventDefault();
    event.stopPropagation();
    // A held key does not generate repeated native moves or scroll the HUD.
    if (!event.repeat) void nudgePanel(panel, direction);
  }
  async function panelAction(event: ReactMouseEvent<HTMLButtonElement>, panel: Panel, targetId?: number) {
    const target = scene?.otherDisplays?.find(display => display.id === targetId);
    if (!scene?.interactive || scene.displayId !== panel.displayId || pendingPanelActions.current.has(panel.id) ||
        (targetId !== undefined && !target)) return;
    const source = event.currentTarget;
    const keyboardOrAssistive = event.detail === 0;
    pendingPanelActions.current.add(panel.id);
    setPanelNotice("");
    try {
      const completed = target === undefined ? await window.auraDesktop?.hudDismissPanel?.(panel.id)
        : await window.auraDesktop?.hudMovePanel?.(panel.id, target.id);
      if (completed !== true) throw new Error("Panel is no longer available");
      setPanelNotice(target === undefined ? `${panel.title} paneli kapatıldı.`
        : `${panel.title} paneli ${target.number} numaralı ekrana taşındı.`);
      // A late reply must never pull focus from a different control or window.
      if (keyboardOrAssistive && document.hasFocus() &&
          (document.activeElement === source || (!source.isConnected && document.activeElement === document.body))) {
        (closeDeck.current ?? overlayIdentity.current)?.focus();
      }
    } catch {
      setPanelNotice(target === undefined ? "Panel kapatılamadı. Bu ekrandaki açık panelleri kontrol et."
        : "Panel taşınamadı. Hedef ekranın bağlı olduğunu kontrol et.");
    } finally { pendingPanelActions.current.delete(panel.id); }
  }

  const navigationStyle = workArea && workAreaInsets ? {
    right: workAreaInsets.right + 8, bottom: workAreaInsets.bottom + 8,
    maxWidth: Math.max(0, workArea.width - 16), maxHeight: Math.max(0, workArea.height - 16),
  } : undefined;
  const canNudgePanel = Boolean(scene?.interactive && window.auraDesktop?.hudNudgePanel);
  const panelNavigation = scene?.interactive && recentPanel ? <>
    {openPanels.length > 1 && <label>Açık panel seç
      <select value={pickedPanel?.id ?? ""} onChange={event => {
        const id = event.currentTarget.value;
        if (!id || openPanels.some(panel => panel.id === id)) setPickedPanelId(id);
      }}>
        <option value="">En son açık panel</option>
        {openPanels.map((panel, index) => <option key={panel.id} value={panel.id}>{index + 1}. {panel.title}</option>)}
      </select>
    </label>}
    <button type="button" ref={jumpButton} onClick={focusChosenPanel}
      aria-describedby="hud-panel-jump-help">{pickedPanel ? "Seçilen panele git" : "En son panele git"}</button>
    <small id="hud-panel-jump-help">Bu ekrandaki açık panele gider. Panel başlığındayken Esc ile denetimlere dön.{canNudgePanel && " Yön tuşlarıyla paneli bu ekranda taşı."} Esc, açık panel seçeneklerini önce kapatır. Aktif sürüklemede son konumu koruyarak sürüklemeyi durdurur.</small>
  </> : null;

  return <div className={"hud-root hud-canvas" + (scanning ? " is-scanning" : "")}>
    <div className="hud-identity" ref={overlayIdentity}
      role="region" aria-label="AURA masaüstü katmanı" tabIndex={scene?.interactive ? -1 : undefined}>
      <b>A.U.R.A.</b>
      <small>{connected || scene ? "MASAÜSTÜ KATMANI" : "ÇEKİRDEK BEKLENİYOR"}
        {scene?.displayNumber ? ` · EKRAN ${scene.displayNumber}${scene.primary ? " (ANA EKRAN)" : ""}` : ""}</small>
      {isPrimary && scene?.interactive && (
        <button type="button" className="hud-evolution-top"
          aria-pressed={continuous?.state === "RUNNING"}
          disabled={continuousBusy || !continuous}
          onClick={() => void toggleContinuous()}>
          <span className={continuous?.state === "RUNNING" ? "hud-evolution-pulse" : ""}>
            {continuous?.state === "RUNNING" ? "●" : "○"}
          </span>{" "}KENDİNİ GELİŞTİRME
          {continuous && <small>
            {continuous.scanned_candidates} TARANAN · {continuous.queued_packages} KUYRUKTA · {continuous.active_count} AKTİF
            <span title="Bağımsız doğrulayıcının durumu bilgi amaçlıdır; işlem izni göstermez.">
              {" · Doğrulayıcı: "}{astralAttestorLabel(continuous.attestor_health?.state)}
            </span>
          </small>}
        </button>
      )}
    </div>
    {isPrimary && <div className="hud-orbit" aria-hidden="true"><i /><i /><i /></div>}
    {scanning && isPrimary && <div className="hud-sweep" aria-hidden="true" />}
    {isPrimary && <span className="sr-only" role="status">{scanning ? "Ekran inceleniyor…" : ""}</span>}
    {(scene?.regions ?? []).map((region, index) => <div key={index} className="hud-region"
      style={{ left: region.x * 100 + "%", top: region.y * 100 + "%",
        width: region.width * 100 + "%", height: region.height * 100 + "%" }}>
      <span className="hud-region-tag">{region.label} · MODEL TAHMİNİ</span>
      <div className="hud-region-reticle" />
    </div>)}
    {openPanels.map(panel => <article className={"hud-float" + (scene?.interactive ? " is-interactive" : "")} key={panel.id}
      aria-labelledby={`hud-panel-heading-${panel.id}`}
      style={{ left: panel.x - (scene?.bounds?.x ?? 0),
        top: panel.y - (scene?.bounds?.y ?? 0),
        maxWidth: workArea ? Math.max(0, workArea.width - 16) : undefined,
        maxHeight: Math.max(0, workArea ? workArea.y + workArea.height - panel.y - 8 : 145) }}>
      <header className={scene?.interactive ? "can-drag" : ""}
        onPointerDown={e => startDrag(e, panel.id)}
        onKeyDown={event => returnToPanelNavigation(event, panel)}>
        <span>✧ {hudPanelLabel(panel.kind)}</span>
        {scene?.interactive && <button type="button" onPointerDown={e => e.stopPropagation()}
          aria-label={"Kapat " + panel.title}
          onClick={event => void panelAction(event, panel)}>×</button>}
      </header>
      <h2 className="hud-float-title" id={`hud-panel-heading-${panel.id}`}
        aria-keyshortcuts={canNudgePanel ? "ArrowLeft ArrowRight ArrowUp ArrowDown" : undefined}
        aria-describedby={canNudgePanel ? `hud-panel-position-help-${panel.id}` : undefined}
        tabIndex={scene?.interactive ? -1 : undefined}
        ref={node => {
          if (node) panelHeadings.current.set(panel.id, node);
          else panelHeadings.current.delete(panel.id);
        }}
        onKeyDown={event => handlePanelHeadingKey(event, panel)}>{panel.title}</h2>
      {canNudgePanel &&
        <details className="hud-panel-displays"
          onKeyDown={event => returnToPanelNavigation(event, panel, event.currentTarget)}>
          <summary>Bu ekranda konumu değiştir</summary>
          <div className="hud-panel-directions" role="group" aria-label={panel.title + " panelinin konumu"}>
            {panelDirections.map(([direction, label]) => <button key={direction} type="button"
              onClick={() => void nudgePanel(panel, direction)}>{label}</button>)}
          </div>
        </details>}
      {canNudgePanel && <span id={`hud-panel-position-help-${panel.id}`} className="sr-only">
        Bu başlık odaktayken yön tuşları paneli bu ekran içinde taşır.
      </span>}
      {scene?.interactive && panel.kind !== "game" && panel.kind !== "hologram" &&
        !!scene.otherDisplays?.length && window.auraDesktop?.hudMovePanel &&
        <details className="hud-panel-displays"
          onKeyDown={event => returnToPanelNavigation(event, panel, event.currentTarget)}>
          <summary>Başka ekrana taşı</summary>
          {scene.otherDisplays.map(display => <button key={display.id} type="button"
            onClick={event => void panelAction(event, panel, display.id)}>
            {display.number} numaralı ekrana taşı{display.primary ? " (ana ekran)" : ""}
          </button>)}
        </details>}
      {panel.kind === "game" ? <DeferredSceneBoundary surface="game">
         <HudGameStudio interactive={Boolean(scene?.interactive)} />
       </DeferredSceneBoundary> :
       panel.kind === "hologram" ? <div className="hud-hologram">
         <DynamicHologram3D target={panel.title} modelId={localVisualizationModel(panel.title)} active={true} />
       </div> : panel.media ? <div className="hud-media">
        <img src={panel.media.url} alt={panel.title + " — Wikimedia Commons görseli"}
          referrerPolicy="no-referrer" loading="lazy" />
        <div className="hud-media-meta">{panel.media.license} · {panel.media.artist || "Wikimedia Commons"}</div>
        <div className="hud-media-source">Wikimedia Commons · Dış kaynakta arandı</div>
      </div> : panel.copy ? <p style={panel.kind === "briefing" ? { whiteSpace: "pre-wrap" } : undefined}>{panel.copy}</p> : <Schematic title={panel.title} />}
      {panel.copy && panel.media && <p>{panel.copy}</p>}
      <footer>{panel.kind.startsWith("vision") ? "Model tahmini · Doğrulanmadı" :
        panel.kind === "briefing" ? "Kayıtlı görev durumu · Salt okunur" : panel.media ? "Kaynak görsel · Katkı bilgisi yukarıda" : "Temsili gösterim · Kaynak görsel bulunamadı"}</footer>
    </article>)}
    <span className="sr-only" role="status">{scene?.interactive ? panelNotice : ""}</span>
    <div className="hud-hint">CTRL + ALT + H · {scene?.interactive ? "ETKİLEŞİM AÇIK" : "ETKİLEŞİM KAPALI"}</div>
    {!isPrimary && panelNavigation && <section className="hud-command hud-panel-navigation"
      aria-label="Bu ekrandaki açık paneller" style={navigationStyle}>
      <header><strong>Bu ekrandaki açık paneller</strong></header>
      {panelNavigation}
    </section>}
    {isPrimary && scene?.interactive && <section className="hud-command" aria-label="AURA masaüstü denetimleri"
      style={navigationStyle}>
      <header><strong>AURA / Masaüstü denetimleri</strong>
        <button type="button" ref={closeDeck} aria-label="Masaüstü denetimlerini kapat"
          onClick={() => void window.auraDesktop?.hudSetInteractive?.(false)}>Kapat</button></header>
      {panelNavigation}
      <label>GÖRSEL NESNE / NESNELER <input maxLength={100} value={topic}
        onChange={e => setTopic(e.target.value)} /></label>
      <button onClick={() => splitShowRequest(topic).forEach(name => void publishObject(name))}>
        GÖRSEL BUL + HOLOGRAM AÇ</button>
      <button onClick={() => void publishVisualization(topic, "hologram")}>3B hologram</button>
      <button onClick={() => void publishVisualization(topic, "game")}>Oyun stüdyosu</button>
      <small>Görsel araması yalnızca açık isteğinizle Wikimedia Commons'a gider.</small>
      <button onClick={() => void showBriefing()}>GÜNÜN PLANI / KRİTİK UYARILAR</button>
      {scene.regionsOutdated && <small role="status">Ekran düzeni değişti. Önceki bölge işaretleri kaldırıldı.</small>}
      <label>Ekran hakkında soru <input maxLength={400} value={question}
        onChange={e => setQuestion(e.target.value)} /></label>
      <button type="button" disabled={scanning} onClick={() => void readScreen(question, activeSession ?? undefined)}>
        {scanning ? "Ekran inceleniyor…" : activeSession ? "Oturum izniyle ekranı oku" : "Bu ekran okumasına onay ver"}</button>
      <button type="button" disabled={starting} onClick={() => activeSession ? void revokeTrusted(activeSession) : void armTrusted()}>
        {activeSession ? "Ekran okuma oturumunu kapat" : "Süreli ekran okuma oturumu aç"}
      </button>
      <small role="status">{activeSession ? `Oturum açık: ${activeSession.remaining} okuma hakkı kaldı.`
        : starting ? "Oturum açılıyor…"
        : revocation === "pending" ? "Oturum bu arayüzde kapatıldı. AURA Çekirdeğinin yanıtı bekleniyor."
        : revocation === "confirmed" ? "AURA Çekirdeği oturumun kapatıldığını doğruladı."
        : revocation === "unknown" ? "Oturum bu arayüzde kapatıldı. AURA Çekirdeğinde kapanıp kapanmadığı doğrulanamadı."
        : inactiveReason === "expired" ? "Ekran okuma oturumunun süresi doldu."
        : inactiveReason === "depleted" ? "Ekran okuma hakkı kalmadı."
        : "Oturum en fazla 90 saniye ve 3 ekran okumasıyla sınırlıdır."}</small>
      <small>Yeni yetenekleri etkinleştirmek için AURA sahibinin imzası ve bağımsız doğrulama gerekir.</small>
      <OneWayRecordControl voice={voice} idleLabel="Bas konuş" stopLabel="Kaydı durdur"
        blocked={wake.starting || wake.active} />
      {voice.message && <small role={voice.state === "error" ? "alert" : "status"}>{voice.message}</small>}
      <ContinuousListenControl voice={wake} idleLabel="“Hey AURA” dinlemesini aç"
        blocked={voice.state === "starting" || voice.state === "recording" || voice.state === "transcribing"} />
      <ContinuousRecognitionSkip voice={wake} />
      {wake.active && wake.message && <small role="status">{wake.message}</small>}
      {wake.starting && <small role="status">Yerel dinleme hazırlanıyor. İstersen iptal edebilirsin.</small>}
      {wake.problem && <small role="status">{wake.problem}</small>}
      <small>{wake.starting ? "Dinleme henüz başlamadı" : wake.active ? "Mikrofon açık · Yerel ses tanıma" : voice.state === "starting" ? "Mikrofon hazırlanıyor"
          : voice.state === "recording" ? "Mikrofon açık · Kayıt yapılıyor" : "Mikrofon kapalı"}
        {" · "}
        {activeSession ? "Onaylı ekran okuma etkin" : "Ekran okuma uygulama onayı gerektirir"}</small>
      <small>Ses tek başına ekran okuma izni vermez. Süreli oturum otomatik yenilenmez.</small>
      {error && <div role="alert" className="hud-error">{error}</div>}
    </section>}
  </div>;
}
