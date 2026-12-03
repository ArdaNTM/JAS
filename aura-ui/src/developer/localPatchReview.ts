export const PATCH_LIMIT = 128 * 1024;
const MAX_LINES = 4000, MAX_FILES = 32, MAX_HUNKS = 80;
const invalid = () => new Error("Desteklenen biçimde, eksiksiz bir metin yaması seç.");
const tooLarge = () => new Error("Yama önizleme sınırlarını aşıyor.");
export type PatchHunk = { sourceLine: number; oldStart: number; oldCount: number;
  newStart: number; newCount: number; added: number; removed: number };
export type PatchFile = { before: string; after: string; sourceLine: number; hunks: PatchHunk[] };

export function canReviewPatch(name: string, size: number) {
  return /\.(?:diff|patch)$/i.test(name) && size > 0 && size <= PATCH_LIMIT;
}

export function reviewLocalPatch(bytes: Uint8Array): { files: PatchFile[]; added: number; removed: number } {
  if (!bytes.length) throw invalid();
  if (bytes.length > PATCH_LIMIT) throw tooLarge();
  let raw: string;
  try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw invalid(); }
  if (/[^\P{Cc}\t\r\n]/u.test(raw) || /\r(?!\n)/.test(raw)) throw invalid();
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (lines.length > MAX_LINES || lines.some(line => line.length > 4096)) throw tooLarge();

  const files: PatchFile[] = [];
  let i = 0, added = 0, removed = 0, hunkCount = 0;
  while (i < lines.length) {
    if (files.length >= MAX_FILES) throw tooLarge();
    if (lines[i].startsWith("diff --git ")) {
      i++;
      while (i < lines.length && /^(?:index [0-9a-f]+\.\.[0-9a-f]+(?: [0-7]{6})?|(?:new file mode|deleted file mode|old mode|new mode) [0-7]{6})$/.test(lines[i])) i++;
    }
    const before = lines[i]?.match(/^--- ([^\t]+)(?:\t.*)?$/);
    const after = lines[i + 1]?.match(/^\+\+\+ ([^\t]+)(?:\t.*)?$/);
    if (!before || !after || before[1].length > 512 || after[1].length > 512) throw invalid();
    const file: PatchFile = { before: before[1], after: after[1], sourceLine: i + 1, hunks: [] };
    i += 2;
    while (i < lines.length && lines[i].startsWith("@@ ")) {
      if (++hunkCount > MAX_HUNKS) throw tooLarge();
      const m = lines[i].match(/^@@ -(\d{1,9})(?:,(\d{1,9}))? \+(\d{1,9})(?:,(\d{1,9}))? @@(?: .*)?$/);
      if (!m) throw invalid();
      const [oldStart, oldCount, newStart, newCount] = [m[1], m[2] ?? "1", m[3], m[4] ?? "1"].map(Number);
      if ((oldStart === 0 && oldCount > 0) || (newStart === 0 && newCount > 0)
          || oldCount + newCount === 0 || oldCount > MAX_LINES || newCount > MAX_LINES) throw invalid();
      const hunk: PatchHunk = { sourceLine: ++i, oldStart, oldCount, newStart, newCount, added: 0, removed: 0 };
      let oldSeen = 0, newSeen = 0;
      while (oldSeen < oldCount || newSeen < newCount) {
        const prefix = lines[i++]?.[0];
        if (prefix === "+") { newSeen++; hunk.added++; }
        else if (prefix === "-") { oldSeen++; hunk.removed++; }
        else if (prefix === " ") { oldSeen++; newSeen++; }
        else throw invalid();
        if (oldSeen > oldCount || newSeen > newCount) throw invalid();
        if (lines[i] === "\\ No newline at end of file") i++;
      }
      added += hunk.added;
      removed += hunk.removed;
      file.hunks.push(hunk);
    }
    if (!file.hunks.length) throw invalid();
    files.push(file);
  }
  if (!files.length) throw invalid();
  return { files, added, removed };
}
