export function normalizeSpeechText(raw: string): string;
export function speechChunks(raw: string, max?: number): string[];
export function firstStreamSpeech(raw: string): { text: string; consumed: number } | null;
