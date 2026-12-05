import { useEffect, useRef, useState } from "react";
import { confirmedPhotoNotes, localProductDraft, photoPalette, PRODUCT_DRAFT_LIMIT, PRODUCT_PHOTO_NOTES, reviewedProductText } from "../image/localProductDraft";

import { localProductPresentation } from "../image/localProductPresentation";

const fields = [["title", "Ürün adı"], ["details", "Doğruladığın ürün bilgileri"],
  ["condition", "Doğruladığın ürün durumu"]] as const;
const fieldClass = "block w-full rounded border border-cyan-900 bg-slate-950 p-2";

export function ConfirmedProductPhotoNotes({ notes, onRemove }: { notes: readonly string[]; onRemove?: (note: string) => void }) {
  if (!notes.length) return null;
  return <section aria-label="Elle doğrulanan fotoğraf gözlemleri">
    <h6 className="font-semibold">Fotoğraf gözlemleri (elle doğrulandı)</h6>
    <ul className="list-disc space-y-1 pl-5">
      {notes.map(note => <li key={note} className="break-words">
        <bdi>{note}</bdi>
        {onRemove && <button className="astral-pill ml-2" type="button" aria-label={`Gözlemi kaldır: ${note}`}
          onClick={() => onRemove(note)}>Kaldır</button>}
      </li>)}
    </ul>
  </section>;
}

