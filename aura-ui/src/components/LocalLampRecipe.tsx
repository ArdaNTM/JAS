import { useState } from "react";
import { formatShadeWidth, type Lamp } from "./lampDesign";
import { lampRecipeText, MAX_LAMP_RECIPE_LENGTH, parseLampRecipe } from "./lampRecipe";

export default function LocalLampRecipe({ current, blocked, onApply }: {
  current: Lamp | null;
  blocked: boolean;
  onApply: (lamp: Lamp) => boolean;
}) {
  const [input, setInput] = useState("");
  const [review, setReview] = useState<Lamp | null>(null);
  const [error, setError] = useState(false);

  function preview() {
    if (blocked) return;
    const parsed = parseLampRecipe(input);
    setReview(parsed);
    setError(!parsed);
  }

  return <section aria-label="Yerel 3B lamba tasarımı aktarımı" className="space-y-2 rounded border border-cyan-900 p-2">
    <h3 className="font-semibold">Lamba tasarımını taşı</h3>
    <p>Bu metin yalnızca düzenlenebilir dekoratif lamba ayarlarını içerir. Sahne, geçmiş, yerel dosya veya kod aktarmaz.</p>
    {current && <label className="block">Açık lambanın kopyalanabilir tasarım metni
      <textarea className="block w-full rounded border border-cyan-900 bg-slate-950 p-2" rows={6}
        readOnly value={lampRecipeText(current)} />
    </label>}
    <label className="block">Lamba tasarım metnini yapıştır
      <textarea className="block w-full rounded border border-cyan-900 bg-slate-950 p-2" rows={4}
        value={input} maxLength={MAX_LAMP_RECIPE_LENGTH}
        onChange={event => { setInput(event.currentTarget.value); setReview(null); setError(false); }} />
    </label>
    <button className="astral-pill" type="button" onClick={preview} disabled={blocked || !input.trim()}>Tasarımı incele</button>
    {error && <p role="alert">Bu metin geçerli bir AURA dekoratif lamba tasarımı değil.</p>}
    {review && <section aria-label="İncelenen lamba ayarları">
      <dl>
        <dt>Renk / ölçek</dt><dd>{review.color} · %{review.scale}</dd>
        <dt>Abajur / gövde / taban</dt><dd>{[review.shadeWidth, review.stemHeight, review.baseWidth].map(formatShadeWidth).join(" / ")} model birimi</dd>
      </dl>
      <p>{current ? "Açık lambayı günceller. Değişikliği geri alabilirsin." : "Ayrı bir düzenlenebilir lamba sahnesi açar."}</p>
      <button className="astral-pill" type="button" disabled={blocked} onClick={() => {
        if (!blocked && onApply(review)) { setReview(null); setInput(""); }
      }}>İncelenen tasarımı aç</button>
    </section>}
  </section>;
}
