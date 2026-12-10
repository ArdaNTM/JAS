import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { astralCalmSession, wantsStaticAstralCore } from "./astralCalmSession";
import { createAstralFrameScheduler } from "./astralFrameScheduler";
import type { VoiceSessionState } from "../voice/sessionState";
import "./astral-calm-session.css";
import SovereignEmblem from "./SovereignEmblem";
import AstralContrastDial from "./AstralContrastDial";
import { useAstralCrestHint } from "./useAstralCrestHint";
import { observeAstralCanvas } from "./astralCanvasSurface";
import { createAstralCanvasRenderer } from "./astralCanvasRenderer";
import { drawAstralDial } from "./astralDialCanvas.ts";
import { createAstralLiveBands } from "./astralLiveBands.ts";
import { positionAstralDisclosure, positionAstralInline, positionAstralPrivacySideLane, reserveAstralPrivacyClearance, reserveAstralWritingLatch } from "./astralDisclosurePosition.ts";
import AstralSignalGuide from "./AstralSignalGuide";
import { astralGuideReadingInsets } from "./astralGuideReading";
import { preserveAstralGalleryReading, releaseAstralGalleryEdge } from "./astralSurfaceReading";
import AstralAppearancePanel, { type AstralUnappliedAppearance } from "./AstralAppearancePanel";
import AstralCalmControl from "./AstralCalmControl";
import { restoreAstralDisclosureFocus } from "./astralDisclosureFocus";
import { crestShapeLabel, DEFAULT_CREST_SHAPE, type CrestShape } from "./astralCrestDesign";
import { intersectsAstralViewport } from "./astralOrbitViewport";
import { astralWorkspaceInsets, keepAstralWorkspaceFocus } from "./astralWorkspaceVisibility";
import { astralAppearanceName, astralAppearanceSession, DEFAULT_ASTRAL_APPEARANCE, type AstralAppearanceId } from "./astralAppearance";
import AstralSignalMark from "./AstralSignalMark";
import { astralMotionName, astralWorkMotion, DEFAULT_ASTRAL_MOTION, resolveAstralMotion, type AstralMotionId } from "./astralMotion";
import { astralPresence, type AstralAcousticStopNotice, type AstralCoreConnection, type AstralVoiceOutputNotice } from "./astralPresence";
import "./sovereign-emblem.css";

type Props = {
  state: VoiceSessionState; amplitude: number; docked: boolean;
  coreConnection: AstralCoreConnection; voiceOutput?: AstralVoiceOutputNotice; waitingForWake: boolean; recognizingVoice?: boolean; preparingCapture?: boolean; silencePreparationNotice?: boolean;
  acousticStop?: AstralAcousticStopNotice; onDismissAcousticStop?: () => void;
  onFocusComposer: (opener: HTMLButtonElement | null) => void; onOpenVoice: (opener: HTMLButtonElement | null) => void;
};
const subscribeVisibility = (listener: () => void) => {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
};
const isHidden = () => document.hidden;
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const SYSTEM_COLORS = "(forced-colors: active)";
const useClientLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;
// 44px action + two 9px panel edges + two 8px viewport insets.
const MIN_PRIVACY_ACTION_LANE = 78;
const clamp = (n: number) => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;

