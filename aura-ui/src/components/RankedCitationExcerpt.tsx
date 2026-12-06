import { Fragment } from "react";
import type { LocalWordSpan } from "../documents/localRankedRetrieval";

type Props = {
  text: string; leading: boolean; trailing: boolean;
  marks: readonly LocalWordSpan[]; visibleWords: number; hits: number;
};

export default function RankedCitationExcerpt({ text, leading, trailing, marks, visibleWords, hits }: Props) {
  let index = 0;
  const fragments = marks.map(({ start, end }) => {
    const before = text.slice(index, start);
    index = end;
    return <Fragment key={start}>{before}<mark>{text.slice(start, end)}</mark></Fragment>;
  });
  return <>
    <p className="text-xs text-slate-400">Alıntıda görünen arama sözcükleri: {visibleWords}/{hits}.
      {visibleWords < hits && " Diğer eşleşmeler aynı kaynak bölümünde, bu alıntının dışında."}</p>
    <pre className="whitespace-pre-wrap break-words text-xs">{leading ? "… " : ""}{fragments}{text.slice(index)}{trailing ? " …" : ""}</pre>
  </>;
}
