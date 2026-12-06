import { appendReviewedText, type ReviewedSelection } from "../voice/reviewTranscript";

export type VoiceSelectionDestination = "chat" | "task";

export default function VoiceSelectionHandoff({ selection, reviewed, chatDraft, taskDraft, blocked, onInsert }: {
  selection: ReviewedSelection | null; reviewed: string; chatDraft: string; taskDraft: string;
  blocked: boolean; onInsert: (destination: VoiceSelectionDestination, part: string) => void;
}) {
  const part = selection?.snapshot === reviewed ? selection.part : "";
  const fits = (current: string) => Boolean(part && appendReviewedText(current, part) !== null);
  const chatFits = fits(chatDraft), taskFits = fits(taskDraft);
  return <section aria-label="Ses metninden seçili bölüm" className="space-y-1">
    <p>{part ? "Yalnız seçtiğin bölüm eklenir. Ses metninin tamamı burada kalır."
      : "Metnin yalnız bir bölümünü kullanmak için yukarıdaki alanda o bölümü seç."}</p>
    {part && (!chatFits || !taskFits) && <p role="status">Seçili bölüm, yeterli yeri olmayan taslağa eklenemez.</p>}
    <div className="astral-chips">
      <button type="button" className="astral-pill" disabled={blocked || !chatFits}
        onClick={() => { if (!blocked && chatFits) onInsert("chat", part); }}>Seçili bölümü sohbete ekle</button>
      <button type="button" className="astral-pill" disabled={blocked || !taskFits}
        onClick={() => { if (!blocked && taskFits) onInsert("task", part); }}>Seçili bölümü görev taslağına ekle</button>
    </div>
  </section>;
}
