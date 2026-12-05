import { useState } from "react";
import { localCitationContext } from "../documents/localCitationContext";
import type { LocalSource } from "../documents/localDocumentComparison";

export default function LocalCitationContext({ sources, sourceId, number }: {
  sources: readonly LocalSource[];
  sourceId: number;
  number: number;
}) {
  const [open, setOpen] = useState(false);
  const context = open ? localCitationContext(sources, sourceId, number) : null;
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-xs text-cyan-300">Bu kaynağın bağlamını göster</summary>
    {context && <div className="mt-2 space-y-2 border-l border-cyan-900 pl-2">
      <p className="break-all text-xs text-slate-400">
        Kaynak #{sourceId}: {context.name}. Gösterilen komşular aynı belgenin dizin sırasındandır.
        {context.limited && " Belgenin tümü dizine alınmadı."}
      </p>
      <ol className="space-y-2">{context.rows.map(row => <li key={row.number}>
        <span className="text-xs text-cyan-300">{row.citation}{row.matched ? " (eşleşen girdi)" : ""}</span>
        <pre className="whitespace-pre-wrap break-words text-xs">{row.text || "(boş girdi)"}{row.shortened ? " …" : ""}</pre>
      </li>)}</ol>
    </div>}
  </details>;
}
