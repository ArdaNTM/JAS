import { useEffect, useRef, useState } from "react";
import { canReviewLocalEmail, reviewSelectedEmailFile } from "../api/client";
import { buildLocalReplyDraft, DEMO_REPLY_MODES, MAX_REPLY_LENGTH } from "../mail/localReplyPreview";

export default function LocalMailReview() {
  const [picked, setPicked] = useState<File | null>(null);
  const [review, setReview] = useState<Awaited<ReturnType<typeof reviewSelectedEmailFile>> | null>(null);
  const [draft, setDraft] = useState<ReturnType<typeof buildLocalReplyDraft> | null>(null);
  const [mode, setMode] = useState<string>(DEMO_REPLY_MODES[0].id);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);

  function select(file: File | null) {
    request.current?.abort();
    request.current = null;
    setPicked(file);
    setReview(null);
    setDraft(null);
    setError("");
    setBusy(false);
  }

  async function reviewFile() {
    if (!picked || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setReview(null);
    setDraft(null);
    try {
      const result = await reviewSelectedEmailFile(picked, AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]));
      if (request.current === controller) { setReview(result); setPicked(null); }
    } catch (reason) {
      if (request.current === controller) setError(reason instanceof Error ? reason.message : "E-posta okunamadı.");
    } finally {
      if (request.current === controller) { setBusy(false); request.current = null; }
    }
  }

  return <section aria-label="Yerel e-posta dosyası incelemesi" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Yerel e-posta incelemesi</h3>
    <p className="text-sm text-slate-400">
      Hesap bağlamadan bir .eml dosyası aç. Yalnızca seçtiğin dosyayı bu cihazda AURA Core okur.
      HTML ve ekler açılmaz; sonuç kaydedilmez ve yanıt gönderilmez.
    </p>
    {!canReviewLocalEmail() ? <p>Bu özellik yalnızca aynı cihazdaki yerel AURA oturumunda kullanılabilir.</p> : <>
      <label className="block text-sm">E-posta dosyası (.eml, en fazla 128 KiB)
        <input type="file" accept=".eml,message/rfc822" className="ml-2" onChange={event => {
          select(event.currentTarget.files?.[0] ?? null);
          event.currentTarget.value = "";
        }} />
      </label>
      {picked && <p className="break-all text-sm">Seçili dosya: <bdi>{picked.name.slice(0, 120)}</bdi></p>}
      {picked && <button type="button" className="astral-pill" disabled={busy}
        onClick={() => void reviewFile()}>{busy ? "Yerelde okunuyor…" : "Seçili e-postayı yerelde incele"}</button>}
      {(picked || review) && <button type="button" className="astral-pill" onClick={() => select(null)}>
        {busy ? "İptal et ve temizle" : "E-postayı ve taslağı temizle"}
      </button>}
      {error && <p role="alert" className="text-amber-300">{error}</p>}
      {review && <div className="space-y-2 border-t border-cyan-900 pt-2">
        <p className="break-all">Konu: <bdi>{review.subject || "(konu yok)"}</bdi></p>
        <p className="text-sm">Öne çıkan alıntılar · Düz metin gövdesinden, otomatik yorum değil.</p>
        {review.lines.length ? <ul className="space-y-1 text-sm">
          {review.lines.map(line => <li key={line.line} className="break-all"><bdi>{line.text}</bdi> · Gövde satırı {line.line}</li>)}
        </ul> : <p>{review.has_plain_text ? "Alıntılanacak satır bulunamadı." : "Okunabilir düz metin gövdesi yok."}</p>}
        {(review.html_omitted || review.attachments_omitted) && <p>HTML veya ek içeriği atlandı.</p>}
        <label className="block text-sm">Yanıt biçimi
          <select className="ml-2" value={mode} onChange={event => { setMode(event.currentTarget.value); setDraft(null); }}>
            {DEMO_REPLY_MODES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <button type="button" className="astral-pill" onClick={() => setDraft(buildLocalReplyDraft(review.subject, mode))}>
          {draft ? "Örnek metne dön" : "Yanıt taslağı oluştur"}
        </button>
        {draft && <div className="space-y-2">
          <p role="status">Taslak · Alıcı atanmadı, gönderilmedi.</p>
          <label className="block text-sm">Taslak konusu
            <input className="mt-1 block w-full" value={draft.subject} maxLength={305}
              onChange={event => setDraft({ ...draft, subject: event.currentTarget.value })} />
          </label>
          <label className="block text-sm">Yanıt metni
            <textarea className="mt-1 block w-full" rows={5} value={draft.body} maxLength={MAX_REPLY_LENGTH}
              onChange={event => setDraft({ ...draft, body: event.currentTarget.value })} />
          </label>
          <button type="button" className="astral-pill" onClick={() => setDraft(null)}>Yalnızca taslağı temizle</button>
        </div>}
      </div>}
    </>}
  </section>;
}
