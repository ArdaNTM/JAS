import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RATE = 16_000;

export function pcm16Fixture(milliseconds, segments = []) {
  const count = milliseconds * RATE / 1000;
  const wav = Buffer.alloc(44 + count * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(count * 2, 40);
  for (const [from, to, amplitude] of segments) {
    for (let frame = from * RATE / 1000; frame < to * RATE / 1000; frame++) {
      // Deliberately generated signal only, never actual speech or speaker data.
      const polarity = frame % 56 < 28 ? 1 : -1;
      wav.writeInt16LE(polarity * amplitude, 44 + frame * 2);
    }
  }
  return wav;
}

function end(from, to, pauses = []) {
  return { baslangic: from * 16, son: to * 16, ic_duraklar: pauses.map(([first, last]) => [first * 16, last * 16]) };
}
function example(dosya, tur, bitisler, milliseconds, segments) {
  return { row: { dosya, tur, bitisler }, wav: pcm16Fixture(milliseconds, segments) };
}

export const good = [
  example("short-secret.wav", "kisa", [end(200, 470)], 2_000, [[200, 470, 9_000]]),
  example("pause-secret.wav", "duraklamali", [end(200, 1380, [[600, 1000]])], 2_500,
    [[200, 600, 10_000], [1000, 1380, 10_000]]),
  example("soft-secret.wav", "yumusak_son", [end(200, 1120)], 2_300,
    [[200, 700, 9_000], [700, 1120, 280]]),
  example("twice-secret.wav", "ardisik", [end(200, 2200), end(3200, 3670)], 4_800,
    [[200, 2200, 9_000], [3200, 3670, 9_400]]),
  example("ambient-secret.wav", "ortam", [], 2_000, [[250, 600, 3_900]]),
];
export const knownFailures = [
  example("false-pause-secret.wav", "duraklamali", [end(200, 1680, [[600, 1300]])], 2_800,
    [[200, 600, 9_000], [1300, 1680, 9_000]]),
  example("soft-clipped-secret.wav", "yumusak_son", [end(200, 1390)], 2_600,
    [[200, 700, 9_300], [700, 1390, 290]]),
  example("missed-secret.wav", "kisa", [end(340, 800)], 2_200, [[340, 800, 230]]),
  example("sequence-lost-secret.wav", "ardisik", [end(200, 600), end(920, 1390)], 2_400,
    [[200, 600, 10_300], [920, 1390, 10_400]]),
];

export function manifest(rows) {
  return { surum: 1, dil: "tr-TR", yerel_inceleme: true, ornekler: rows };
}

export async function makeSelection(trials) {
  const dir = await mkdtemp(join(tmpdir(), "aura-acoustic-endpoint-synthetic-"));
  await Promise.all(trials.map(({ row, wav }) => writeFile(join(dir, row.dosya), wav, { mode: 0o600 })));
  await writeFile(join(dir, "ses-etiketleri.json"), JSON.stringify(manifest(trials.map(trial => trial.row))), { mode: 0o600 });
  return dir;
}
