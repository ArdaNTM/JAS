export function normalizeSpeechText(raw: string): string;
export function speechChunks(raw: string, max?: number): string[];
export function completedAcousticSpeech(raw: string, max?: number): string[];
export function firstStreamSpeech(raw: string, allowBriefAnswer?: boolean, allowAcousticPrefix?: boolean): { text: string; consumed: number } | null;
export type AcousticListCursor = Readonly<{ prefix: string }>;
export function witnessedAcousticListSpeech(beginning: string, cursor?: AcousticListCursor | null, allowBriefAnswer?: boolean):
  { text: string; consumed: number; next: AcousticListCursor } | null;
export function finishVoiceAtLimit(raw: string, alreadyReserved?: number, allowAcousticBrief?: boolean, listCursor?: AcousticListCursor | null): { completePrefix: string; segments: string[] };
