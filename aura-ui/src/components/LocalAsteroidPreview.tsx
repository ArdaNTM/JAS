import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { asteroidFlightStep, FLIGHT_STEP_MS, startAsteroidFlight } from "../spatial/asteroidFlight";
const CONTROLS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"] as const;

export default function LocalAsteroidPreview() {
  const [state, setState] = useState(startAsteroidFlight);
  const [playing, setPlaying] = useState(false);
  const keys = useRef(new Set<string>());
  const board = useRef<HTMLDivElement>(null);
  function pause() { keys.current.clear(); setPlaying(false); }
  useEffect(() => {
    const hide = () => { if (document.visibilityState !== "visible") pause(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("blur", pause);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("blur", pause);
      keys.current.clear();
    };
  }, []);
  useEffect(() => {
    if (!playing || state.crashed) return;
    const timer = window.setInterval(() => {
      if (document.hidden || document.activeElement !== board.current) return;
      const [left, right, up, down, boost] = CONTROLS.map(key => keys.current.has(key));
      setState(previous => asteroidFlightStep(previous, [left, right, up, down, boost]));
    }, FLIGHT_STEP_MS);
    return () => window.clearInterval(timer);
  }, [playing, state.crashed]);
  function handleKey(event: KeyboardEvent, down: boolean) {
    if (!playing || state.crashed || !CONTROLS.some(code => code === event.code)) return;
    event.preventDefault();
    if (down) keys.current.add(event.code);
    else keys.current.delete(event.code);
  }
  function run(reset: boolean) {
    keys.current.clear();
    if (reset) setState(startAsteroidFlight());
    board.current?.focus();
    setPlaying(true);
  }
  return <section className="astral-card" aria-label="Yerel oyun önizlemesi">
    <h3>Asteroitlerden Kaçış</h3>
    <p>Tek oyunculu sabit yerel örnek. Ok tuşlarıyla yön değiştir; hızlanmak için Space tuşunu basılı tut.</p>
    <div ref={board} tabIndex={0} aria-label="Oyun alanı"
      onKeyDown={event => handleKey(event, true)} onKeyUp={event => handleKey(event, false)} onBlur={pause}
      style={{ maxWidth: 640, border: "1px solid #51cdd9", borderRadius: 8, overflow: "hidden" }}>
      <svg viewBox="0 0 320 180" aria-hidden="true" style={{ display: "block", width: "100%", background: "#09152a" }}>
        {state.rocks.map(rock => <circle key={rock.id} cx={rock.x} cy={rock.y} r={rock.radius} fill="#bba9d5" />)}
        <path d="M 0 -7 L 7 6 L 0 3 L -7 6 Z" fill={state.crashed ? "#ff8c8c" : "#7ffbff"}
          transform={"translate(" + state.x + " " + state.y + ")"} />
      </svg>
    </div>
    <p>Simülasyon süresi: {Math.floor(state.tick / 30)} sn · Hız rezervi: {Math.round(state.reserve / 0.9)}%</p>
    <p role="status">{state.crashed ? "Çarpışma · yeniden deneyebilirsin." : playing ? "Oyun çalışıyor." : state.tick ? "Duraklatıldı." : "Başlatmaya hazır."}</p>
    <div className="astral-chips">
      <button type="button" className="astral-pill" onClick={() => run(true)}>{state.tick ? "Yeniden başlat" : "Başlat"}</button>
      {state.tick > 0 && !state.crashed && !playing && <button type="button" className="astral-pill" onClick={() => run(false)}>Sürdür</button>}
      <button type="button" className="astral-pill" disabled={!playing || state.crashed} onClick={pause}>Duraklat</button>
    </div>
  </section>;
}
