import { useState } from "react";
import { REPLAY_TEXT_LIMIT, speechReplaySegments } from "../voice/speechReplaySegments";

export default function SpeechReplaySegments({ raw, disabled, onPlay }: {
  raw: string; disabled: boolean; onPlay: (index: number) => void;
}) {
  const segments = speechReplaySegments(raw);
  const [picked, setPicked] = useState<number | null>(null);
  const selected = picked === null ? undefined : segments[picked];
  if (segments.length < 2) return null;
  return <details className="w-full">
    <summary className="astral-status cursor-pointer">Yanıtın bir bölümünü dinle</summary>
    {raw.length > REPLAY_TEXT_LIMIT && <p className="text-xs">İlk 6000 karakterden hazırlanan bölümler gösterilir.</p>}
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
      onClick={() => { if (!disabled && picked !== null && selected) onPlay(picked); }}>Seçilen bölümü seslendir</button>
  </details>;
}
