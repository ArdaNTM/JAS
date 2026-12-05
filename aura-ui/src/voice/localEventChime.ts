const RATE = 16_000;

/** Low-volume, bounded PCM tones. No event values are embedded into the audio. */
export function localEventChime(key: string): Blob {
  const tones = key.startsWith("approval:") ? [460, 690] : [580];
  const toneMs = 88;
  const gap = Math.round(RATE * .036);
  const length = Math.round(RATE * toneMs / 1000);
  const samples = length * tones.length + gap * (tones.length - 1);
  const bytes = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(bytes);
  const ascii = (at: number, tag: string) => {
    for (let i = 0; i < tag.length; i++) view.setUint8(at + i, tag.charCodeAt(i));
  };
  ascii(0, "RIFF"); view.setUint32(4, bytes.byteLength - 8, true);
  ascii(8, "WAVE"); ascii(12, "fmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, "data"); view.setUint32(40, samples * 2, true);
  for (const [index, hz] of tones.entries()) {
    for (let i = 0; i < length; i++) {
      const envelope = Math.min(1, i / 175, (length - 1 - i) / 230);
      const sample = Math.round(Math.sin(2 * Math.PI * hz * i / RATE) * envelope * 4600);
      view.setInt16(44 + 2 * (index * (length + gap) + i), sample, true);
    }
  }
  return new Blob([bytes], { type: "audio/wav" });
}
