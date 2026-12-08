import { useCallback, useEffect, useRef, useState } from "react";
import SovereignEmblem from "./SovereignEmblem";
import AstralSignalMark from "./AstralSignalMark";
import { observeAstralCanvas } from "./astralCanvasSurface";
import { drawAstralDial } from "./astralDialCanvas.ts";
import { astralSignals } from "./astralSignals";
import {
  ASTRAL_DEMO_DURATION, astralDemoFrame, astralMotionDemoSteps, astralWorkMotion, type AstralMotionId,
} from "./astralMotion";
import type { CrestShape } from "./astralCrestDesign";
import type { AstralAppearanceId } from "./astralAppearance";

const limitStep = (value: number) => Math.min(astralMotionDemoSteps.length - 1, Math.max(0, value));

export default function AstralMotionDemo({ profile, appearance, shape, blockAutoplay }: {
  profile: AstralMotionId;
  appearance: AstralAppearanceId;
  shape: CrestShape;
  blockAutoplay: boolean;
}) {
  const drawing = useRef<HTMLCanvasElement>(null);
  const surface = useRef<ReturnType<typeof observeAstralCanvas> | null>(null);
  const lastPaint = useRef<[number,number,boolean]>([0,0,true]);
  const frame = useRef<number | null>(null);
  const timer = useRef<number | null>(null);
  const playGeneration = useRef(0);
  const [index, setIndex] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const [complete, setComplete] = useState(false);
  const step = astralMotionDemoSteps[index];
  const example = astralSignals[step.mode];

  const cancel = useCallback(() => {
    playGeneration.current++;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    if (timer.current !== null) window.clearTimeout(timer.current);
    frame.current = null;
    timer.current = null;
  }, []);
  const stop = useCallback(() => {
    cancel();
    setPreviewing(false);
  }, [cancel]);
  const paint = useCallback((stepIndex: number, elapsed: number, still: boolean) => {
    lastPaint.current = [stepIndex,elapsed,still];
    const context = drawing.current?.getContext("2d");
    if (!context || document.hidden) return;
    const width = surface.current?.prepare(context);
    if (!width) return;
    const { mode } = astralMotionDemoSteps[stepIndex];
    const clock = astralWorkMotion(profile, mode, elapsed).clock;
    drawAstralDial(context, { width, mode, elapsed:clock, stationary:still, energy:0, spectrum:null, shape });
  }, [profile,shape]);

  const repaint = useRef(paint);
  repaint.current = paint;
  useEffect(() => {
    const node = drawing.current;
    if (!node) return;
    const observed = observeAstralCanvas(node,() => repaint.current(...lastPaint.current));
    surface.current = observed;
    return () => { surface.current = null; observed.disconnect(); };
  }, []);
  useEffect(() => {
    if (!previewing) paint(index, 0, true);
  }, [index, paint, previewing]);

  useEffect(() => {
    const current = drawing.current;
    const visibilityChanged = () => { if (document.hidden) stop(); };
    const observer = current && typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) stop();
    }) : null;
    if (current) observer?.observe(current);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", visibilityChanged);
      cancel();
    };
  }, [cancel, stop]);

  useEffect(() => {
    // All acquisition remains out of this component; a changed preference simply cancels the demo.
    stop();
    return cancel;
  }, [profile, blockAutoplay, cancel, stop]);

  function stepBy(direction: -1 | 1) {
    stop();
    setComplete(false);
    setIndex(value => limitStep(value + direction));
  }

  function play() {
    if (blockAutoplay || document.hidden || previewing) return;
    cancel();
    const generation = playGeneration.current;
    const started = performance.now();
    let currentIndex = -1;
    let lastClock = -1;
    setComplete(false);
    setIndex(0);
    setPreviewing(true);
    function redraw(now: number) {
      frame.current = null;
      timer.current = null;
      if (generation !== playGeneration.current || document.hidden) return;
      const next = astralDemoFrame(Math.min(ASTRAL_DEMO_DURATION, now - started));
      const mode = astralMotionDemoSteps[next.index].mode;
      const { clock, continues } = astralWorkMotion(profile, mode, next.elapsed);
      // Static parts of the example do not issue fabricating audio or repetitive canvas drawing.
      if (next.index !== currentIndex || clock !== lastClock) {
        if (next.index !== currentIndex) setIndex(next.index);
        paint(next.index, next.elapsed, false);
        currentIndex = next.index;
        lastClock = clock;
      }
      if (next.complete) {
        frame.current = null;
        setPreviewing(false);
        setComplete(true);
      } else if (continues) frame.current = requestAnimationFrame(redraw);
      else timer.current = window.setTimeout(() => redraw(performance.now()), Math.ceil(next.untilNext));
    }
    frame.current = requestAnimationFrame(redraw);
  }

  return <section className="crest-motion-demo" aria-label="Örnek amblem hareketi">
    <div className="crest-motion-demo-frame" data-appearance={appearance} data-presence={step.mode}>
      <canvas ref={drawing} width={1} height={1} aria-hidden="true" />
      <SovereignEmblem shape={shape} />
      <AstralSignalMark mode={step.mode} />
    </div>
    <div className="crest-motion-demo-details">
      <strong>{example.label}</strong>
      <span>{step.tip}</span>
      <p>Örnek gösterim. Gerçek ses, mikrofon veya AURA durumu değişmez.</p>
    </div>
    <div className="crest-motion-demo-controls">
      <button type="button" className="astral-pill" aria-disabled={index === 0} onClick={() => stepBy(-1)}>Önceki</button>
      <button type="button" className="astral-pill" aria-disabled={!previewing && blockAutoplay}
        onClick={previewing ? stop : play}>{previewing ? "Örneği durdur" : "Örneği oynat"}</button>
      <button type="button" className="astral-pill" aria-disabled={index === astralMotionDemoSteps.length - 1} onClick={() => stepBy(1)}>Sonraki</button>
    </div>
    <p className="crest-motion-demo-announcement" role="status">{previewing ? "Örnek oynatılıyor."
      : complete ? "Örnek bitti."
      : `${index + 1} / ${astralMotionDemoSteps.length} · ${example.label}`}</p>
  </section>;
}
