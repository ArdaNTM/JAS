import { useMemo, useState } from "react";
import { REPLAY_REPLY_LIMIT, speechReplaySegments, type ReplaySectionScope } from "../voice/speechReplaySegments";

export default function SpeechReplaySegments({ raw, disabled, onPlay }: {
  raw: string; disabled: boolean; onPlay: (index: number, scope: ReplaySectionScope) => void;
}) {
  const segments = useMemo(() => speechReplaySegments(raw), [raw]);
  const [picked, setPicked] = useState<{ raw: string; index: number } | null>(null);
  const index = picked?.raw === raw ? picked.index : null;
  const selected = index === null ? undefined : segments[index];
  if (segments.length < 2) return null;
  return <details className="w-full">
    <summary className="astral-status cursor-pointer">Yanıtın bölümlerini dinle</summary>
    {raw.length > REPLAY_REPLY_LIMIT && <p className="text-xs">Bu yanıt çok uzun. Yalnızca ilk 24.000 karakterden bölüm hazırlanır.</p>}
    <p className="text-xs">Tek seferde en fazla 6.000 karakter okunur. Daha sonraki bir bölümü buradan seçebilirsin.</p>
    <label className="block text-xs">Seslendirilecek bölüm
      <select className="astral-pill ml-2" value={selected ? String(index) : ""}
        disabled={disabled}
        onChange={event => {
          const value = event.currentTarget.value;
          const next = Number(value);
          setPicked(!disabled && /^\d+$/.test(value) && Number.isInteger(next) && segments[next]
            ? { raw, index: next } : null);
        }}>
        <option value="">Bölüm seç</option>
        {segments.map((_, part) => <option value={part} key={part}>Bölüm {part + 1} / {segments.length}</option>)}
      </select>
    </label>
    {selected && <p className="my-2 text-xs break-words">{selected}</p>}
    <button className="astral-pill" type="button" disabled={disabled || index === null || !selected}
      onClick={() => { if (!disabled && index !== null && selected) onPlay(index, "one"); }}>Seçilen bölümü seslendir</button>
    <button className="astral-pill ml-2" type="button" disabled={disabled || index === null || !selected || index >= segments.length - 1}
      onClick={() => { if (!disabled && index !== null && selected && index < segments.length - 1) onPlay(index, "remaining"); }}>Seçilen bölümden itibaren dinle</button>
  </details>;
}
