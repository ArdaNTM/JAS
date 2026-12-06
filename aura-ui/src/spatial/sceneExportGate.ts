export type SceneExportTicket = Readonly<{ scene: string }>;
/** A prepared artifact cannot survive replacing or closing its committed scene. */
export function createSceneExportGate() {
  let scene: string | null = null;
  let job: { ticket: SceneExportTicket; ready: boolean } | null = null;
  return {
    select(next: string | null) {
      if (scene === next) return;
      scene = next; job = null;
    },
    begin(selected: string): SceneExportTicket | null {
      if (scene !== selected || (job && !job.ready)) return null;
      const ticket = { scene: selected };
      job = { ticket, ready: false };
      return ticket;
    },
    preparing: (ticket: SceneExportTicket) => job?.ticket === ticket && !job.ready,
    ready(ticket: SceneExportTicket): boolean {
      if (job?.ticket !== ticket || job.ready) return false;
      job.ready = true;
      return true;
    },
    take(ticket: SceneExportTicket): boolean {
      if (job?.ticket !== ticket || !job.ready) return false;
      job = null;
      return true;
    },
    fail(ticket: SceneExportTicket): boolean {
      if (job?.ticket !== ticket) return false;
      job = null;
      return true;
    },
  };
}
