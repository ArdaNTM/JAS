import { useRef, useState } from "react";
import type { quarantineEvidence } from "./quarantineEvidence";
import { compareQuarantineEvidence, MAX_EVIDENCE_BYTES } from "./quarantineEvidenceComparison";

export default function QuarantineEvidenceComparison({ current }: {
  current: ReturnType<typeof quarantineEvidence>["drafts"];
}) {
  const operation = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof compareQuarantineEvidence>>();
  async function compare() {
    if (!file || busy) return;
    const id = ++operation.current;
    setBusy(true);
    setResult(undefined);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      try {
        if (id === operation.current) setResult(compareQuarantineEvidence(bytes, current));
      } finally { bytes.fill(0); }
    } catch {
      if (id === operation.current) setResult(null);
    } finally {
      if (id === operation.current) { setBusy(false); setFile(null); }
    }
  }
  return <details onToggle={event => {
    if (!event.currentTarget.open) {
      ++operation.current; setFile(null); setResult(undefined); setBusy(false);
    }
  }}>
    <summary>Yerel inceleme özetini karşılaştır</summary>
    <p>En fazla 8 KiB. Yalnızca özet ve önerilen test sayısı karşılaştırılır. Eşleşme imza, onay veya test sonucu değildir.</p>
    <label className="block">Daha önce indirdiğin JSON özeti <input type="file" accept=".json,application/json"
      onChange={event => {
        ++operation.current; setBusy(false); setResult(undefined);
        const selected = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!selected || selected.size < 1 || selected.size > MAX_EVIDENCE_BYTES) {
          setFile(null);
          if (selected) setResult(null);
          return;
        }
        setFile(selected);
      }} /></label>
    {file && <p>Dosya seçildi ({file.size} bayt).</p>}
    <button className="astral-pill" type="button" disabled={!file || busy} onClick={() => void compare()}>
      {busy ? "Karşılaştırılıyor…" : "Özeti yerelde karşılaştır"}
    </button>
    {result === null && <p role="status">Bu dosya geçerli bir imzasız inceleme özeti değil.</p>}
    {result && <p role="status">Eşleşen: {result.matched} · Yalnız dosyada: {result.fileOnly} · Yalnız panelde: {result.panelOnly}</p>}
  </details>;
}
