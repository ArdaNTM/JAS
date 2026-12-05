import { useState } from "react";
import { localCitationLabel } from "../documents/localCitationLabel";

export default function LocalCitationCopy({ sourceId, name, citation }: {
  sourceId: number;
  name: string;
  citation: string;
}) {
  const identity = localCitationLabel({ sourceId, name, citation });
  const [notice, setNotice] = useState<{ identity: string; text: string } | null>(null);

  async function copyIdentity() {
    if (!identity) return;
    try {
      await navigator.clipboard.writeText(identity);
      setNotice({ identity, text: "Kaynak bilgisi panoya kopyalandı; alıntı eklenmedi." });
    } catch {
      setNotice({ identity, text: "Panoya erişilemedi. Görünen kaynak bilgisini elle seçebilirsin." });
    }
  }

  return identity && <div className="space-y-1">
    <button className="astral-pill" type="button" onClick={() => void copyIdentity()}>
      Kaynak bilgisini kopyala (alıntısız)
    </button>
    {notice?.identity === identity && <p role="status" className="text-xs text-slate-400">{notice.text}</p>}
  </div>;
}
