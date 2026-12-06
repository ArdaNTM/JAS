export const PCM_CLIP_SETUP_FAILED_TR =
  "Yerel ses yakalama başlatılamadı. Mikrofonu yeniden açabilir veya komutunu yazabilirsin.";

export const PCM_SETUP_LIMIT_MS = 6_000;
export const PCM_SETUP_TIMED_OUT_TR =
  "Yerel ses hazırlığı zamanında tamamlanmadı. Dinlemeyi yeniden başlatabilir veya yazabilirsin.";

type SetupResult = "ready" | "stopped" | "timeout";

/** Bound local graph preparation, not the browser's subsequent permission decision. */
export async function boundedContinuousPcmSetup(
  prepare: () => Promise<boolean>, signal: AbortSignal,
): Promise<SetupResult> {
  if (signal.aborted) return "stopped";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort = () => {};
  const ending = new Promise<SetupResult>(resolve => {
    timer = setTimeout(() => resolve("timeout"), PCM_SETUP_LIMIT_MS);
    abort = () => resolve("stopped");
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    // Invoke immediately so AudioContext.resume still runs in the start gesture.
    return await Promise.race([ending, prepare().then(ready => ready ? "ready" as const : "stopped" as const)]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export function localContinuousWorkletAsset(location: Pick<Location, "href"> | undefined): string | null {
  try {
    const page = new URL(location?.href ?? "");
    // The existing Electron package uses file://. Until that worklet is
    // validated on-device, keep its existing local legacy recorder.
    if (!["http:", "https:"].includes(page.protocol) ||
        !["localhost", "127.0.0.1", "[::1]"].includes(page.hostname) ||
        page.username || page.password) return null;
    return new URL("/aura-pcm-worklet.js", page.origin).href;
  } catch { return null; }
}

export function localContinuousPcmSupport(scope: Pick<typeof globalThis, "navigator" | "AudioContext" | "AudioWorkletNode" | "location"> = globalThis) {
  const asset = localContinuousWorkletAsset(scope.location);
  const mediaDevices = scope.navigator?.mediaDevices;
  if (!asset || typeof mediaDevices?.getUserMedia !== "function" || typeof scope.AudioContext !== "function" ||
      !("audioWorklet" in scope.AudioContext.prototype) || typeof scope.AudioWorkletNode !== "function") return null;
  return { asset, mediaDevices, Context: scope.AudioContext, Node: scope.AudioWorkletNode };
}

/** A private, bounded frame cache. Timestamp fragments are never transmitted. */
export function createContinuousPcmClips(sampleRate: number) {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000) return null;
  const blockFrames = Math.round(sampleRate / 10);
  let blocks: { endFrame: number; frames: Float32Array<ArrayBuffer> }[] = [];
  return {
    add(event: unknown, currentFrame: number): boolean {
      if (!event || typeof event !== "object" || !("frames" in event) || !("endFrame" in event) ||
          !(event.frames instanceof ArrayBuffer) || event.frames.byteLength !== blockFrames * 4 ||
          typeof event.endFrame !== "number" || !Number.isSafeInteger(event.endFrame) ||
          !Number.isFinite(currentFrame) || event.endFrame > currentFrame + 256 ||
          event.endFrame < Math.max(blockFrames, currentFrame - sampleRate * 10)) return false;
      const previous = blocks.at(-1)?.endFrame;
      if (previous !== undefined && event.endFrame <= previous) return false;
      if (previous !== undefined && event.endFrame !== previous + blockFrames) blocks = [];
      blocks.push({ endFrame: event.endFrame, frames: new Float32Array(event.frames) });
      if (blocks.length > 100) blocks.shift();
      return true;
    },
    clip(startFrame: number, endFrame: number, speechStartFrame = startFrame): Blob | null {
      if (![startFrame, endFrame, speechStartFrame].every(Number.isFinite) ||
          startFrame > speechStartFrame || speechStartFrame >= endFrame ||
          endFrame - startFrame > sampleRate * 10) return null;
      const firstBlock = blocks[0];
      const lastBlock = blocks.at(-1);
      // Optional pre-roll may be missing on the first turn. Never silently cut
      // into detected speech or join samples separated by a capture gap.
      // Permit one unsent worklet block at the tail (at most about 100 ms).
      if (!firstBlock || !lastBlock || firstBlock.endFrame - blockFrames > Math.ceil(speechStartFrame) ||
          endFrame - lastBlock.endFrame > blockFrames) return null;
      const fragments = blocks.map(block => {
        const first = block.endFrame - blockFrames;
        return block.frames.subarray(
          Math.max(0, Math.ceil(startFrame - first)),
          Math.max(0, Math.floor(endFrame - first)),
        );
      });
      const length = fragments.reduce((n, frames) => n + frames.length, 0);
      if (!length) return null;
      const bytes = new ArrayBuffer(44 + length * 2);
      const view = new DataView(bytes);
      const tag = (at: number, text: string) => {
        for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
      };
      tag(0, "RIFF"); view.setUint32(4, bytes.byteLength - 8, true); tag(8, "WAVE");
      tag(12, "fmt "); view.setUint32(16, 16, true);
      view.setUint16(20, 1, true); view.setUint16(22, 1, true); // linear PCM, mono
      view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true); view.setUint16(34, 16, true);
      tag(36, "data"); view.setUint32(40, length * 2, true);
      let offset = 44;
      for (const frames of fragments) for (const frame of frames) {
        const clamped = Number.isFinite(frame) ? Math.min(1, Math.max(-1, frame)) : 0;
        view.setInt16(offset, Math.round(clamped * (clamped < 0 ? 32768 : 32767)), true);
        offset += 2;
      }
      return new Blob([bytes], { type: "audio/wav" });
    },
    clear() { blocks = []; },
  };
}