export default function LocalProductDraft({ source }: { source: ImageData }) {
  const [palette, setPalette] = useState<string[] | null>(null);
  const [value, setValue] = useState({ title: "", details: "", condition: "" });
  const [notes, setNotes] = useState<string[]>([]);
  const [newNote, setNewNote] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmedNote = confirmedPhotoNotes([newNote])[0];
  const notePending = Boolean(newNote.trim());
  const canAddNote = !!confirmedNote && notes.length < PRODUCT_PHOTO_NOTES.count && !notes.includes(confirmedNote);
  const draft = localProductDraft(value, notes);
  const review = reviewedProductText(value);
  const [presenting, setPresenting] = useState(false);
  const [exportError, setExportError] = useState("");
  const photo = useRef<HTMLCanvasElement>(null);
  const visible = presenting && !!review.title;
  useEffect(() => {
    const canvas = photo.current;
    if (!canvas || !visible) return;
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext("2d")?.putImageData(source, 0, 0);
  }, [source, visible]);

  function confirmNote() {
    if (!canAddNote) return;
    setNotes(previous => previous.length < PRODUCT_PHOTO_NOTES.count && !previous.includes(confirmedNote)
      ? [...previous, confirmedNote] : previous);
    setNewNote("");
    inputRef.current?.focus();
  }

  function downloadPresentation() {
    if (!visible || notePending) return;
    setExportError("");
    try {
      // Encode the reviewed original from memory, not the source file or edited studio canvas.
      const canvas = document.createElement("canvas");
      canvas.width = source.width;
      canvas.height = source.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error();
      context.putImageData(source, 0, 0);
      const html = localProductPresentation(value, canvas.toDataURL("image/png"), notes);
      if (!html) throw new Error();
      const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      const link = document.createElement("a");
      link.download = "aura-urun-sunumu-taslagi.html";
      link.href = url;
      try { link.click(); } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch {
      setExportError("Sunum dosyası oluşturulamadı.");
    }
  }
  return <section aria-label="Fotoğraftan yerel ilan taslağı" className="space-y-3 rounded border border-cyan-900 p-3">
    <h4 className="font-semibold text-cyan-200">Fotoğraftan yerel ilan taslağı</h4>
    <p>Fotoğraf ve metin gönderilmez. Marka, fiyat veya kusur tahmin edilmez; yalnızca doğruladığın bilgileri yaz.</p>
    <button className="rounded border border-cyan-800 px-3 py-2 text-cyan-200" type="button"
      onClick={() => setPalette(photoPalette(source.data))}>Orijinal fotoğrafın renklerini çıkar</button>
    {palette && <div>
      <p>Fotoğraf renkleri; arka plan dahil, ürün rengi doğrulaması değildir.</p>
      {palette.length ? <ul aria-label="Fotoğraf renkleri" className="flex flex-wrap gap-3">
        {palette.map(color => <li key={color}><span aria-hidden="true" className="mr-1 inline-block h-4 w-4 rounded border border-slate-400 align-middle"
          style={{ backgroundColor: color }} />{color}</li>)}
      </ul> : <p role="status">Örneklenebilen opak renk bulunamadı.</p>}
    </div>}
    {fields.map(([key, label]) => <label key={key} className="block space-y-1">
      {label}
      {key === "title"
        ? <input className={fieldClass} value={value[key]} maxLength={PRODUCT_DRAFT_LIMIT[key]}
          onChange={event => setValue({ ...value, [key]: event.currentTarget.value })} />
        : <textarea className={fieldClass} value={value[key]} maxLength={PRODUCT_DRAFT_LIMIT[key]}
          onChange={event => setValue({ ...value, [key]: event.currentTarget.value })} />}
    </label>)}
    <fieldset className="space-y-2 rounded border border-cyan-900 p-2">
      <legend>Fotoğraf gözlemi ekle</legend>
      <p>Örneğin: “Sapın altında küçük bir çizik var.” Yalnız fotoğrafta bizzat doğruladığın gözlemleri ekle.</p>
      <label className="block">Yeni gözlem
        <input ref={inputRef} className={fieldClass} value={newNote} maxLength={PRODUCT_PHOTO_NOTES.length}
          onChange={event => setNewNote(event.currentTarget.value)} />
      </label>
      <button className="astral-pill" type="button" disabled={!canAddNote} onClick={confirmNote}>Doğrula ve taslağa ekle</button>
      {notePending && <button className="astral-pill ml-2" type="button" onClick={() => { setNewNote(""); inputRef.current?.focus(); }}>
        Eklenmeyen gözlemi temizle
      </button>}
      {notePending && <p>Eklenmeyen gözlem önizlemeye girmez. HTML indirmeden önce gözlemi ekle veya temizle.</p>}
      <p role="status">{notes.length}/{PRODUCT_PHOTO_NOTES.count} gözlem{notes.length >= PRODUCT_PHOTO_NOTES.count ? " · Sınır dolu" : ""}
        {confirmedNote && notes.includes(confirmedNote) ? " · Bu gözlem zaten eklendi" : ""}</p>
      <ConfirmedProductPhotoNotes notes={notes} onRemove={note => {
        setNotes(previous => previous.filter(value => value !== note));
        inputRef.current?.focus();
      }} />
    </fieldset>
    {draft && <label className="block">İlan metni önizlemesi (seçip kopyalayabilirsin)
      <textarea className={fieldClass} rows={5} value={draft} readOnly />
    </label>}
    {review.title && <button className="astral-pill" type="button" aria-expanded={visible}
      onClick={() => { setPresenting(!presenting); setExportError(""); }}>
      {visible ? "Sunum önizlemesini kapat" : "Ürün sunumunu önizle"}
    </button>}
    {visible && <section aria-label="Ürün sunumu önizlemesi" className="space-y-3 rounded border border-cyan-800 p-3">
      <p className="text-sm text-cyan-200">Ürün sunumu · İnceleme taslağı</p>
      <h5 className="break-words text-lg font-semibold">{review.title}</h5>
      <div className="grid gap-3 sm:grid-cols-2">
        <canvas ref={photo} aria-label="Seçilen orijinal fotoğraf" role="img"
          className="h-auto max-h-60 max-w-full rounded border border-cyan-950" />
        <div className="space-y-2 break-words">
          {review.details && <p><strong>Ürün bilgileri:</strong> {review.details}</p>}
          {review.condition && <p><strong>Ürün durumu:</strong> {review.condition}</p>}
          <ConfirmedProductPhotoNotes notes={notes} />
        </div>
      </div>
      <p className="text-sm">HTML dosyası orijinal fotoğrafı ve bu metni içerir. Çevrimdışı açabilir veya tarayıcıdan PDF olarak yazdırabilirsin.</p>
      <button className="astral-pill" type="button" disabled={notePending} onClick={downloadPresentation}>HTML taslağını indir</button>
      {exportError && <p role="alert">{exportError}</p>}
    </section>}
  </section>;
}
