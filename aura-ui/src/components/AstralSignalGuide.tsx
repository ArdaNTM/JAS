import type { Ref } from "react";
import { astralSignalPaths, astralSignals, type AstralSignalMode } from "./astralSignals";

export default function AstralSignalGuide({ current, detail, onBack, backRef }: {
  current: AstralSignalMode;
  detail?: string;
  onBack: () => void;
  backRef: Ref<HTMLButtonElement>;
}) {
  return <section className="crest-guide" aria-label="Amblem durumları">
    <div className="crest-guide-heading">
      <h2>Amblem durumları</h2>
      <button ref={backRef} type="button" className="astral-pill" onClick={onBack}>Kısayollara dön</button>
    </div>
    {detail && <p className="crest-guide-note">{detail}</p>}
    <dl>
      {Object.entries(astralSignals).map(([mode, signal]) => (
        <div key={mode} className="crest-guide-entry" data-current={current === mode}>
          <dt>
            <svg viewBox="72 122 16 16" aria-hidden="true" focusable="false"><path d={astralSignalPaths[signal.mark]} /></svg>
            {signal.label}
            {current === mode && <span className="crest-current-tag">Şu an</span>}
          </dt>
          <dd>{signal.description}</dd>
        </div>
      ))}
    </dl>
  </section>;
}
