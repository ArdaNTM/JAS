/** A release must never race ahead of the acknowledgement that owns the drag. */
export async function releaseAcknowledgedHudDrag(
  started: Promise<boolean>, end: () => Promise<boolean> | undefined,
): Promise<void> {
  try {
    if (await started) await end();
  } catch { /* A closed renderer no longer owns native interaction. */ }
}
