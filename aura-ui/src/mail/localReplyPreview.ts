export const MAX_REPLY_LENGTH = 600;

const samples = {
  meeting: {
    subject: "Proje görüşmesi",
    lines: [
      "Merhaba,",
      "Perşembe günü saat 14.00’te proje taslağını konuşmayı öneriyorum.",
      "Gündeme eklemek istediğiniz bir konu var mı?",
      "Teşekkürler.",
    ],
    highlights: [
      { line: 2, label: "Önerilen görüşme" },
      { line: 3, label: "Yanıt bekleyen soru" },
    ],
  },
  document: {
    subject: "Belge geri bildirimi",
    lines: [
      "Merhaba,",
      "Paylaşılan örnek rapor için görüşlerinizi rica ediyorum.",
      "Geri bildirimleri cuma gününe kadar toplamak istiyoruz.",
      "Teşekkürler.",
    ],
    highlights: [
      { line: 2, label: "İstenen işlem" },
      { line: 3, label: "Belirtilen süre" },
    ],
  },
} as const;

export const DEMO_MESSAGES = Object.freeze([
  { id: "meeting", label: samples.meeting.subject },
  { id: "document", label: samples.document.subject },
] as const);

export const DEMO_REPLY_MODES = Object.freeze([
  { id: "acknowledge", label: "Aldığımı belirt" },
  { id: "clarify", label: "Ayrıntı iste" },
  { id: "defer", label: "Daha sonra yanıtlayacağımı belirt" },
] as const);

type DemoMessageId = typeof DEMO_MESSAGES[number]["id"];
type DemoReplyMode = typeof DEMO_REPLY_MODES[number]["id"];

export function getDemoMessage(id: string) {
  if (!DEMO_MESSAGES.some(item => item.id === id)) throw new Error("Örnek ileti geçersiz.");
  const sample = samples[id as DemoMessageId];
  return { subject: sample.subject, lines: [...sample.lines], highlights: sample.highlights.map(item => ({
    ...item, text: sample.lines[item.line - 1],
  })) };
}

const replies: Record<DemoReplyMode, string> = {
  acknowledge: "Mesajınızı aldım, teşekkür ederim.",
  clarify: "Mesajınız için teşekkürler. İsteğinizle ilgili biraz daha ayrıntı paylaşabilir misiniz?",
  defer: "Mesajınız için teşekkürler. Ayrıntıları inceleyip size daha sonra döneceğim.",
};

export function buildDemoReply(id: string, mode: string) {
  const { subject } = getDemoMessage(id);
  if (!DEMO_REPLY_MODES.some(item => item.id === mode)) throw new Error("Yanıt biçimi geçersiz.");
  return {
    subject: "Ynt: " + subject,
    body: "Merhaba,\n\n" + replies[mode as DemoReplyMode] + "\n\nİyi çalışmalar.",
    status: "preview-only" as const,
  };
}

// For a manually reviewed real message, seed an editable response without
// copying quoted body text, recipients, or unverified sender instructions.
export function buildLocalReplyDraft(subject: string, mode: string) {
  if (!DEMO_REPLY_MODES.some(item => item.id === mode)) throw new Error("Yanıt biçimi geçersiz.");
  const clean = subject.replace(/[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, 300);
  return {
    subject: /^(?:re|ynt):/i.test(clean) ? clean : clean ? "Ynt: " + clean : "Ynt: (konu yok)",
    body: "Merhaba,\n\n" + replies[mode as DemoReplyMode] + "\n\nİyi çalışmalar.",
  };
}
