/** Parse an optional, same-turn Core software observation. Missing or
 * malformed diagnostics must never affect speech or turn authority. */
export type CoreFirstVoicePhase = Readonly<{
  admissionMs: number;
  modelCheckMs?: number;
  providerToFirstTextMs: number;
}>;

function duration(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 60_000;
}

export function parseCoreFirstVoicePhase(value: unknown): CoreFirstVoicePhase | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const source = value as Record<string, unknown>;
  if (Object.keys(source).some(key => !["v", "admission_ms", "model_check_ms", "provider_to_first_text_ms"].includes(key))
    || !Object.hasOwn(source, "v") || source.v !== 1
    || !Object.hasOwn(source, "admission_ms") || !duration(source.admission_ms)
    || !Object.hasOwn(source, "provider_to_first_text_ms") || !duration(source.provider_to_first_text_ms)) return;
  const hasCatalog = Object.hasOwn(source, "model_check_ms");
  const check = source.model_check_ms;
  if (hasCatalog && (!duration(check) || check > source.admission_ms)) return;
  return Object.freeze({
    admissionMs: source.admission_ms,
    providerToFirstTextMs: source.provider_to_first_text_ms,
    ...(hasCatalog && typeof check === "number" ? { modelCheckMs: check } : {}),
  });
}
