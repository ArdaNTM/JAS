import { taskEventLabel, type TaskEvent } from "../spatial/taskEventProjection";

export function TaskEventTimeline({ taskId, events, connected, reconnecting }: {
  taskId: string | null; events: TaskEvent[]; connected: boolean; reconnecting: boolean;
}) {
  const recent = taskId ? events.filter(event => event.task_id === taskId).slice(-8).reverse() : [];
  return <section aria-label="Görev olayları">
    <h4>Görev olayları</h4>
    <p role="status">{!taskId ? "İzlenen görev yok."
      : connected ? "Olay bağlantısı açık."
      : reconnecting ? "Olay bağlantısı yeniden kuruluyor." : "Olay bağlantısı bekleniyor."}</p>
    {recent.length > 0 ? <ol>{recent.map(event =>
      <li key={event.id}>{taskEventLabel(event)}</li>)}</ol>
      : taskId && <p>Bu görev için henüz olay alınmadı.</p>}
    <p>Burada yalnızca seçili görevin yürütme olayları görünür. Olaylar tek başına görev sonucu veya izin kanıtı değildir.</p>
  </section>;
}
