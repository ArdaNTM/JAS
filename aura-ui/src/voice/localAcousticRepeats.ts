import {
  QUIET, WORKLET, RECOGNITION, sections, type LocalAcousticSample,
} from "./localAcousticComparison.ts";

export const ACOUSTIC_REPEAT_MIN = 2;
export const ACOUSTIC_REPEAT_LIMIT = 20;
export const ACOUSTIC_UPPER_TAIL_MIN = 20;

type Stage = (typeof sections)[number]["rows"][number][0];
const ack = "ilk_istekten_sunucu_dogrulamasina";
const toPlayback = "taninan_metinden_oynatma_kabulune";
const independentParts = [
  [QUIET, "Konuşmanın bittiğini ayıran sessizlik"],
  [WORKLET, "Son ses paketinin tarayıcıya aktarımı"],
  [RECOGNITION, "Son paketten tanınan metne"],
  [toPlayback, "Tanınan metinden oynatma kabulüne"],
] as const;

const core = [
  QUIET, "son_paketten_taninan_metne", "istem_kabulunden_ilk_yanit_metnine",
  "istem_kabulunden_ilk_seslendirme_istegine", "ilk_istekten_ilk_ses_paketine",
  "ilk_ses_paketinden_oynatma_kabulune", "taninan_metinden_oynatma_kabulune",
  "son_sesli_bloktan_oynatma_kabulune_tahmin", ack,
] as const;

export type LocalRepeatIssue = "count" | "duplicate" | "basis";
export class LocalRepeatError extends Error {
  readonly issue: LocalRepeatIssue;
  constructor(issue: LocalRepeatIssue) {
    super(issue);
    this.issue = issue;
  }
}
function basis(sample: LocalAcousticSample) {
  return [sample.stages[QUIET], sample.transferIncluded] as const;
}
function equalBasis(left: LocalAcousticSample, right: LocalAcousticSample) {
  return basis(left).every((value, i) => value === basis(right)[i]);
}
function anonymousKey(sample: LocalAcousticSample) {
  // Added/removed optional diagnostics do not establish another repeat.
  return core.map(stage => sample.stages[stage]).join(":");
}

