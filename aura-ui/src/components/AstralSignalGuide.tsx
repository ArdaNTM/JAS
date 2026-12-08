import type { Ref } from "react";
import { astralSignals, type AstralSignalMode } from "./astralSignals";
import AstralSignalMark from "./AstralSignalMark";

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
            <AstralSignalMark mode={mode as AstralSignalMode} />
            {signal.label}
            {current === mode && <span className="crest-current-tag">Şu an</span>}
          </dt>
          <dd>{signal.description}</dd>
        </div>
      ))}
    </dl>
  </section>;
}
