import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { asteroidFlightStep, FLIGHT_STEP_MS, startAsteroidFlight } from "../spatial/asteroidFlight";
import { DEFAULT_PRACTICE_BRIEF, PRACTICE_DENSITIES, PRACTICE_LABELS, PRACTICE_LAYOUTS,
  parseAsteroidPracticeText, reviewAsteroidPracticeBrief } from "../spatial/asteroidPracticeBrief";
import { createAsteroidFlightInput, FLIGHT_CONTROLS } from "../spatial/asteroidFlightInput";

export default function LocalAsteroidPreview() {
  const [state, setState] = useState(startAsteroidFlight);
  const [playing, setPlaying] = useState(false);
  const [draftDensity, setDraftDensity] = useState<string>(DEFAULT_PRACTICE_BRIEF.density);
  const [draftLayout, setDraftLayout] = useState(DEFAULT_PRACTICE_BRIEF.layout);
  const [briefText, setBriefText] = useState("");
  const [briefNotice, setBriefNotice] = useState("");
  const reviewed = reviewAsteroidPracticeBrief(draftDensity, draftLayout);
  const changed = Boolean(reviewed && (reviewed.density !== state.scenario.density || reviewed.layout !== state.scenario.layout));
  const active = playing && !state.crashed;
  const [input] = useState(createAsteroidFlightInput);
  const board = useRef<HTMLDivElement>(null);
  function pause() { input.clear(); setPlaying(false); }
  useEffect(() => {
    const hide = () => { if (document.visibilityState !== "visible") pause(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("blur", pause);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("blur", pause);
      input.clear();
    };
  }, []);
  useEffect(() => {
    if (!playing || state.crashed) return;
    const timer = window.setInterval(() => {
      if (document.hidden || !board.current?.contains(document.activeElement)) return;
      const snapshot = input.read();
      setState(previous => asteroidFlightStep(previous, snapshot));
    }, FLIGHT_STEP_MS);
    return () => window.clearInterval(timer);
  }, [playing, state.crashed]);
  function handleKey(event: KeyboardEvent, down: boolean) {
    if (active && input.key(event.code, down)) event.preventDefault();
  }
  function holdPointer(event: PointerEvent<HTMLButtonElement>, control: typeof FLIGHT_CONTROLS[number][0]) {
    if (!active || event.button !== 0 || document.hidden) return;
    event.preventDefault();
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { return; }
    board.current?.focus();
    input.hold(event.pointerId, control);
  }
  function releasePointer(event: PointerEvent<HTMLButtonElement>) {
    input.release(event.pointerId);
  }
  function stageBriefText() {
    if (active) return;
    const parsed = parseAsteroidPracticeText(briefText);
    if (!parsed) {
      setBriefNotice('Metin yorumlanamadı. “Sakin alıştırma, düzen 7” gibi bir yoğunluk ve 1–16 arasında bir düzen yaz.');
      return;
    }
    setDraftDensity(parsed.density);
    setDraftLayout(parsed.layout);
    setBriefNotice("Seçimler taslağa aktarıldı. Aşağıda kontrol et; etkin alıştırma henüz değişmedi.");
  }
  function applyBrief() {
    if (!reviewed || !changed || active) return;
    pause();
    setState(startAsteroidFlight(reviewed));
    setBriefNotice("");
  }
  function run(reset: boolean) {
    input.clear();
    if (reset) setState(startAsteroidFlight(state.scenario));
    board.current?.focus();
    setPlaying(true);
  }
  return <section className="astral-card" aria-label="Yerel oyun önizlemesi">
    <h3>Asteroitlerden Kaçış</h3>
    <p>Tek oyunculu yerel asteroit alıştırması. Yön tuşlarını veya ekrandaki yön düğmelerini basılı tut. Hızlanmak için Space veya Hızlan düğmesini kullan.</p>
    <fieldset disabled={active} aria-describedby="asteroid-practice-scope" className="space-y-2">
      <legend>Alıştırma taslağı</legend>
      <p id="asteroid-practice-scope">Yalnızca bu oturum için hazır oyun ayarları. Uygulamak mevcut koşuyu sıfırlar, oyunu başlatmaz.</p>
      <label className="block">Alıştırmayı Türkçe tarif et
        <input type="text" maxLength={72} value={briefText} aria-describedby="asteroid-practice-example"
          onChange={event => { setBriefText(event.target.value); setBriefNotice(""); }}
          className="astral-pill ml-2" placeholder="Sakin alıştırma, düzen 7" />
      </label>
      <p id="asteroid-practice-example">Sakin, normal veya yoğun yazıp bir düzen numarası seç. Örnek: Yoğun düzen 12.</p>
      <button type="button" className="astral-pill" disabled={active || !briefText.trim()} onClick={stageBriefText}>
        Metni taslağa aktar
      </button>
      {briefNotice && <p role="status">{briefNotice}</p>}
      <label className="block">Yoğunluk
        <select value={draftDensity} onChange={event => { setDraftDensity(event.target.value); setBriefNotice(""); }} className="astral-pill ml-2">
          {PRACTICE_DENSITIES.map(density => <option key={density} value={density}>{PRACTICE_LABELS[density]}</option>)}
        </select>
      </label>
      <label className="block">Düzen
        <select value={draftLayout} onChange={event => { setDraftLayout(Number(event.target.value)); setBriefNotice(""); }} className="astral-pill ml-2">
          {PRACTICE_LAYOUTS.map(layout => <option key={layout} value={layout}>{layout}</option>)}
        </select>
      </label>
      {reviewed && <p>Taslak: {PRACTICE_LABELS[reviewed.density]} · düzen {reviewed.layout}</p>}
      <button type="button" className="astral-pill" disabled={!changed || active} onClick={applyBrief}>Taslağı uygula</button>
    </fieldset>
    <p>Etkin alıştırma: {PRACTICE_LABELS[state.scenario.density]} · düzen {state.scenario.layout}</p>
    <div ref={board} tabIndex={0} aria-label="Oyun alanı"
      onKeyDown={event => handleKey(event, true)} onKeyUp={event => handleKey(event, false)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) pause(); }}
      style={{ maxWidth: 640, border: "1px solid #51cdd9", borderRadius: 8, overflow: "hidden" }}>
      <svg viewBox="0 0 320 180" aria-hidden="true" style={{ display: "block", width: "100%", background: "#09152a" }}>
        {state.rocks.map(rock => <circle key={rock.id} cx={rock.x} cy={rock.y} r={rock.radius} fill="#bba9d5" />)}
        <path d="M 0 -7 L 7 6 L 0 3 L -7 6 Z" fill={state.crashed ? "#ff8c8c" : "#7ffbff"}
          transform={"translate(" + state.x + " " + state.y + ")"} />
      </svg>
      <div role="group" aria-label="Dokunmatik uçuş kontrolleri" className="astral-chips">
        {FLIGHT_CONTROLS.map(([control, label, glyph]) => <button key={control} type="button" className="astral-pill"
          aria-label={label} disabled={!active} style={{ touchAction: "none", minWidth: 44, minHeight: 44 }}
          onPointerDown={event => holdPointer(event, control)} onPointerUp={releasePointer}
          onPointerCancel={releasePointer} onLostPointerCapture={releasePointer}>{glyph}</button>)}
      </div>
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
