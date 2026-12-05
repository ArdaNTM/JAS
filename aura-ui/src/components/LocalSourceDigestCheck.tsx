import { useRef, useState } from "react";
import LocalQuarantineHandoff from "./LocalQuarantineHandoff";
import { compareLocalSourceDigest, MAX_SOURCE_BYTES } from "./localSourceDigest";
import { quarantineReviewStages, type SourceComparison } from "./quarantineReviewStages";

export default function LocalSourceDigestCheck({ expected, proposedTests }: { expected: string; proposedTests: number }) {
  const operation = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [comparison, setComparison] = useState<SourceComparison>("not-checked");
  const [notice, setNotice] = useState("");
  const busy = comparison === "checking";
  async function check() {
    if (!file || busy) return;
    if (!globalThis.crypto?.subtle) {
      setComparison("unavailable");
      setNotice("Yerel SHA-256 bu tarayıcı bağlamında kullanılamıyor.");
      return;
    }
    const current = ++operation.current;
    setComparison("checking");
    setNotice("");
    try {
      const match = await compareLocalSourceDigest(file, expected, globalThis.crypto.subtle);
      if (current === operation.current) {
        setComparison(match);
      }
    } catch {
      if (current === operation.current) {
        setComparison("unavailable");
        setNotice("Dosya okunamadı veya özeti hesaplanamadı.");
      }
    } finally {
      if (current === operation.current) setFile(null);
    }
  }
  const stages = quarantineReviewStages(comparison, proposedTests);
  return <section aria-label="Karantina inceleme aşamaları" className="mt-2 space-y-2 text-slate-400">
    <ol className="list-decimal space-y-1 pl-5">
      {stages.map(stage => <li key={stage.id}>
        <strong className="text-slate-300">{stage.label}:</strong>{" "}
        {stage.id === "source" ? <span role="status">{stage.detail}</span> : stage.detail}
      </li>)}
    </ol>
    <details onToggle={event => {
      if (!event.currentTarget.open) {
        ++operation.current; setFile(null); setComparison("not-checked"); setNotice("");
      }
    }}>
      <summary>Elindeki kaynak dosyanın özetini karşılaştır</summary>
      <p>Yalnızca seçilen dosyanın baytları yerelde okunur (en fazla 16 MiB); dosya önizlenmez, çalıştırılmaz veya gönderilmez. Karantinadaki sarılmış adayın tam dosyası gerekir; özgün depo kopyası farklı olabilir. Eşleşme onay, imza, kaynak güvenliği veya test sonucu değildir.</p>
      <label className="block">Karşılaştırılacak yerel dosya <input type="file" onChange={event => {
        ++operation.current; setComparison("not-checked"); setNotice("");
        const selected = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!selected || selected.size < 1 || selected.size > MAX_SOURCE_BYTES) {
          setFile(null);
          if (selected) setNotice("Boş olmayan, en fazla 16 MiB bir dosya seç.");
          return;
        }
        setFile(selected);
      }} /></label>
      {file && <p role="status">Dosya seçildi ({file.size} bayt).</p>}
      <button className="astral-pill" type="button" disabled={!file || busy} onClick={() => void check()}>
        {busy ? "Karşılaştırılıyor…" : "Özeti yerelde karşılaştır"}
      </button>
      {notice && <p role="status">{notice}</p>}
    </details>
    {!busy && <LocalQuarantineHandoff key={comparison} expected={expected} comparison={comparison} proposedTests={proposedTests} />}
  </section>;
}
