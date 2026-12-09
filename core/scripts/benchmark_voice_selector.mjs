/** Device-free subprocess exposing the exact browser selection code over local stdio. */
import { completedAcousticSpeech, firstStreamSpeech, speechChunks } from "../../aura-ui/src/voice/replySpeechSelection.mjs";

const nativeLive = process.argv.includes("--native-live-brief");
const acousticStrong = process.argv.includes("--native-acoustic-strong");
const MAX_LINE = 288_256; // up to 24k codepoints escaped; sent only by local benchmark
function out(value) {
  process.stdout.write(JSON.stringify(value) + "\n");
}

out({ protocol: 1 });
let pending = Buffer.alloc(0);
for await (const chunk of process.stdin) {
  const lines = chunk.toString("latin1").split("\n");
  for (const [i, line] of lines.entries()) {
    if (pending.length + line.length > MAX_LINE) throw new Error("Bounded voice selector input exceeded");
    pending = Buffer.concat([pending, Buffer.from(line, "latin1")]);
    if (i === lines.length - 1) break;
    const { text, done } = JSON.parse(pending.toString("utf8"));
    pending = Buffer.alloc(0);
    if (typeof text !== "string" || text.length > 48_000 || typeof done !== "boolean") {
      throw new Error("Invalid local speech selector input");
    }
    const selected = done
      ? ((acousticStrong ? completedAcousticSpeech(text, 420) : speechChunks(text, 420))[0] ?? "")
      : (firstStreamSpeech(text, nativeLive, acousticStrong)?.text ?? "");
    out({ selected });
  }
}
