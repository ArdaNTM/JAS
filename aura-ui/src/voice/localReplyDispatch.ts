export const LOCAL_REPLY_ACK_DEADLINE_MS = 45_000;

export async function awaitLocalReplyAcknowledgement<T>(parent: AbortSignal,
  send: (signal: AbortSignal) => Promise<T>, revoke: () => void): Promise<T> {
  parent.throwIfAborted();
  const controller = new AbortController();
  const retire = () => controller.abort(parent.reason);
  parent.addEventListener("abort", retire, { once: true });
  const timer = setTimeout(() => controller.abort(new Error(
    "Yerel ses isteğine zamanında yanıt alınamadı. Yanıt metni açık kalır.",
  )), LOCAL_REPLY_ACK_DEADLINE_MS);
  try {
    return await new Promise<T>((resolve, reject) => {
      controller.signal.addEventListener("abort", () => {
        revoke(); // Fence event delivery synchronously, even if fetch ignores abort.
        reject(controller.signal.reason);
      }, { once: true });
      void send(controller.signal).then(resolve, reject);
    });
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", retire);
  }
}
