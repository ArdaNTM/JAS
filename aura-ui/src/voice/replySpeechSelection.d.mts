export function normalizeSpeechText(raw: string): string;
export function speechChunks(raw: string, max?: number): string[];
export function completedAcousticSpeech(raw: string, max?: number): string[];
export function firstStreamSpeech(raw: string, allowBriefAnswer?: boolean, allowAcousticPrefix?: boolean): { text: string; consumed: number } | null;
export function finishVoiceAtLimit(raw: string, alreadyReserved?: number, allowAcousticBrief?: boolean): { completePrefix: string; segments: string[] };
