import { useId, useRef, type KeyboardEvent, type Ref } from "react";
import { astralSignals, type AstralSignalMode } from "./astralSignals";
import AstralSignalMark from "./AstralSignalMark";
import { astralGuideRevealEntry, astralGuideScrollForKey } from "./astralGuideReading";

function readingPane(reader: HTMLDivElement) {
  const panel = reader.closest<HTMLDivElement>(".crest-links");
  const window = reader.ownerDocument.defaultView;
  if (!panel || !window) return null;
  return { panel, geometry: {
    scrollTop: panel.scrollTop, contentHeight: panel.scrollHeight, viewportHeight: panel.clientHeight,
    inset: Number.parseFloat(window.getComputedStyle(panel).scrollPaddingBlockStart) || 0,
    lineHeight: Number.parseFloat(window.getComputedStyle(reader).lineHeight),
  } };
}

export default function AstralSignalGuide({ current, detail, onBack, backRef }: {
  current: AstralSignalMode;
  detail?: string;
  onBack: () => void;
  backRef: Ref<HTMLButtonElement>;
}) {
  const instructions = useId();
  const entered = useRef(false);

  function readCurrent(reader: HTMLDivElement) {
    if (entered.current) return;
    entered.current = true;
    const pane = readingPane(reader);
    const entry = reader.querySelector("[data-current=true]");
    if (!pane || !entry) return;
    const card = entry.getBoundingClientRect();
    pane.panel.scrollTop = astralGuideRevealEntry(pane.geometry, pane.panel.getBoundingClientRect().top, card.top, card.bottom);
  }

  function scrollGuide(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
    const pane = readingPane(event.currentTarget);
    if (!pane) return;
    const next = astralGuideScrollForKey(event.key, pane.geometry);
    if (next === null) return;
    event.preventDefault();
    pane.panel.scrollTop = next;
  }

  return <section className="crest-guide" aria-label="Amblem durumları">
    <div className="crest-guide-heading">
      <button ref={backRef} type="button" className="astral-pill crest-guide-back"
        aria-label="Geri: Kısayollara dön" onClick={onBack}>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M7 3.5 2.5 8 7 12.5M3 8h10.5" /></svg>
        <span className="crest-guide-back-label">Geri</span>
      </button>
      <h2>Amblem durumları</h2>
    </div>
    <p id={instructions} className="crest-activation-description">Açıklamaları yukarı ve aşağı oklarla okuyabilirsin. Escape kısayollara döner.</p>
    <div className="crest-guide-reader" role="region" aria-label="Durum açıklamaları" aria-describedby={instructions}
      tabIndex={0} onFocus={event => { if (event.currentTarget.matches(":focus-visible")) readCurrent(event.currentTarget); }} onKeyDown={scrollGuide}>
      {detail && <p className="crest-guide-note">{detail}</p>}
      <dl>
        {Object.entries(astralSignals).map(([mode, signal]) => (
          <div key={mode} className="crest-guide-entry" data-current={current === mode} aria-current={current === mode || undefined}>
            <dt>
              <AstralSignalMark mode={mode as AstralSignalMode} />
              {signal.label}
              {current === mode && <span className="crest-current-tag">Şu an</span>}
            </dt>
            <dd>{signal.description}</dd>
          </div>
        ))}
      </dl>
    </div>
  </section>;
}
