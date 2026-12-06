import { useState } from "react";
import { REPLAY_TEXT_LIMIT, speechReplaySegments, type ReplaySectionScope } from "../voice/speechReplaySegments";

export default function SpeechReplaySegments({ raw, disabled, onPlay }: {
  raw: string; disabled: boolean; onPlay: (index: number, scope: ReplaySectionScope) => void;
}) {
  const segments = speechReplaySegments(raw);
  const [picked, setPicked] = useState<number | null>(null);
  const selected = picked === null ? undefined : segments[picked];
  if (segments.length < 2) return null;
  return <details className="w-full">
    <summary className="astral-status cursor-pointer">Yanıtın bölümlerini dinle</summary>
    {raw.length > REPLAY_TEXT_LIMIT && <p className="text-xs">Yalnızca ilk 6000 karakterden hazırlanan bölümler dinlenebilir.</p>}
    <label className="block text-xs">Seslendirilecek bölüm
      <select className="astral-pill ml-2" value={selected ? String(picked) : ""}
        disabled={disabled}
        onChange={event => setPicked(event.currentTarget.value === "" ? null : Number(event.currentTarget.value))}>
        <option value="">Bölüm seç</option>
        {segments.map((_, index) => <option value={index} key={index}>Bölüm {index + 1} / {segments.length}</option>)}
      </select>
    </label>
    {selected && <p className="my-2 text-xs break-words">{selected}</p>}
    <button className="astral-pill" type="button" disabled={disabled || picked === null || !selected}
      onClick={() => { if (!disabled && picked !== null && selected) onPlay(picked, "one"); }}>Seçilen bölümü seslendir</button>
    <button className="astral-pill ml-2" type="button" disabled={disabled || picked === null || !selected || picked >= segments.length - 1}
      onClick={() => { if (!disabled && picked !== null && selected && picked < segments.length - 1) onPlay(picked, "remaining"); }}>Seçilen bölümden itibaren dinle</button>
  </details>;
}
