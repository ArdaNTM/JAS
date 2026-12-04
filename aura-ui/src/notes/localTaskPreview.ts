export const NOTE_INPUT_LIMIT = 12_000;
const NOTE_LINE_LIMIT = 500, TASK_RESULT_LIMIT = 40, TASK_TEXT_LIMIT = 260;
export const EXAMPLE_TASK_NOTE = [
  "# Proje notu",
  "Görüşmede arayüz taslağı üzerinden geçildi.",
  "- [ ] Örnek ekranı gözden geçir",
  "- [x] Önceki notları oku",
  "- [ ] Geri bildirimleri listele",
].join("\n");

type NoteTask = { line: number; text: string; shortened: boolean };

export function previewNoteTasks(note: string) {
  if (typeof note !== "string" || note.length > NOTE_INPUT_LIMIT) throw new Error("Not önizleme sınırını aşıyor.");
  const lines = note.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  if (lines.length > NOTE_LINE_LIMIT) throw new Error("En fazla 500 satır önizlenebilir.");
  const tasks: NoteTask[] = [];
  let total = 0, fence = "", inComment = false, frontmatter = lines[0] === "---";

  lines.forEach((line, index) => {
    if (frontmatter) {
      if (index > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(line)) frontmatter = false;
      return;
    }
    const match = /^[ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)?(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const close = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = "";
      return;
    }
    // A conservative subset: skip comment lines, including comment delimiters.
    if (inComment || line.includes("<!--")) {
      for (const token of line.matchAll(/<!--|-->/g)) {
        if (token[0] === "<!--") inComment = true;
        else inComment = false;
      }
      return;
    }
    if (match) {
      fence = match[1];
      return;
    }
    const task = /^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+\[ \][ \t]+(\S.*)$/.exec(line);
    if (!task) return;
    const label = task[1].trim();
    total++;
    if (tasks.length < TASK_RESULT_LIMIT) {
      const characters = Array.from(label);
      tasks.push({ line: index + 1, text: characters.slice(0, TASK_TEXT_LIMIT).join(""), shortened: characters.length > TASK_TEXT_LIMIT });
    }
  });
  return { tasks, total };
}
