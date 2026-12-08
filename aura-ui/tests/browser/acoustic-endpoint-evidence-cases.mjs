/** Deterministic, artificial amplitude envelopes. Labels describe fixture intent, not Turkish words. */
const phaseOffsets = [0, 17, 59, 93];

function casesFor(label, intervals, intentEnd, options = {}) {
  return phaseOffsets.map(offset => ({
    id: label + "@" + offset,
    category: label,
    kind: "command",
    length: Math.ceil((intentEnd + offset + 1600) / 100) * 100,
    intervals: intervals.map(([from, to, magnitude]) => [from + offset, to + offset, magnitude]),
    intendedEnd: intentEnd + offset,
    armAt: 32,
    ...options,
  }));
}

export const evidenceCases = [
  ...casesFor("Kısa ve net / 360 ms", [[200, 560, .12]], 560),
  ...casesFor("Kısa ve net / 620 ms", [[200, 820, .12]], 820),
  ...casesFor("Zayıf son", [[200, 800, .12], [800, 940, .020]], 940),
  ...casesFor("Düşük düzeyli arka plan", [[200, 800, .12]], 800, { floor: .008 }),
  ...casesFor("Uzun cümle", [[200, 2400, .12]], 2400),
  ...[120, 260, 420, 480].flatMap(pause => casesFor(
    "Cümle içi duraklama / " + pause + " ms",
    [[200, 560, .12], [560 + pause, 920 + pause, .12]], 920 + pause,
  )),
  { id: "uyandırma-yok", category: "Uyandırma olmadan standart son", kind: "fallback",
    length: 2400, intervals: [[200, 820, .12]], intendedEnd: 820 },
  { id: "geri-alındı", category: "Uyandırma onayının geri alınması", kind: "fallback",
    length: 2400, intervals: [[200, 820, .12]], intendedEnd: 820, armAt: 32, revokeAt: 120 },
  { id: "geç-onay", category: "Konuşma başladıktan sonra gelen uyandırma", kind: "fallback",
    length: 2400, intervals: [[200, 820, .12]], intendedEnd: 820, armAt: 272 },
  { id: "süre-doldu", category: "On saniye sonra süresi dolan uyandırma", kind: "fallback",
    length: 13000, intervals: [[10300, 10920, .12]], intendedEnd: 10920, armAt: 32 },
  { id: "net-sessizlik", category: "Konuşma yok", kind: "no-command",
    length: 2400, intervals: [], armAt: 32 },
  { id: "kısa-klik", category: "Tek kısa parazit", kind: "no-command",
    length: 2400, intervals: [[200, 208, .035]], armAt: 32 },
  { id: "kesilen-giriş", category: "Konuşma sırasında giriş kesildi", kind: "disconnect",
    length: 2400, intervals: [[200, 1000, .12]], armAt: 32, disconnectAt: 568 },
];

function nearestRank(values, percentile) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * percentile) - 1];
}

export function endpointStats(rows) {
  // Early boundaries and duplicate boundaries are never presented as winning
  // timings. A missing final is separate, not silently counted as a fast pass.
  const delays = rows.filter(row => row.deliverable)
    .map(row => row.finalSampleMs - row.intendedEndMs);
  return {
    trials: rows.length,
    usable: delays.length,
    early: rows.filter(row => row.early).length,
    missing: rows.filter(row => row.finalSampleMs === null).length,
    duplicate: rows.filter(row => row.boundaries.length > 1).length,
    p50: nearestRank(delays, .5),
    p95: nearestRank(delays, .95),
  };
}

export function pairedOnly(rows) {
  const cases = new Map();
  for (const row of rows) {
    const pair = cases.get(row.id) ?? {};
    pair[row.mode] = row;
    cases.set(row.id, pair);
  }
  const improvements = [...cases.values()].filter(pair => pair.standard?.deliverable && pair.compact?.deliverable)
    .map(({ standard, compact }) => standard.finalSampleMs - compact.finalSampleMs);
  return { pairs: improvements.length, p50: nearestRank(improvements, .5), p95: nearestRank(improvements, .95) };
}

export function evaluateTrial(test, mode, evidence) {
  const boundaries = evidence.finals.map(x => x.endMs);
  const first = boundaries[0] ?? null;
  const early = test.kind === "command" && first !== null && first < test.intendedEnd;
  const deliverable = test.kind === "command" && !early && boundaries.length === 1 && !evidence.fault;
  return { id: test.id, category: test.category, kind: test.kind, mode, frames: evidence.packets,
    intendedEndMs: test.intendedEnd ?? null, finalSampleMs: first, boundaries, early, deliverable,
    fault: evidence.fault, silent: evidence.silent, policies: evidence.finals.map(x => x.policy),
  };
}
