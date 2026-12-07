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
    cancel(ticket: SceneExportTicket): boolean {
      if (job?.ticket !== ticket || job.ready) return false;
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


type SceneExportArtifact = Readonly<{ data: ArrayBuffer; mime: string }>;

/** Work already executing may finish, but no obsolete phase may start or publish afterward. */
export async function prepareSceneExport<Review>(
  gate: ReturnType<typeof createSceneExportGate>,
  ticket: SceneExportTicket,
  loadEncoder: () => Promise<() => Promise<SceneExportArtifact>>,
  loadReviewer: (() => Promise<(data: ArrayBuffer) => Review>) | undefined,
  publish: (artifact: SceneExportArtifact, review?: Review) => void,
  fail: () => void,
) {
  try {
    if (!gate.preparing(ticket)) return;
    const encode = await loadEncoder();
    if (!gate.preparing(ticket)) return;
    const artifact = await encode();
    if (!gate.preparing(ticket)) return;
    let review: Review | undefined;
    if (loadReviewer) {
      const analyze = await loadReviewer();
      if (!gate.preparing(ticket)) return;
      review = analyze(artifact.data);
    }
    if (gate.ready(ticket)) publish(artifact, review);
  } catch {
    if (gate.fail(ticket)) fail();
  }
}
