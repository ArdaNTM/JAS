import { readPhotoHeader } from "./offlinePhoto.ts";

type Ticket = Readonly<{ generation: number; revision: number }>;
const MAX_PNG_BYTES = 8 * 1024 * 1024;
const IEND = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];

/** Inspect only the bounded local encoder result, never the source file. */
export async function verifyPhotoPng(blob: Blob | null, width: number, height: number) {
  if (!blob || blob.type !== "image/png" || blob.size < 45 || blob.size > MAX_PNG_BYTES) return null;
  try {
    const [header, tail] = await Promise.all([blob.slice(0, 24).arrayBuffer(), blob.slice(-12).arrayBuffer()]);
    const meta = readPhotoHeader(new Uint8Array(header));
    const ending = new Uint8Array(tail);
    if (meta.mime !== "image/png" || meta.width !== width || meta.height !== height
        || !IEND.every((byte, i) => byte === ending[i])) return null;
    return blob;
  } catch { return null; }
}

/** At most one outstanding encode or one prepared save per mounted studio. */
export function createPhotoPngPreparation() {
  let current: Ticket | null = null;
  let ready = false;
  const invalidate = () => { current = null; ready = false; };
  const owns = (ticket: Ticket, generation: number, revision: number) =>
    ticket === current && ticket.generation === generation && ticket.revision === revision;
  return {
    invalidate, owns,
    begin(generation: number, revision: number) {
      if (current) return null;
      current = { generation, revision };
      return current;
    },
    prepared(ticket: Ticket, generation: number, revision: number) {
      if (!owns(ticket, generation, revision) || ready) return false;
      ready = true;
      return true;
    },
    take(ticket: Ticket, generation: number, revision: number) {
      if (!owns(ticket, generation, revision) || !ready) return false;
      invalidate();
      return true;
    },
  };
}

export type PhotoPngTicket = Ticket;
