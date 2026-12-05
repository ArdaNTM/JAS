import { useRef, useState } from "react";
import { compareLocalSourceDigest, MAX_SOURCE_BYTES } from "./localSourceDigest";

export default function LocalSourceDigestCheck({ expected }: { expected: string }) {
  const operation = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  async function check() {
    if (!file || busy) return;
    if (!globalThis.crypto?.subtle) {
      setResult("Yerel SHA-256 bu tarayıcı bağlamında kullanılamıyor.");
      return;
    }
    const current = ++operation.current;
    setBusy(true);
    setResult("");
    try {
      const match = await compareLocalSourceDigest(file, expected, globalThis.crypto.subtle);
      if (current === operation.current) {
        setResult(match === "match" ? "Dosya özeti eşleşiyor." : "Dosya özeti eşleşmiyor.");
      }
    } catch {
      if (current === operation.current) setResult("Dosya okunamadı veya özeti hesaplanamadı.");
    } finally {
      if (current === operation.current) setBusy(false);
    }
  }
  return <details className="mt-2 text-slate-400" onToggle={event => {
    if (!event.currentTarget.open) {
      ++operation.current; setFile(null); setBusy(false); setResult("");
    }
  }}>
    <summary>Elindeki kaynak dosyanın özetini karşılaştır</summary>
    <p>Yalnızca seçilen dosyanın baytları yerelde okunur (en fazla 16 MiB); dosya önizlenmez, çalıştırılmaz veya gönderilmez. Karantinadaki sarılmış adayın tam dosyası gerekir; özgün depo kopyası farklı olabilir. Eşleşme onay, imza, kaynak güvenliği veya test sonucu değildir.</p>
    <label className="block">Karşılaştırılacak yerel dosya <input type="file" onChange={event => {
      ++operation.current; setBusy(false); setResult("");
      const selected = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!selected || selected.size < 1 || selected.size > MAX_SOURCE_BYTES) {
        setFile(null);
        if (selected) setResult("Boş olmayan, en fazla 16 MiB bir dosya seç.");
        return;
      }
      setFile(selected);
    }} /></label>
    {file && <p role="status">Dosya seçildi ({file.size} bayt).</p>}
    <button className="astral-pill" type="button" disabled={!file || busy} onClick={() => void check()}>
      {busy ? "Karşılaştırılıyor…" : "Özeti yerelde karşılaştır"}
    </button>
    {result && <p role="status">{result}</p>}
  </details>;
}