export default function AstralCore({ state, amplitude, docked, coreConnection, voiceOutput, acousticStop, onDismissAcousticStop, waitingForWake, recognizingVoice, preparingCapture, silencePreparationNotice, onFocusComposer, onOpenVoice }: Props) {
  const presence = astralPresence(state, coreConnection, waitingForWake, preparingCapture, recognizingVoice, !!acousticStop);
  const hidden = useSyncExternalStore(subscribeVisibility, isHidden, () => false);
  const [surface, setSurface] = useState<"closed" | "links" | "guide" | "appearance">("closed");
  const linksOpen = surface !== "closed";
  const coreRoot = useRef<HTMLDivElement>(null);
  const appearance = useSyncExternalStore(astralAppearanceSession.subscribe, astralAppearanceSession.snapshot, () => DEFAULT_ASTRAL_APPEARANCE);
  const motion = useSyncExternalStore(astralAppearanceSession.subscribe, astralAppearanceSession.motionSnapshot, () => DEFAULT_ASTRAL_MOTION);
  const shape = useSyncExternalStore(astralAppearanceSession.subscribe, astralAppearanceSession.shapeSnapshot, () => DEFAULT_CREST_SHAPE);
  const [appearanceNotice, setAppearanceNotice] = useState("");
  const [disclosureBlocked, setDisclosureBlocked] = useState(false);
  const [suspendedDraft, setSuspendedDraft] = useState<AstralUnappliedAppearance | null>(null);
  const latestDraft = useRef<AstralUnappliedAppearance | null>(null);
  const recordDraft = useCallback((draft: AstralUnappliedAppearance | null) => { latestDraft.current = draft; }, []);
  const discardWorkshop = useCallback(() => {
    latestDraft.current = null;
    setSuspendedDraft(null);
  }, []);
  const returnTo = useRef<"guide" | "appearance" | null>(null);
  const guideButton = useRef<HTMLButtonElement>(null);
  const appearanceButton = useRef<HTMLButtonElement>(null);
  const focusBackButton = useCallback((button: HTMLButtonElement | null) => { button?.focus({ preventScroll: true }); }, []);
  const outsidePointer = useRef(false);
  useEffect(() => {
    if (!linksOpen) return;
    if (surface !== "appearance") {
      const dismissOutside = (event: PointerEvent) => {
        if (event.target instanceof Node && !coreRoot.current?.contains(event.target)) setSurface("closed");
      };
      document.addEventListener("pointerdown", dismissOutside);
      return () => document.removeEventListener("pointerdown", dismissOutside);
    }
    let intent: null | {
      id: number; x: number; y: number; direct: boolean; released: boolean; wasKeyboard: boolean;
    } = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clear = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      intent = null;
      outsidePointer.current = false;
    };
    const isOutside = (target: EventTarget | null) =>
      target instanceof Node && !coreRoot.current?.contains(target);
    const start = (event: PointerEvent) => {
      if (!event.isTrusted) return;
      if (intent && !intent.released && event.pointerId !== intent.id) {
        intent.direct = false;
        return;
      }
      clear();
      const active = document.activeElement;
      outsidePointer.current = true;
      intent = {
        id: event.pointerId, x: event.clientX, y: event.clientY,
        direct: event.isPrimary && event.button === 0 && isOutside(event.target), released: false,
        wasKeyboard: Boolean(active?.matches(":focus-visible") && coreRoot.current?.contains(active)),
      };
    };
    const move = (event: PointerEvent) => {
      if (event.isTrusted && intent?.id === event.pointerId
        && Math.hypot(event.clientX - intent.x, event.clientY - intent.y) > 8) intent.direct = false;
    };
    const end = (event: PointerEvent) => {
      if (!event.isTrusted || intent?.id !== event.pointerId) return;
      move(event);
      intent.released = true;
      if (event.type === "pointercancel" || !isOutside(event.target)) intent.direct = false;
      timer = setTimeout(clear, 500);
    };
    const click = (event: MouseEvent) => {
      if (!event.isTrusted || !intent?.released || !intent.direct || event.button !== 0
        || !isOutside(event.target)) return;
      if (event instanceof PointerEvent && event.pointerId !== intent.id) return;
      const restore = intent.wasKeyboard && document.activeElement === document.body;
      clear();
      discardWorkshop();
      setSurface("closed");
      if (restore) restoreAstralDisclosureFocus(toggle.current);
    };
    document.addEventListener("pointerdown", start, {capture:true, passive:true});
    document.addEventListener("pointermove", move, {capture:true, passive:true});
    document.addEventListener("pointerup", end, {capture:true, passive:true});
    document.addEventListener("pointercancel", end, {capture:true, passive:true});
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", clear, true);
    window.addEventListener("blur", clear);
    return () => {
      clear();
      document.removeEventListener("pointerdown", start, true);
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", end, true);
      document.removeEventListener("pointercancel", end, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", clear, true);
      window.removeEventListener("blur", clear);
    };
  }, [discardWorkshop, linksOpen, surface]);
  function returnToLinks(from: "guide" | "appearance") {
    if (from === "appearance") discardWorkshop();
    returnTo.current = from;
    setSurface("links");
  }
  function applyAppearance(next: AstralAppearanceId, movement: AstralMotionId, silhouette: CrestShape) {
    if (astralAppearanceSession.applyPreferences(next, movement, silhouette)) {
      setAppearanceNotice("Amblem görünümü uygulandı: " + astralAppearanceName(next) +
        (movement === motion ? "" : " · Hareket: " + astralMotionName(movement)) + (silhouette === shape ? "" : " · Biçim: " + crestShapeLabel(silhouette)));
    }
    returnToLinks("appearance");
  }
  const toggle = useRef<HTMLButtonElement>(null);
  const disclosure = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const hint = useAstralCrestHint(toggle, label, !docked && !linksOpen);
  useClientLayoutEffect(() => {
    const core = coreRoot.current;
    const badge = label.current;
    if (!core || !badge || docked || typeof ResizeObserver === "undefined") return;
    let last = 0;
    const reserve = () => {
      const instrument = core.getBoundingClientRect();
      const bounds = badge.getBoundingClientRect();
      // The offset is measured from the artwork's center, so changing the
      // center within the stage cannot feed back into the measured reserve.
      const next = Math.max(0, Math.ceil(bounds.bottom - instrument.top - instrument.height / 2) + 8);
      if (next === last) return;
      last = next;
      core.style.setProperty("--crest-stage-status-reserve", next + "px");
    };
    reserve();
    const observer = new ResizeObserver(reserve);
    observer.observe(core);
    observer.observe(badge);
    return () => {
      observer.disconnect();
      core.style.removeProperty("--crest-stage-status-reserve");
    };
  }, [docked]);
  function closeLinks() {
    setSurface("closed");
    restoreAstralDisclosureFocus(toggle.current);
  }
  useClientLayoutEffect(() => {
    const panel = disclosure.current;
    const trigger = toggle.current;
    const container = panel?.parentElement;
    if (surface === "closed" || !panel || !trigger || !container) return;
    const viewport = window.visualViewport;
    const header = container.closest(".astral-dashboard")?.querySelector(".astral-top");
    const writingLatch = surface === "appearance"
      ? container.closest(".astral-dashboard")?.querySelector(".astral-composer-toggle") : null;
    const workspaceHead = surface === "appearance" ? panel.querySelector(".crest-appearance-heading") : null;
    const workspaceFoot = surface === "appearance" ? panel.querySelector(".crest-profile-actions") : null;
    const guideHead = surface === "guide" ? panel.querySelector(".crest-guide-heading") : null;
    const guideReader = surface === "guide" ? panel.querySelector(".crest-guide-reader") : null;
    let lastWorkspaceGeometry = "";
    let lastShortcutGeometry = "";
    let lastGuideGeometry = "";
    const revealShortcutFocus = () => {
      // A geometry change must not leave the keyboard's next action clipped.
      // Touch focus alone never pulls the scrollport back after a reading swipe.
      if (document.activeElement?.matches(":focus-visible")) keepAstralWorkspaceFocus(panel);
    };
    const position = () => {
      const triggerBounds = trigger.getBoundingClientRect();
      const frame = container.getBoundingClientRect();
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      panel.style.setProperty("--crest-panel-inline-max", Math.max(1, viewportWidth - 16) + "px");
      const panelWidth = panel.getBoundingClientRect().width;
      const anchor = (triggerBounds.left + triggerBounds.right) / 2;
      const left = positionAstralInline(anchor, panelWidth, viewportLeft, viewportWidth);
      const privacy = header?.querySelector('.astral-capture-anchor[data-floating="true"] .astral-capture-stop')?.getBoundingClientRect();
      const visualTop = viewport?.offsetTop ?? 0;
      const visualHeight = viewport?.height ?? window.innerHeight;
      const span = {left, right:left + panelWidth};
      const privateLane = reserveAstralPrivacyClearance(span, visualTop, visualHeight, privacy);
      const writing = writingLatch?.getBoundingClientRect();
      const available = reserveAstralWritingLatch(span, privateLane, writing);
      const crampedByPrivacy = privacy && privateLane.top > visualTop && available.height < MIN_PRIVACY_ACTION_LANE;
      const lane = crampedByPrivacy
        ? positionAstralPrivacySideLane(anchor, panelWidth, {
            left: viewportLeft, right: viewportLeft + viewportWidth, top: visualTop, bottom: visualTop + visualHeight,
          }, privacy)
        : null;
      if (crampedByPrivacy && !lane) {
        // Only involuntary layout closure retains preference choices. Keep
        // the panel unmounted so no preview or input competes with Stop.
        if (surface === "appearance") setSuspendedDraft(latestDraft.current);
        if (panel.contains(document.activeElement)) restoreAstralDisclosureFocus(trigger);
        returnTo.current = null;
        setDisclosureBlocked(true);
        setSurface("closed");
        return;
      }
      let bounds;
      if (lane) {
        const clear = reserveAstralWritingLatch({left:lane.left,right:lane.left + lane.width},
          {top:lane.top,height:lane.height}, writing);
        panel.dataset.crestDisclosureLane = "side";
        panel.style.setProperty("--crest-panel-inline-max", lane.width + "px");
        panel.style.setProperty("--crest-panel-left", lane.left - frame.left + "px");
        bounds = { top:clear.top - frame.top, maxHeight:clear.height };
      } else {
        delete panel.dataset.crestDisclosureLane;
        panel.style.setProperty("--crest-panel-left", left - frame.left + "px");
        bounds = positionAstralDisclosure({
          containerTop: frame.top,
          aboveAnchor: triggerBounds.top,
          belowAnchor: label.current?.getBoundingClientRect().bottom ?? triggerBounds.bottom,
          viewportTop: available.top,
          viewportHeight: available.height,
          naturalHeight: panel.scrollHeight + 2,
          maxHeight: surface === "appearance" ? 510 : surface === "guide" ? 360 : 320,
        });
      }
      panel.style.setProperty("--crest-panel-top", bounds.top + "px");
      panel.style.setProperty("--crest-panel-max", bounds.maxHeight + "px");
      if (surface === "links") {
        const { width, height, top } = panel.getBoundingClientRect();
        const geometry = [width, height, top, panel.scrollHeight].join(":");
        if (geometry !== lastShortcutGeometry) {
          lastShortcutGeometry = geometry;
          revealShortcutFocus();
        }
      }
      if (workspaceHead && workspaceFoot) {
        const panelWidth = panel.getBoundingClientRect().width;
        const height = Math.min(bounds.maxHeight,panel.getBoundingClientRect().height);
        const insets = astralWorkspaceInsets(height,workspaceHead.getBoundingClientRect().height,workspaceFoot.getBoundingClientRect().height);
        const geometry = [panelWidth,height,insets.top,insets.bottom].join(":");
        if (geometry !== lastWorkspaceGeometry) {
          lastWorkspaceGeometry = geometry;
          panel.dataset.workspaceSticky = String(insets.sticky);
          panel.style.setProperty("--crest-scroll-head", insets.top + "px");
          panel.style.setProperty("--crest-scroll-foot", insets.bottom + "px");
          if (!preserveAstralGalleryReading(panel)) keepAstralWorkspaceFocus(panel);
        }
      }
      if (guideHead && guideReader) {
        const fontLine = Number.parseFloat(getComputedStyle(guideReader).lineHeight);
        const insets = astralGuideReadingInsets(panel.clientHeight, guideHead.getBoundingClientRect().height, fontLine);
        const geometry = [insets.sticky, insets.inset].join(":");
        if (geometry !== lastGuideGeometry) {
          lastGuideGeometry = geometry;
          panel.dataset.guideSticky = String(insets.sticky);
          panel.style.setProperty("--crest-guide-inset", insets.inset + "px");
        }
      }
    };
    let frame = 0;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; position(); });
    };
    panel.scrollTop = 0;
    position();
    // The pinned control can move or disappear without its parent scrolling again.
    const privacyObserver = header && typeof MutationObserver !== "undefined" ? new MutationObserver(schedule) : null;
    if (header) privacyObserver?.observe(header, { subtree: true, childList: true, attributeFilter: ["data-floating", "style"] });
    // A Core connection change can add a second, truthful status line without
    // changing the viewport. Keep the existing disclosure clear of that
    // changing anchor as well as of the real touch/keyboard trigger.
    const shortcuts = surface === "links" ? Array.from(panel.children) : [];
    const measured = [label.current, trigger, writingLatch, workspaceHead, workspaceFoot, workspaceHead?.parentElement, guideHead, guideReader, ...shortcuts].filter(
      (element): element is Element => !!element,
    );
    const metricsObserver = measured.length && typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    for (const element of measured) metricsObserver?.observe(element);
    const focus = () => {
      if (workspaceHead) keepAstralWorkspaceFocus(panel);
      else if (surface === "links") revealShortcutFocus();
    };
    const blurReading = (event:FocusEvent) => releaseAstralGalleryEdge(event.target);
    const activeReading = () => panel.ownerDocument.activeElement;
    const manualWheel = (event:WheelEvent) => {
      if (!event.ctrlKey&&!event.metaKey) releaseAstralGalleryEdge(activeReading());
    };
    const manualTouch = (event:TouchEvent) => {
      if (event.touches.length===1) releaseAstralGalleryEdge(activeReading());
    };
    const scrollbarPointer = (event:PointerEvent) => {
      if (event.target===panel&&event.pointerType!=="touch") releaseAstralGalleryEdge(activeReading());
    };
    panel.addEventListener("focusin",focus);
    if (workspaceHead) {
      panel.addEventListener("focusout",blurReading);
      panel.addEventListener("wheel",manualWheel,{passive:true});
      panel.addEventListener("touchmove",manualTouch,{passive:true});
      panel.addEventListener("pointerdown",scrollbarPointer,{passive:true});
    }
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    viewport?.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      privacyObserver?.disconnect();
      metricsObserver?.disconnect();
      panel.removeEventListener("focusin",focus);
      panel.removeEventListener("focusout",blurReading);
      panel.removeEventListener("wheel",manualWheel);
      panel.removeEventListener("touchmove",manualTouch);
      panel.removeEventListener("pointerdown",scrollbarPointer);
      delete panel.dataset.crestDisclosureLane;
      delete panel.dataset.workspaceSticky;
      delete panel.dataset.guideSticky;
      panel.style.removeProperty("--crest-guide-inset");
      panel.style.removeProperty("--crest-scroll-head");
      panel.style.removeProperty("--crest-scroll-foot");
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      viewport?.removeEventListener("resize", schedule);
    };
  }, [surface]);
  useClientLayoutEffect(() => {
    if (surface !== "links" || !returnTo.current) return;
    const button = returnTo.current === "guide" ? guideButton.current : appearanceButton.current;
    const panel = disclosure.current;
    returnTo.current = null;
    if (!button || !panel) return;
    button.focus({ preventScroll: true });
    // A wrapping shortcut can be taller than the zoomed disclosure. Keep
    // its leading words visible rather than aligning the bottom of its box.
    keepAstralWorkspaceFocus(panel);
  }, [surface]);
  const linksID = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [orbitInViewport, setOrbitInViewport] = useState(true);
  const [canvasReady, setCanvasReady] = useState(false);
  const invalidateFrame = useRef<() => void>(() => {});
  const repaintForState = useRef<() => void>(() => {});
  const calmSetting = useSyncExternalStore(astralCalmSession.subscribe, astralCalmSession.snapshot, () => "system" as const);
  const [osReducesMotion, setOsReducesMotion] = useState(() => typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION).matches);
  const [systemColors, setSystemColors] = useState(() => typeof window !== "undefined" && window.matchMedia(SYSTEM_COLORS).matches);
  const calm = wantsStaticAstralCore(calmSetting, osReducesMotion);
  const effectiveMotion = resolveAstralMotion(motion, osReducesMotion, calm);
  const input = useRef({ amplitude, presence, shape, appearance, motion: effectiveMotion });
  input.current = { amplitude, presence, shape, appearance, motion: effectiveMotion };
  useEffect(() => { repaintForState.current(); }, [presence.mode, effectiveMotion]);
  useEffect(() => { invalidateFrame.current(); }, [shape, appearance]);
  useEffect(() => {
    const preference = window.matchMedia(REDUCED_MOTION);
    const colors = window.matchMedia(SYSTEM_COLORS);
    const sync = () => {
      setOsReducesMotion(preference.matches);
      setSystemColors(colors.matches);
    };
    sync();
    preference.addEventListener("change", sync);
    colors.addEventListener("change", sync);
    return () => {
      preference.removeEventListener("change", sync);
      colors.removeEventListener("change", sync);
    };
  }, []);
  useEffect(() => {
    const element = canvas.current;
    const host = coreRoot.current;
    if (!element || !host) return;
    // A native bitmap reset can be observed just before the browser paints.
    // The raster gate belongs to the renderer, not to a deferred React commit.
    host.dataset.crestCanvasReady = "false";
    const reduced = window.matchMedia(REDUCED_MOTION);
    const forcedColors = window.matchMedia(SYSTEM_COLORS);
    const liveBands = createAstralLiveBands();
    let bandExpiry: number | undefined;
    let layoutVisible = true;
    let orbitVisible = true;
    let retryFrame = () => {};
    const renderer = createAstralCanvasRenderer({
      acquire: () => element.getContext("2d"),
      isLost: context => context.isContextLost?.() ?? false,
      onReadyChange: ready => {
        host.dataset.crestCanvasReady = String(ready);
        setCanvasReady(ready);
      },
      invalidateBacking: () => surface.invalidateBacking(),
    });
    const surface = observeAstralCanvas(element, reason => {
      if (reason === "backing") renderer.backingChanged();
      retryFrame();
    });
    const outsidePaint = () => document.hidden || !orbitVisible || forcedColors.matches;
    const paintSuspended = () => outsidePaint() || !renderer.hasContext() || !surface.hasDrawableSize();
    const retireBands = () => {
      if (bandExpiry !== undefined) window.clearTimeout(bandExpiry);
      bandExpiry = undefined;
      liveBands.reset();
    };
    const checkBandExpiry = () => {
      const remaining = liveBands.remaining(performance.now());
      if (remaining > 0) bandExpiry = window.setTimeout(checkBandExpiry, Math.ceil(remaining));
      else { retireBands(); invalidateFrame.current(); }
    };
    const receive = (event: Event) => {
      if (paintSuspended() || reduced.matches || input.current.motion === "still" || wantsStaticAstralCore(astralCalmSession.snapshot(), reduced.matches)) return;
      const detail = (event as CustomEvent<{ source: string; bands: number[] }>).detail;
      if (!detail || !Array.isArray(detail.bands)
        || !liveBands.accept(input.current.presence.mode, detail.source, detail.bands, performance.now())) return;
      if (bandExpiry === undefined) checkBandExpiry();
      invalidateFrame.current();
    };
    window.addEventListener("aura:audio-spectrum", receive);
    let energy = 0, previous = 0, elapsed = 0;
    let transitionStart: number | null = null;
    let transitionElapsed = 0;
    const motionElapsed = () => input.current.motion === "focus" ? transitionElapsed : elapsed;
    const draw = (now: number) => {
      const painted = renderer.paint(ctx => {
        const width = surface.prepare(ctx);
        if (width === null) return false;
        const dt = Math.min(.05, Math.max(0, (now - (previous || now)) / 1000));
        previous = now;
        const staticAudio = reduced.matches || input.current.presence.staticOrbit || input.current.motion === "still" || wantsStaticAstralCore(astralCalmSession.snapshot(), reduced.matches);
        if (!staticAudio) {
          elapsed += dt;
          // A bounded transition follows wall time, even at low frame rates.
          // Energy smoothing still uses the capped frame delta.
          transitionStart ??= now;
          transitionElapsed = Math.max(0, (now - transitionStart) / 1000);
        }
        const { amplitude, presence } = input.current;
        if (staticAudio) retireBands();
        const spectrum = !staticAudio && presence.liveOrbit ? liveBands.read(presence.mode, now) : null;
        if (!spectrum) energy = 0;
        else {
          const target = clamp(amplitude);
          energy += (target - energy) * (1 - Math.exp(-dt * (target > energy ? 20 : 6)));
        }
        const clock = astralWorkMotion(input.current.motion, presence.mode, motionElapsed()).clock;
        drawAstralDial(ctx, { width, mode:presence.mode, elapsed:clock, stationary:staticAudio, energy, spectrum, shape:input.current.shape, appearance:input.current.appearance });
        return true;
      });
      if (!painted) { previous = 0; energy = 0; retireBands(); }
    };
    const frames = createAstralFrameScheduler({
      request: callback => requestAnimationFrame(callback),
      cancel: handle => cancelAnimationFrame(handle),
      hidden: paintSuspended,
      // Real spectrum events invalidate a live dial. Only abstract work sweeps run continuously.
      staticFrame: () => reduced.matches || wantsStaticAstralCore(astralCalmSession.snapshot(), reduced.matches)
        || !astralWorkMotion(input.current.motion, input.current.presence.mode, motionElapsed()).continues,
    }, draw);
    retryFrame = () => {
      if (!outsidePaint() && surface.hasDrawableSize()) renderer.acquire();
      frames.visibilityChanged();
    };
    const visibilityChanged = () => {
      previous = 0;
      retryFrame();
      if (paintSuspended()) {
        energy = 0;
        retireBands();
      }
    };
    const lostContext = () => {
      renderer.contextLost();
      visibilityChanged();
    };
    const restoredContext = () => {
      renderer.contextRestored();
      visibilityChanged();
    };
    // Observe the actual artwork, not the open controls. IntersectionObserver
    // tracks layout clipping; visualViewport additionally clips a pinch/pan
    // or an on-screen keyboard without changing the layout.
    const visual = window.visualViewport;
    const syncOrbitVisibility = () => {
      const intersects = layoutVisible && (!visual || intersectsAstralViewport(element.getBoundingClientRect(), visual));
      if (intersects === orbitVisible) return;
      orbitVisible = intersects;
      setOrbitInViewport(intersects);
      visibilityChanged();
    };
    const viewportObserver = typeof IntersectionObserver === "undefined" ? undefined
      : new IntersectionObserver(([entry]) => {
        if (!entry || entry.isIntersecting === layoutVisible) return;
        layoutVisible = entry.isIntersecting;
        syncOrbitVisibility();
      });
    const resized = () => {
      syncOrbitVisibility();
      retryFrame();
    };
    const scrolled = () => {
      // A regular document scroll is already observed by IntersectionObserver.
      if (visual && visual.scale !== 1) syncOrbitVisibility();
    };
    viewportObserver?.observe(element);
    syncOrbitVisibility();
    invalidateFrame.current = frames.invalidate;
    repaintForState.current = () => {
      retireBands(); energy = 0; elapsed = 0; previous = 0;
      transitionStart = null; transitionElapsed = 0;
      frames.invalidate();
    };
    // Canvas2D's contextlost default is to attempt restoration; do not cancel it.
    element.addEventListener("contextlost", lostContext);
    element.addEventListener("contextrestored", restoredContext);
    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("resize", resized, { passive: true });
    window.addEventListener("scroll", scrolled, { passive: true });
    visual?.addEventListener("resize", syncOrbitVisibility);
    visual?.addEventListener("scroll", syncOrbitVisibility);
    reduced.addEventListener("change", frames.invalidate);
    forcedColors.addEventListener("change", visibilityChanged);
    const unsubscribe = astralCalmSession.subscribe(frames.invalidate);
    retryFrame();
    return () => {
      invalidateFrame.current = () => {};
      repaintForState.current = () => {};
      retireBands();
      frames.dispose();
      surface.disconnect();
      viewportObserver?.disconnect();
      unsubscribe();
      element.removeEventListener("contextlost", lostContext);
      element.removeEventListener("contextrestored", restoredContext);
      window.removeEventListener("resize", resized);
      window.removeEventListener("scroll", scrolled);
      visual?.removeEventListener("resize", syncOrbitVisibility);
      visual?.removeEventListener("scroll", syncOrbitVisibility);
      reduced.removeEventListener("change", frames.invalidate);
      forcedColors.removeEventListener("change", visibilityChanged);
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.removeEventListener("aura:audio-spectrum", receive);
      delete host.dataset.crestCanvasReady;
    };
  }, []);
  return <>
    <div ref={coreRoot} className={"astral-core" + (docked ? " astral-docked" : "")} data-state={state}
      data-presence={presence.mode} data-appearance={appearance} data-crest-motion={effectiveMotion} data-crest-open={linksOpen} data-crest-visible={orbitInViewport} data-crest-rest={hidden || !orbitInViewport || !canvasReady || effectiveMotion === "still"}
      onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        if (!linksOpen && !hint.dismiss()) return;
        event.preventDefault();
        event.stopPropagation();
        if (surface === "guide" || surface === "appearance") returnToLinks(surface);
        else if (linksOpen) closeLinks();
      }}
      onBlur={event => {
        if (!outsidePointer.current && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          if (surface === "appearance") discardWorkshop();
          setSurface("closed");
        }
      }}>
      <canvas ref={canvas} aria-hidden="true" />
      <AstralContrastDial shape={shape} mode={presence.mode} />
      <div className="astral-nucleus">
        {docked ? <SovereignEmblem shape={shape} /> : <button ref={toggle} type="button" className="crest-toggle"
          aria-label="AURA kısayolları" aria-describedby={linksID + "-hint" + (disclosureBlocked || (suspendedDraft && surface !== "appearance") ? " " + linksID + "-zoom" : "")} aria-expanded={linksOpen} aria-controls={linksID}
          onFocus={event => hint.focus(event.currentTarget)} onBlur={hint.blur}
          onPointerEnter={event => hint.hover(event.pointerType, event.clientX, event.clientY)}
          onPointerLeave={event => hint.unhover(event.pointerType, event.clientX, event.clientY)}
          onClick={() => {
            if (surface === "appearance") discardWorkshop();
            setDisclosureBlocked(false);
            setSurface(surface === "closed" ? "links" : "closed");
          }}>
          <SovereignEmblem shape={shape} />
          <span className="crest-touch-caption" aria-hidden="true">
            Kısayollar
            <svg viewBox="0 0 12 12" focusable="false"><path d="m3 4.5 3 3 3-3" /></svg>
          </span>
          <span id={linksID + "-hint"} className="crest-activation-description">Yazı, ses ayarları, amblem durumları ve görünüm</span>
        </button>}
        {!docked && <span ref={hint.ref} className="crest-activation-hint" aria-hidden="true"
          onPointerEnter={event => hint.hold(event.pointerType, event.clientX, event.clientY)}
          onPointerLeave={event => hint.unhover(event.pointerType, event.clientX, event.clientY)}
          onPointerDown={event => event.preventDefault()}>
          <span className="crest-hint-full">Yazı, ses ayarları, amblem durumları ve görünüm</span>
          <span className="crest-hint-compact">Kısayolları aç</span>
        </span>}
        <div ref={label} className="crest-label" role="status" aria-live={silencePreparationNotice && presence.mode==="arming" ? "off" : undefined} aria-atomic="true">
          <AstralSignalMark mode={presence.mode} />
          <span className="crest-status-copy">
            <span className="crest-status-primary">{presence.label}</span>
            {presence.detail && <span className="crest-status-detail">{presence.detail}</span>}
            {voiceOutput && <span className="crest-status-detail" data-astral-voice-output={voiceOutput.mode}>{voiceOutput.label}</span>}
            {acousticStop && <span className="crest-status-detail" data-astral-acoustic-ended={acousticStop.reason}>
              {presence.mode === "acoustic_stopped" ? acousticStop.label : "Akustik sohbet durdu: " + acousticStop.label}
            </span>}
          </span>
        </div>
        {!docked && <p id={linksID + "-zoom"} className="crest-appearance-notice" role="status">
          {suspendedDraft && surface !== "appearance"
            ? disclosureBlocked
              ? "Amblem taslağı duruyor. Görünümü küçültüp atölyeyi yeniden aç."
              : "Amblem taslağı duruyor. Kısayollardan atölyeyi yeniden açarak devam et."
            : disclosureBlocked ? "Kısayolları açmak için görünümü küçültüp tekrar dene." : appearanceNotice}
        </p>}
        {!docked && <div className="crest-links" ref={disclosure} id={linksID} hidden={!linksOpen} role="group" aria-label={surface === "guide" ? "Amblem rehberi" : surface === "appearance" ? "Amblem görünümü ayarları" : "AURA kısayolları"}>
          {surface === "guide" ? <AstralSignalGuide current={presence.mode} detail={presence.detail} onBack={() => returnToLinks("guide")} backRef={focusBackButton} />
          : surface === "appearance" ? <AstralAppearancePanel selected={appearance} shape={shape} motion={motion} systemReduced={osReducesMotion} forcedColors={systemColors} sessionFixed={calm} liveMode={presence.mode} onApply={applyAppearance} onBack={() => returnToLinks("appearance")} backRef={focusBackButton} resumedDraft={suspendedDraft} onDraft={recordDraft} />
          : linksOpen && <>
          <div className="crest-shortcut-first">
            <button type="button" className="astral-pill" onClick={() => { setSurface("closed"); onFocusComposer(toggle.current); }}>Yazı alanına git</button>
            <button type="button" className="astral-pill crest-close" aria-label="Kısayolları kapat" onClick={closeLinks}>×</button>
          </div>
          <button type="button" className="astral-pill" onClick={() => {
            setSurface("closed");
            onOpenVoice(toggle.current);
          }}>Ses ayarlarını aç</button>
          {acousticStop && onDismissAcousticStop && <button type="button" className="astral-pill"
            onClick={() => { onDismissAcousticStop(); closeLinks(); }}>Ses durumu bildirimini kapat</button>}
          <AstralCalmControl fixed={calmSetting === "always"} systemReduced={osReducesMotion} forcedColors={systemColors} selectedMotion={motion} />
          <button ref={guideButton} type="button" className="astral-pill" onClick={() => setSurface("guide")}>
            Amblem durumlarını göster
          </button>
          <button ref={appearanceButton} type="button" className="astral-pill" onClick={() => setSurface("appearance")}>
            Amblem görünümünü değiştir
          </button>
          </>}
        </div>}
      </div>
    </div>
  </>;
}
