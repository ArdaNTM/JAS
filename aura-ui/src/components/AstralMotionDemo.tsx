import { useCallback, useEffect, useId, useRef, useState } from "react";
import SovereignEmblem from "./SovereignEmblem";
import AstralSignalMark from "./AstralSignalMark";
import AstralContrastDial from "./AstralContrastDial";
import { createAstralCanvasRenderer } from "./astralCanvasRenderer";
import { observeAstralCanvas } from "./astralCanvasSurface";
import { drawAstralDial } from "./astralDialCanvas.ts";
import { astralSignals } from "./astralSignals";
import { isAstralDemoVisible, revealAstralDemo } from "./astralDemoVisibility";
import {
  heldAstralDemoFrame, astralMotionDemoSteps, astralWorkMotion, type AstralMotionId,
} from "./astralMotion";
import type { CrestShape } from "./astralCrestDesign";
import type { AstralAppearanceId } from "./astralAppearance";

type DemoLayer = {
  surface: ReturnType<typeof observeAstralCanvas>;
  renderer: ReturnType<typeof createAstralCanvasRenderer<CanvasRenderingContext2D>>;
  canPaint(): boolean;
};

type DemoInterruption = "start-clipped" | "playing-clipped" | "motion-reduced";
const interruptionMessage: Record<DemoInterruption, string> = {
  "start-clipped": "Örneği oynatmak için amblemi görünür tut.",
  "playing-clipped": "Amblem görünüm dışına çıktığı için örnek durdu. Geri dönüp elle başlatabilirsin.",
  "motion-reduced": "Hareket azaltıldığı için örnek durdu. Önceki ve sonraki adımları kullanabilirsin.",
};

const limitStep = (value: number) => Math.min(astralMotionDemoSteps.length - 1, Math.max(0, value));

