import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { astralCalmSession, wantsStaticAstralCore } from "./astralCalmSession";
import { createAstralFrameScheduler } from "./astralFrameScheduler";
import type { VoiceSessionState } from "../voice/sessionState";
import "./astral-calm-session.css";
import SovereignEmblem from "./SovereignEmblem";
import { positionAstralDisclosure, positionAstralInline, reserveAstralPrivacyClearance } from "./astralDisclosurePosition.ts";
import AstralSignalGuide from "./AstralSignalGuide";
import AstralSignalMark from "./AstralSignalMark";
import { astralPresence } from "./astralPresence";
import "./sovereign-emblem.css";

type Props = {
  state: VoiceSessionState; amplitude: number; docked: boolean;
  coreOnline: boolean; waitingForWake: boolean;
  onFocusComposer: () => void; onOpenVoice: (opener: HTMLButtonElement | null) => void;
};
const subscribeVisibility = (listener: () => void) => {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
};
const isHidden = () => document.hidden;
const TAU = Math.PI * 2;
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const RUNES = ["◇","⟐","✧","△","⊙","⌁","✦","○","⟡","▽","⋈","⊕"];
const useClientLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;
const clamp = (n: number) => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;

export default function AstralCore({ state, amplitude, docked, coreOnline, waitingForWake, onFocusComposer, onOpenVoice }: Props) {
  const presence = astralPresence(state, coreOnline, waitingForWake);
  const hidden = useSyncExternalStore(subscribeVisibility, isHidden, () => false);
  const [surface, setSurface] = useState<"closed" | "links" | "guide">("closed");
  const linksOpen = surface !== "closed";
  const coreRoot = useRef<HTMLDivElement>(null);
  const returnToGuideButton = useRef(false);
  const attachGuideButton = useCallback((button: HTMLButtonElement | null) => {
    if (!button || !returnToGuideButton.current) return;
    returnToGuideButton.current = false;
    button.focus({ preventScroll: true });
  }, []);
  const focusBackButton = useCallback((button: HTMLButtonElement | null) => { button?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!linksOpen) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !coreRoot.current?.contains(event.target)) setSurface("closed");
    };
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [linksOpen]);
  function returnToLinks() {
    returnToGuideButton.current = true;
    setSurface("links");
  }
  const toggle = useRef<HTMLButtonElement>(null);
  const disclosure = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  function closeLinks() {
    setSurface("closed");
    toggle.current?.focus({ preventScroll: true });
  }
  useClientLayoutEffect(() => {
    const panel = disclosure.current;
    const trigger = toggle.current;
    const container = panel?.parentElement;
    if (surface === "closed" || !panel || !trigger || !container) return;
    const viewport = window.visualViewport;
    const header = container.closest(".astral-dashboard")?.querySelector(".astral-top");
    const position = () => {
      const triggerBounds = trigger.getBoundingClientRect();
      const frame = container.getBoundingClientRect();
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      panel.style.setProperty("--crest-panel-inline-max", Math.max(1, viewportWidth - 16) + "px");
      const left = positionAstralInline((triggerBounds.left + triggerBounds.right) / 2,
        panel.getBoundingClientRect().width, viewportLeft, viewportWidth);
      panel.style.setProperty("--crest-panel-left", left - frame.left + "px");
      const privacy = header?.querySelector('.astral-capture-anchor[data-floating="true"] .astral-capture-stop');
      const available = reserveAstralPrivacyClearance(panel.getBoundingClientRect(),
        viewport?.offsetTop ?? 0, viewport?.height ?? window.innerHeight, privacy?.getBoundingClientRect());
      const bounds = positionAstralDisclosure({
        containerTop: frame.top,
        aboveAnchor: triggerBounds.top,
        belowAnchor: label.current?.getBoundingClientRect().bottom ?? triggerBounds.bottom,
        viewportTop: available.top,
        viewportHeight: available.height,
        naturalHeight: panel.scrollHeight + 2,
        maxHeight: surface === "guide" ? 360 : 320,
      });
      panel.style.setProperty("--crest-panel-top", bounds.top + "px");
      panel.style.setProperty("--crest-panel-max", bounds.maxHeight + "px");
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
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    viewport?.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      privacyObserver?.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      viewport?.removeEventListener("resize", schedule);
    };
  }, [surface]);
  const linksID = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [orbitInViewport, setOrbitInViewport] = useState(true);
  const invalidateFrame = useRef<() => void>(() => {});
  useEffect(() => { invalidateFrame.current(); }, [presence.mode]);
  const calmSetting = useSyncExternalStore(astralCalmSession.subscribe, astralCalmSession.snapshot, () => "system" as const);
  const [osReducesMotion, setOsReducesMotion] = useState(() => typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION).matches);
  const calm = wantsStaticAstralCore(calmSetting, osReducesMotion);
  const input = useRef({ state, amplitude, presence });
  input.current = { state, amplitude, presence };
  useEffect(() => {
    const preference = window.matchMedia(REDUCED_MOTION);
    const sync = () => setOsReducesMotion(preference.matches);
    sync();
    preference.addEventListener("change", sync);
    return () => preference.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const reduced = window.matchMedia(REDUCED_MOTION);
    const spectrum = new Float32Array(64);
    let orbitVisible = true;
    const paintSuspended = () => document.hidden || !orbitVisible;
    let sampleTime = -Infinity;
    let sampleSource = "";
    const receive = (event: Event) => {
      if (paintSuspended() || reduced.matches || wantsStaticAstralCore(astralCalmSession.snapshot(), reduced.matches)) return;
      const detail = (event as CustomEvent<{ source: string; bands: number[] }>).detail;
      if (!detail || !Array.isArray(detail.bands) || detail.bands.length !== 64) return;
      const speaking = input.current.state === "speaking";
      if (!input.current.presence.liveOrbit || detail.source !== (speaking ? "playback" : "microphone")) return;
      for (let i = 0; i < 64; i++) spectrum[i] = clamp(detail.bands[i]);
      sampleSource = detail.source;
      sampleTime = performance.now();
    };
    window.addEventListener("aura:audio-spectrum", receive);
    let energy = 0, width = 480, paintedScale = 0, previous = 0, elapsed = 0;
    const resize = () => {
      const nextWidth = element.clientWidth || 480;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (width === nextWidth && paintedScale === dpr) return;
      width = nextWidth;
      paintedScale = dpr;
      element.width = Math.round(width * dpr);
      element.height = Math.round(width * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      invalidateFrame.current();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    const arc = (r: number, a: number, b: number, color: string, line = 1) => {
      ctx.strokeStyle = color; ctx.lineWidth = line;
      ctx.beginPath(); ctx.arc(0, 0, r, a, b); ctx.stroke();
    };
    const polygon = (r: number, points: number, step: number, angle: number, color: string) => {
      ctx.strokeStyle = color; ctx.lineWidth = .85;
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const a = angle + i * TAU * step / points;
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    const draw = (now: number) => {
      const dt = Math.min(.05, Math.max(0, (now - (previous || now)) / 1000));
      previous = now;
      const staticAudio = reduced.matches || input.current.presence.staticOrbit || wantsStaticAstralCore(astralCalmSession.snapshot(), reduced.matches);
      if (!staticAudio) elapsed += dt;
      const t = elapsed;
      const { state, amplitude, presence } = input.current;
      const speaking = state === "speaking";
      const working = state === "processing" || state === "responding";
      const live = presence.liveOrbit;
      const target = live ? clamp(amplitude) : 0;
      if (staticAudio) {
        energy = 0;
        spectrum.fill(0);
        sampleTime = -Infinity;
        sampleSource = "";
      } else {
        energy += (target - energy) * (1 - Math.exp(-dt * (target > energy ? 20 : 6)));
      }
      const r = width * .39;
      const pulse = staticAudio ? 0 : Math.sin(t * 1.7) * .022;
      const scale = 1 + pulse + energy * .065;
      const cyan = working || state === "awaiting_approval" ? "#f8c46b" : presence.staticOrbit || presence.mode === "wake" ? "#8495aa" : "#62f4ff";
      ctx.clearRect(0, 0, width, width);
      ctx.save(); ctx.translate(width / 2, width / 2); ctx.scale(scale, scale);

      const aura = ctx.createRadialGradient(0, 0, r * .12, 0, 0, r * 1.3);
      aura.addColorStop(0, "rgba(12,86,118,.36)");
      aura.addColorStop(.42, "rgba(0,220,240," + (.09 + energy * .2) + ")");
      aura.addColorStop(.72, "rgba(238,173,63,.055)");
      aura.addColorStop(1, "transparent");
      ctx.fillStyle = aura; ctx.fillRect(-r * 1.3, -r * 1.3, r * 2.6, r * 2.6);

      // Three independent astrolabe mechanisms, with actual counterrotation.
      arc(r * 1.13, 0, TAU, "#b9823c48");
      for (let j = 0; j < 3; j++) {
        const radius = r * (1.04 - j * .115);
        const angle = t * [.115, -.19, .29][j];
        ctx.save(); ctx.rotate(angle);
        arc(radius, 0, TAU, j === 1 ? "#1fa5b55e" : "#c8954b92");
        for (let i = 0; i < 60; i++) {
          const a = i * TAU / 60;
          const major = i % 5 === 0;
          const inside = radius - (major ? r * .045 : r * .018);
          ctx.strokeStyle = major ? "#f8c67d" : "#aa743b76";
          ctx.lineWidth = major ? 1.3 : .7;
          ctx.beginPath(); ctx.moveTo(Math.cos(a) * inside, Math.sin(a) * inside);
          ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius); ctx.stroke();
        }
        for (let i = 0; i < 12; i++) {
          const a = i * TAU / 12;
          ctx.save(); ctx.rotate(a); ctx.translate(0, -radius + r * .065);
          ctx.fillStyle = j === 1 ? "#8de9edaa" : "#f7c879cc";
          ctx.font = Math.max(9, r * .065) + "px Segoe UI Symbol, sans-serif";
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(RUNES[(i + j * 3) % RUNES.length], 0, 0);
          ctx.restore();
        }
        ctx.restore();
      }
      polygon(r * .83, 3, 1, -Math.PI / 2 + t * .14, "#edb96088");
      polygon(r * .83, 3, 1, Math.PI / 2 + t * .14, "#edb96088");
      polygon(r * .69, 8, 3, -t * .22, "#40d9df55");
      for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6 - t * .42;
        ctx.shadowColor = cyan; ctx.shadowBlur = 9 + energy * 14;
        arc(r * .64, a + .09, a + .76, cyan, 2.3 + energy * 1.7);
      }
      ctx.shadowBlur = 0;
      // No synthetic speech spectrum: stale samples decay to zero.
      const fresh = !staticAudio && live && sampleSource === (speaking ? "playback" : "microphone") && now - sampleTime < 350;
      for (let i = 0; i < 64; i++) {
        const a = i * TAU / 64;
        const band = fresh ? spectrum[i] : 0;
        if (!fresh) spectrum[i] *= .86;
        const inner = r * .47;
        const length = r * (.025 + energy * .07 + band * .15);
        ctx.strokeStyle = i % 8 === 0 ? "#ffc877" : cyan;
        ctx.lineWidth = 1.3 + band * 1.7;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * (inner + length), Math.sin(a) * (inner + length)); ctx.stroke();
      }
      if (live || working) {
        for (let i = 0; i < 3; i++) {
          const phase = reduced.matches ? .5 : (t * (speaking ? .8 : .42) + i / 3) % 1;
          ctx.globalAlpha = (1 - phase) * (.2 + energy * .55);
          arc(r * (.46 + phase * .67), 0, TAU, cyan, 1.4);
        }
        ctx.globalAlpha = 1;
      }
      for (let i = 0; i < 18; i++) {
        const a = i * 2.399963 + t * (i % 2 ? .18 : -.24);
        const radius = r * (1.07 + (i % 3) * .052);
        ctx.fillStyle = i % 3 ? "#78efff" : "#ffd28c";
        ctx.globalAlpha = .35 + .5 * (reduced.matches ? .5 : (1 + Math.sin(t * 1.8 + i)) / 2);
        ctx.beginPath(); ctx.arc(Math.cos(a) * radius, Math.sin(a) * radius, i % 3 ? 1.2 : 2, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
      const nucleus = ctx.createRadialGradient(0, 0, 0, 0, 0, r * .43);
      nucleus.addColorStop(0, "#102e40"); nucleus.addColorStop(1, "#03101d");
      ctx.fillStyle = nucleus; ctx.beginPath(); ctx.arc(0, 0, r * .43, 0, TAU); ctx.fill();
      ctx.shadowColor = cyan; ctx.shadowBlur = 14 + energy * 24;
      arc(r * .43, 0, TAU, cyan, 1.7 + energy);
      ctx.shadowBlur = 0; arc(r * .39, 0, TAU, "#75ddea45");
      ctx.restore();
    };
    const frames = createAstralFrameScheduler({
      request: callback => requestAnimationFrame(callback),
      cancel: handle => cancelAnimationFrame(handle),
      hidden: paintSuspended,
      staticFrame: () => reduced.matches || input.current.presence.staticOrbit || wantsStaticAstralCore(astralCalmSession.snapshot(), reduced.matches),
    }, draw);
    const visibilityChanged = () => {
      previous = 0;
      if (paintSuspended()) {
        energy = 0;
        spectrum.fill(0);
        sampleTime = -Infinity;
        sampleSource = "";
      }
      frames.visibilityChanged();
    };
    // Observe the canvas, not the controls: an open guide may extend beyond the artwork.
    const viewportObserver = typeof IntersectionObserver === "undefined" ? undefined
      : new IntersectionObserver(([entry]) => {
        if (!entry || entry.isIntersecting === orbitVisible) return;
        orbitVisible = entry.isIntersecting;
        setOrbitInViewport(orbitVisible);
        visibilityChanged();
      });
    viewportObserver?.observe(element);
    invalidateFrame.current = frames.invalidate;
    document.addEventListener("visibilitychange", visibilityChanged);
    reduced.addEventListener("change", frames.invalidate);
    const unsubscribe = astralCalmSession.subscribe(frames.invalidate);
    frames.invalidate();
    return () => {
      invalidateFrame.current = () => {};
      frames.dispose();
      observer.disconnect();
      viewportObserver?.disconnect();
      unsubscribe();
      reduced.removeEventListener("change", frames.invalidate);
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.removeEventListener("aura:audio-spectrum", receive);
    };
  }, []);
  return <>
    <div ref={coreRoot} className={"astral-core" + (docked ? " astral-docked" : "")} data-state={state}
      data-presence={presence.mode} data-crest-open={linksOpen} data-crest-visible={orbitInViewport} data-crest-rest={hidden || !orbitInViewport || osReducesMotion || calm}
      onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing || !linksOpen) return;
        event.preventDefault();
        event.stopPropagation();
        if (surface === "guide") returnToLinks();
        else closeLinks();
      }}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setSurface("closed");
      }}>
      <canvas ref={canvas} aria-hidden="true" />
      <div className="astral-nucleus">
        {docked ? <SovereignEmblem /> : <button ref={toggle} type="button" className="crest-toggle"
          aria-label="AURA kısayolları" aria-describedby={linksID + "-hint"} aria-expanded={linksOpen} aria-controls={linksID}
          onClick={() => setSurface(current => current === "closed" ? "links" : "closed")}>
          <SovereignEmblem />
          <span id={linksID + "-hint"} className="crest-activation-hint">Yazı, ses ayarları ve amblem durumları</span>
        </button>}
        <div ref={label} className="crest-label" role="status">
          <AstralSignalMark mode={presence.mode} />
          <span>{presence.label}{presence.detail ? " · " + presence.detail : ""}</span>
        </div>
        {!docked && <div className="crest-links" ref={disclosure} id={linksID} hidden={!linksOpen} role="group" aria-label={surface === "guide" ? "Amblem rehberi" : "AURA kısayolları"}>
          {surface === "guide" ? <AstralSignalGuide current={presence.mode} detail={presence.detail} onBack={returnToLinks} backRef={focusBackButton} /> : linksOpen && <>
          <div className="crest-shortcut-first">
            <button type="button" className="astral-pill" onClick={() => { setSurface("closed"); onFocusComposer(); }}>Yazı alanına git</button>
            <button type="button" className="astral-pill crest-close" aria-label="Kısayolları kapat" onClick={closeLinks}>×</button>
          </div>
          <button type="button" className="astral-pill" onClick={() => {
            setSurface("closed");
            onOpenVoice(toggle.current);
          }}>Ses ayarlarını aç</button>
          <button type="button" className="astral-pill" aria-pressed={calmSetting === "always"}
            onClick={() => astralCalmSession.update(calmSetting === "always" ? "reset" : "always")}>
            Amblemi ve halkaları sabitle
          </button>
          <p className="crest-motion-hint">{osReducesMotion ? "Sistem ayarı hareketi azaltıyor."
            : calmSetting === "always" ? "Bu sekmede hareket kapalı." : "Yalnızca görünümü değiştirir."}</p>
          <button ref={attachGuideButton} type="button" className="astral-pill" onClick={() => setSurface("guide")}>
            Amblem durumlarını göster
          </button>
          </>}
        </div>}
      </div>
    </div>
    {!docked && <details className="aura-astral-calm">
      <summary>Hareket ayarı</summary>
      <p>Sistemde azaltılmış hareket açıksa amblem ve halkalar sabit kalır. Amblem kısayollarından bu sekme için hareketi her zaman kapatabilirsin. Bu ayar mikrofonu, sesi veya 3B kontrolleri değiştirmez.</p>
      <p role="status">{calm ? "Sabit halkalar etkin"
        : calmSetting === "enabled" ? "Açık · Sistem önerisi bekleniyor"
        : calmSetting === "paused" ? "Duraklatıldı · Sistem görünümü"
        : "Kapalı · Sistem görünümü"}</p>
      <div className="aura-astral-calm-actions">
        <button type="button" className="astral-pill"
          onClick={() => astralCalmSession.update(calmSetting === "always" ? "reset" : calmSetting === "enabled" ? "pause" : "enable")}>
          {calmSetting === "always" ? "Oturum sabitlemesini kaldır" : calmSetting === "enabled" ? "Duraklat" : "Sistem önerisini izle"}
        </button>
        {calmSetting !== "system" && <button type="button" className="astral-pill"
          onClick={() => astralCalmSession.update("reset")}>Sıfırla</button>}
      </div>
    </details>}
  </>;
}
