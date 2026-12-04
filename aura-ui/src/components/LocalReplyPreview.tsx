import { useState } from "react";
import { buildDemoReply, DEMO_MESSAGES, DEMO_REPLY_MODES, getDemoMessage, MAX_REPLY_LENGTH } from "../mail/localReplyPreview";

export default function LocalReplyPreview() {
  const [selected, setSelected] = useState<string>(DEMO_MESSAGES[0].id);
  const [mode, setMode] = useState<string>(DEMO_REPLY_MODES[0].id);
  const [draft, setDraft] = useState<ReturnType<typeof buildDemoReply> | null>(null);
  const message = getDemoMessage(selected);
  return <section aria-label="Örnek e-posta yanıtı" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Örnek e-posta yanıtı</h3>
    <p className="text-sm text-slate-400">
      Yerel demo: Yalnızca kurgusal iletiler kullanılır. Gelen kutusu açılmaz, taslak kaydedilmez ve hiçbir ileti gönderilmez.
    </p>
    <label className="block text-sm">Örnek ileti
      <select className="ml-2" value={selected} onChange={event => {
        setSelected(event.currentTarget.value); setDraft(null);
      }}>
        {DEMO_MESSAGES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    <details className="text-sm">
      <summary>Örnek iletinin tamamı</summary>
      <ol className="mt-1 list-decimal pl-5">
        {message.lines.map((line, index) => <li key={index}>{line}</li>)}
      </ol>
    </details>
    <div className="text-sm">
      <p className="font-medium">İletinin özeti</p>
      <ul className="list-disc pl-5">
        {message.highlights.map(item => <li key={item.line}>{item.label}: {item.text} (satır {item.line})</li>)}
      </ul>
    </div>
    <label className="block text-sm">Taslak için yanıt biçimi
      <select className="ml-2" value={mode} onChange={event => { setMode(event.currentTarget.value); setDraft(null); }}>
        {DEMO_REPLY_MODES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    <button className="astral-pill" type="button" onClick={() => setDraft(buildDemoReply(selected, mode))}>Taslağı önizle</button>
    {draft && <div className="space-y-2 border-t border-cyan-900 pt-2">
      <p role="status" className="text-sm">Önizleme · Gönderilmedi</p>
      <p className="text-sm">Konu: {draft.subject}</p>
      <label className="block text-sm">Yanıt metni
        <textarea className="mt-1 block w-full" rows={5} value={draft.body} maxLength={MAX_REPLY_LENGTH}
          onChange={event => setDraft({ ...draft, body: event.currentTarget.value.slice(0, MAX_REPLY_LENGTH) })} />
      </label>
      <button className="astral-pill" type="button" onClick={() => setDraft(null)}>Taslağı temizle</button>
    </div>}
  </section>;
}
