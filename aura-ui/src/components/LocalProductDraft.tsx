import { useState } from "react";
import { localProductDraft, photoPalette, PRODUCT_DRAFT_LIMIT } from "../image/localProductDraft";

const fields = [["title", "Ürün adı"], ["details", "Doğruladığın ürün bilgileri"],
  ["condition", "Doğruladığın ürün durumu"]] as const;
const fieldClass = "block w-full rounded border border-cyan-900 bg-slate-950 p-2";

export default function LocalProductDraft({ source }: { source: ImageData }) {
  const [palette, setPalette] = useState<string[] | null>(null);
  const [value, setValue] = useState({ title: "", details: "", condition: "" });
  const draft = localProductDraft(value);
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
    {draft && <label className="block">İlan metni önizlemesi (seçip kopyalayabilirsin)
      <textarea className={fieldClass} rows={5} value={draft} readOnly />
    </label>}
  </section>;
}