export function roundRepeatMicros(value: number) {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

export type RepeatStatistic = Readonly<{
  count: number;
  median: number;
  low: number;
  high: number;
  p95?: number;
}>;
function describe(observed: number[]) {
  const values = observed.slice().sort((a, b) => a - b);
  const count = values.length;
  if (!count) return;
  const midpoint = Math.floor(count / 2);
  const median = count % 2 ? values[midpoint] : (values[midpoint - 1] + values[midpoint]) / 2;
  return { count, median, low: values[0], high: values[count - 1],
    ...(count >= ACOUSTIC_UPPER_TAIL_MIN ? { p95: values[Math.ceil(.95 * count) - 1] } : {}) };
}
export type LocalRepeatGroup = Readonly<{
  count: number;
  basis: ReturnType<typeof basis>;
  fingerprint: ReadonlySet<string>;
  stages: ReadonlyMap<Stage, RepeatStatistic>;
  longest: Readonly<{ ties: number; parts: readonly { stage: Stage; label: string; observations: number }[] }>;

}>;

export function localRepeatGroup(samples: readonly LocalAcousticSample[]): LocalRepeatGroup {
  if (samples.length < ACOUSTIC_REPEAT_MIN || samples.length > ACOUSTIC_REPEAT_LIMIT) {
    throw new LocalRepeatError("count");
  }
  const first = samples[0];
  const fingerprint = new Set(samples.map(anonymousKey));
  if (fingerprint.size !== samples.length) throw new LocalRepeatError("duplicate");
  if (samples.some(sample => !equalBasis(sample, first))) throw new LocalRepeatError("basis");

  const stages = new Map<Stage, RepeatStatistic>();
  for (const section of sections) for (const [key] of section.rows) {
    const values = samples.flatMap(sample => {
      const reading = sample.stages[key];
      return reading === undefined ? [] : [reading];
    });
    const statistic = describe(values);
    if (statistic) stages.set(key, statistic);
  }
  const frequency = new Map<Stage, number>();
  let ties = 0;
  for (const sample of samples) {
    const observed = independentParts.flatMap(([stage]) => {
      const ms = sample.stages[stage];
      return ms === undefined ? [] : [{ stage, ms }];
    });
    const maximum = Math.max(...observed.map(entry => entry.ms));
    const leaders = observed.filter(entry => entry.ms === maximum);
    if (leaders.length !== 1) ties += 1;
    else {
      const { stage } = leaders[0];
      frequency.set(stage, (frequency.get(stage) ?? 0) + 1);
    }
  }
  const parts = independentParts.map(([stage, label]) => ({ stage, label, observations: frequency.get(stage) ?? 0 }))
    .filter(part => part.observations > 0).sort((a, b) => b.observations - a.observations);
  return { count: samples.length, basis: basis(first), fingerprint, stages, longest: { ties, parts } };
}
export function localRepeatSideBySide(cold: LocalRepeatGroup | null, warm: LocalRepeatGroup | null) {
  const relation = !cold || !warm ? "single" :
    Array.from(warm.fingerprint).some(key => cold.fingerprint.has(key)) ? "duplicate" :
      cold.basis.some((value, i) => value !== warm.basis[i]) ? "basis" : "comparable";
  return {
    relation,
    categories: sections.map(section => ({
      title: section.title, rows: section.rows.flatMap(([stage, label]) => {
        const first = cold?.stages.get(stage);
        const second = warm?.stages.get(stage);
        if (!first && !second) return [];
        const difference = relation === "comparable" && first && second
          && first.count === cold?.count && second.count === warm?.count
          ? second.median - first.median : undefined;
        return [{ stage, label, first, second, difference }];
      }),
    })).filter(group => group.rows.length > 0),
  };
}

export const ACOUSTIC_REPEAT_REPORT_FILENAME = "aura-ses-tekrar-ozeti.json";
const milliseconds = (value: number) => roundRepeatMicros(value) / 1_000;
function publicGroup(group: LocalRepeatGroup | null) {
  if (!group) return null;
  return {
    sayi: group.count,
    sessizlik_esigi: milliseconds(group.basis[0]),
    aktarim_dahil: group.basis[1],
    asamalar: Array.from(group.stages, ([stage, statistic]) => ({
      asama: stage,
      gozlem: statistic.count,
      ortanca: milliseconds(statistic.median),
      en_dusuk: milliseconds(statistic.low),
      en_yuksek: milliseconds(statistic.high),
      ...(statistic.p95 === undefined ? {} : { gozlemsel_p95: milliseconds(statistic.p95) }),
    })),
    tekil_en_uzun_asama: {
      esit_gozlem_sayisi: group.longest.ties,
      asamalar: group.longest.parts.map(part => ({ asama: part.stage, gozlem: part.observations })),
    },
  };
}

/** A description of a few software observations, not underlying evidence or hardware acceptance. */
export function localAcousticRepeatReport(cold: LocalRepeatGroup | null, warm: LocalRepeatGroup | null) {
  if (!cold && !warm) return null;
  const view = localRepeatSideBySide(cold, warm);
  const differences = view.categories.flatMap(category => category.rows)
    .flatMap(row => row.difference === undefined ? [] : [{ asama: row.stage, ortanca_farki: milliseconds(row.difference) }]);
  return {
    bicim: "aura.yerel-akustik-tekrar.v1",
    birim: "ms",
    cihaz_olcumu: false,
    kapsam: "Kullanıcının etiketlediği seçili yerel yazılım ölçümlerinin özeti. Fiziksel ses başlangıcı ölçülmedi.",
    soguk: publicGroup(cold), sicak: publicGroup(warm),
    karsilastirma: view.relation === "single" ? "tek-grup" : view.relation === "duplicate" ? "yinelenen-olcum"
      : view.relation === "basis" ? "farkli-dayanak" : "ortak-dayanak",
    ortanca_farklari: differences,
  };
}

export function downloadAcousticRepeatReport(report: NonNullable<ReturnType<typeof localAcousticRepeatReport>>) {
  const blob = new Blob([JSON.stringify(report, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = ACOUSTIC_REPEAT_REPORT_FILENAME;
    document.body.appendChild(link);
    try { link.click(); }
    finally { link.remove(); }
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 10_000); }
}