export default function AstralMotionDemo({ profile, appearance, shape, blockAutoplay }: {
  profile: AstralMotionId;
  appearance: AstralAppearanceId;
  shape: CrestShape;
  blockAutoplay: boolean;
}) {
  const drawing = useRef<HTMLCanvasElement>(null);
  const instrument = useRef<HTMLDivElement>(null);
  const plate = useRef<HTMLDivElement>(null);
  const layer = useRef<DemoLayer | null>(null);
  const lastPaint = useRef<[number,number,boolean]>([0,0,true]);
  const frame = useRef<number | null>(null);
  const timer = useRef<number | null>(null);
  const playGeneration = useRef(0);
  const [index, setIndex] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const [complete, setComplete] = useState(false);
  const [interruption, setInterruption] = useState<DemoInterruption | null>(null);
  const statusId = useId();
  const step = astralMotionDemoSteps[index];
  const example = astralSignals[step.mode];

  const cancel = useCallback(() => {
    playGeneration.current++;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    if (timer.current !== null) window.clearTimeout(timer.current);
    frame.current = null;
    timer.current = null;
  }, []);
  const stop = useCallback((reason: DemoInterruption | null = null) => {
    cancel();
    setInterruption(reason);
    setPreviewing(false);
  }, [cancel]);
  const paint = useCallback((stepIndex: number, elapsed: number, still: boolean) => {
    lastPaint.current = [stepIndex,elapsed,still];
    const current = layer.current;
    if (!current?.canPaint()) return;
    current.renderer.paint(context => {
      const width = current.surface.prepare(context);
      if (!width) return false;
      const { mode } = astralMotionDemoSteps[stepIndex];
      const clock = astralWorkMotion(profile, mode, elapsed).clock;
      drawAstralDial(context, { width, mode, elapsed:clock, stationary:still, energy:0, spectrum:null, shape, appearance });
      return true;
    });
  }, [profile,shape,appearance]);

  const repaint = useRef(paint);
  repaint.current = paint;
  useEffect(() => {
    const node = drawing.current;
    const host = node?.parentElement;
    if (!node || !host) return;
    host.dataset.demoCanvasReady = "false";
    const forcedColors = window.matchMedia("(forced-colors: active)");
    let inViewport = true;
    let refresh = () => {};
    const renderer = createAstralCanvasRenderer({
      acquire: () => node.getContext("2d"),
      isLost: context => context.isContextLost?.() ?? false,
      invalidateBacking: () => observed.invalidateBacking(),
      onReadyChange: ready => { host.dataset.demoCanvasReady = String(ready); },
    });
    const observed = observeAstralCanvas(node, reason => {
      if (reason === "backing") renderer.backingChanged();
      refresh();
    });
    const canPaint = () => inViewport && !document.hidden && !forcedColors.matches && observed.hasDrawableSize();
    layer.current = { surface: observed, renderer, canPaint };
    refresh = () => {
      if (!canPaint() || !renderer.acquire()) return;
      repaint.current(...lastPaint.current);
    };
    const scrollport = host.closest(".crest-links");
    const viewport = window.visualViewport;
    const isPlaying = () => frame.current !== null || timer.current !== null;
    const stopWhenClipped = () => {
      if (!document.hidden && isPlaying() && plate.current && !isAstralDemoVisible(plate.current)) stop("playing-clipped");
    };
    const visibilityChanged = () => {
      if (!document.hidden) refresh();
      else if (isPlaying()) stop();
    };
    const lostContext = () => renderer.contextLost();
    const restoredContext = () => { renderer.contextRestored(); refresh(); };
    const observer = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(([entry]) => {
      if (!entry || inViewport === entry.isIntersecting) return;
      inViewport = entry.isIntersecting;
      if (inViewport) refresh();
      else if (isPlaying()) stop(document.hidden ? null : "playing-clipped");
    }) : null;
    observer?.observe(node);
    if (canPaint()) renderer.acquire();
    node.addEventListener("contextlost", lostContext);
    node.addEventListener("contextrestored", restoredContext);
    document.addEventListener("visibilitychange", visibilityChanged);
    forcedColors.addEventListener("change", refresh);
    window.addEventListener("resize", refresh, { passive:true });
    scrollport?.addEventListener("scroll", stopWhenClipped, { passive:true });
    viewport?.addEventListener("resize", stopWhenClipped);
    viewport?.addEventListener("scroll", stopWhenClipped);
    return () => {
      layer.current = null;
      observed.disconnect();
      observer?.disconnect();
      node.removeEventListener("contextlost", lostContext);
      node.removeEventListener("contextrestored", restoredContext);
      document.removeEventListener("visibilitychange", visibilityChanged);
      forcedColors.removeEventListener("change", refresh);
      window.removeEventListener("resize", refresh);
      scrollport?.removeEventListener("scroll", stopWhenClipped);
      viewport?.removeEventListener("resize", stopWhenClipped);
      viewport?.removeEventListener("scroll", stopWhenClipped);
      delete host.dataset.demoCanvasReady;
      cancel();
    };
  }, [cancel, stop]);
  useEffect(() => {
    if (!previewing) paint(index, 0, true);
  }, [index, paint, previewing]);

  useEffect(() => {
    // A changed preference cancels only active playback. The canvas effect
    // owns cleanup; cancelling first would erase evidence of the interruption.
    if (frame.current !== null || timer.current !== null) {
      stop(blockAutoplay ? "motion-reduced" : null);
    }
  }, [profile, blockAutoplay, stop]);

  function stepBy(direction: -1 | 1) {
    const next = limitStep(index + direction);
    // Keep an unavailable boundary focusable but truly inert. In particular
    // Enter or a touch on "Önceki" may not cancel an active first step.
    if (next === index) return;
    stop();
    setComplete(false);
    if (plate.current && instrument.current) revealAstralDemo(plate.current,instrument.current);
    setIndex(next);
  }

  function play() {
    if (blockAutoplay || document.hidden || previewing) return;
    if (!plate.current || !instrument.current || !revealAstralDemo(plate.current,instrument.current)) {
      setComplete(false);
      setInterruption("start-clipped");
      return;
    }
    cancel();
    setInterruption(null);
    const generation = playGeneration.current;
    let stepStarted = performance.now();
    let currentIndex = 0;
    let drawnIndex = -1;
    let lastClock = -1;
    setComplete(false);
    setIndex(0);
    setPreviewing(true);
    function redraw(now: number) {
      frame.current = null;
      timer.current = null;
      if (generation !== playGeneration.current || document.hidden) return;
      const next = heldAstralDemoFrame(currentIndex, now - stepStarted);
      if ((drawnIndex < 0 || next.index !== currentIndex) && (!plate.current || !isAstralDemoVisible(plate.current))) {
        stop("playing-clipped");
        return;
      }
      if (next.index !== currentIndex) {
        currentIndex = next.index;
        stepStarted = now;
        setIndex(currentIndex);
      }
      const mode = astralMotionDemoSteps[next.index].mode;
      const { clock, continues } = astralWorkMotion(profile, mode, next.elapsed);
      // Static parts of the example do not issue fabricating audio or repetitive canvas drawing.
      if (next.index !== drawnIndex || clock !== lastClock) {
        paint(next.index, next.elapsed, false);
        drawnIndex = next.index;
        lastClock = clock;
      }
      if (next.complete) {
        frame.current = null;
        setPreviewing(false);
        setComplete(true);
      } else if (continues && layer.current?.canPaint() && layer.current.renderer.hasContext()) {
        frame.current = requestAnimationFrame(redraw);
      } else timer.current = window.setTimeout(() => redraw(performance.now()), Math.ceil(next.untilNext));
    }
    frame.current = requestAnimationFrame(redraw);
  }

  return <section className="crest-motion-demo" aria-label="Örnek amblem hareketi">
    <div ref={instrument} className="crest-motion-demo-instrument">
    <div ref={plate} className="crest-motion-demo-frame" data-appearance={appearance} data-presence={step.mode}
      data-demo-material={previewing && !blockAutoplay && profile !== "still" ? profile : undefined}>
      <canvas ref={drawing} width={1} height={1} aria-hidden="true" />
      <AstralContrastDial shape={shape} mode={step.mode} />
      <SovereignEmblem shape={shape} sample={step.mode} />
      <AstralSignalMark mode={step.mode} />
    </div>
    <button type="button" className="astral-pill crest-motion-demo-play" aria-disabled={!previewing && blockAutoplay}
      aria-label={previewing ? "Örneği durdur" : "Örneği oynat"}
      aria-describedby={interruption ? statusId : undefined}
      onClick={previewing ? () => stop() : play}>{previewing ? "Durdur" : "Oynat"}</button>
    <div className="crest-motion-demo-controls">
      <button type="button" className="astral-pill" aria-label="Önceki" aria-disabled={index === 0}
        aria-describedby={interruption ? statusId : undefined} onClick={() => stepBy(-1)}>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m9.5 3.5-4 4.5 4 4.5" /></svg>
      </button>
      <button type="button" className="astral-pill" aria-label="Sonraki" aria-disabled={index === astralMotionDemoSteps.length - 1}
        aria-describedby={interruption ? statusId : undefined} onClick={() => stepBy(1)}>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m6.5 3.5 4 4.5-4 4.5" /></svg>
      </button>
    </div>
    </div>
    <div className="crest-motion-demo-details">
      <strong>{example.label}</strong>
      <span>{step.tip}</span>
      <p>Örnek gösterim. Gerçek ses, mikrofon veya AURA durumu değişmez.</p>
    </div>

    <p id={statusId} className="crest-motion-demo-announcement" role="status">{previewing ? "Örnek oynatılıyor."
      : interruption ? interruptionMessage[interruption]
      : complete ? "Örnek bitti."
      : `${index + 1} / ${astralMotionDemoSteps.length} · ${example.label}`}</p>
  </section>;
}
