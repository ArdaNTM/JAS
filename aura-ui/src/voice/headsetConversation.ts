/** Browser-local interlock for the explicitly confirmed headset conversation. */
export function createHeadsetConversationInterlock() {
  let voicedSince: number | null = null;
  let frameAt: number | null = null;
  let discardUntilQuiet = false;
  let quietSince: number | null = null;

  return (now: number, rms: number, speaking: boolean, floor: number) => {
    const continuous = frameAt !== null && now > frameAt && now - frameAt <= 100;
    frameAt = now;
    if (!continuous) {
      voicedSince = null;
      quietSince = null;
    }
    if (!Number.isFinite(rms)) return { suppress: true, interrupt: false };
    const energetic = rms >= Math.max(0.06, floor * 2.8);
    if (speaking) {
      // Playback is never eligible for capture, even if its echo is strong.
      // Only a continuous, high-energy interval can *cancel* the reply.
      discardUntilQuiet = true;
      quietSince = null;
      if (!energetic || rms >= 0.96) voicedSince = null;
      else voicedSince ??= now;
      const interrupt = voicedSince !== null && now - voicedSince >= 180;
      if (interrupt) voicedSince = null;
      return { suppress: true, interrupt };
    }
    voicedSince = null;
    if (discardUntilQuiet) {
      if (rms >= floor) quietSince = null;
      else quietSince ??= now;
      if (quietSince === null || now - quietSince < 450) return { suppress: true, interrupt: false };
      discardUntilQuiet = false;
      quietSince = null;
    }
    return { suppress: false, interrupt: false };
  };
}

export function readHeadsetAddressedTurn(transcript: string): string {
  const match = /^hey\s+aura(?:[\s,.:;!?—–-]+)(.+)$/iu.exec(transcript.normalize("NFKC").trim());
  return match?.[1].trim() ?? "";
}

export function headsetEndSilenceMs(voicedDurationMs: number): number {
  return voicedDurationMs <= 1_800 ? 500 : 700;
}

export function isHeadsetLoopback(page: string, apiBase: string): boolean {
  try {
    const url = new URL(page);
    const api = new URL(apiBase || "/", url);
    return /^(https?:)$/.test(url.protocol)
      && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      && api.origin === url.origin && !api.username && !api.password;
  } catch {
    return false;
  }
}
