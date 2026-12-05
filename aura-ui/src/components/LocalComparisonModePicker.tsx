import { LOCAL_COMPARISON_MODES, type LocalComparisonMode } from "../documents/localDocumentComparison";

const labels: Record<LocalComparisonMode, string> = {
  phrase: "Tam ifade",
  allWords: "Tüm sözcükler aynı kaynak konumunda",
  ranked: "Sözcük eşleşmesine göre sırala",
};

export default function LocalComparisonModePicker({ mode, onMode }: {
  mode: LocalComparisonMode;
  onMode: (next: LocalComparisonMode) => void;
}) {
  return <div>
    <label className="block text-sm">Arama biçimi
      <select value={mode} aria-describedby="local-comparison-mode-help" className="ml-2 rounded border border-cyan-900 p-1"
        onChange={event => {
          const value = LOCAL_COMPARISON_MODES.find(option => option === event.currentTarget.value);
          if (value) onMode(value);
        }}>
        {LOCAL_COMPARISON_MODES.map(value => <option key={value} value={value}>{labels[value]}</option>)}
      </select>
    </label>
    <p id="local-comparison-mode-help" className="text-xs text-slate-400">
      {mode === "allWords"
        ? "Aranan sözcüklerin tamamı, sıraları farklı olsa da aynı satırda, paragrafta, sayfa metninde veya hücrede bulunmalı."
        : mode === "phrase" ? "İfade yazıldığı sırada ve bitişik aranır." : "Her sözcüğün aynı konumda bulunması gerekmez."}
    </p>
  </div>;
}
