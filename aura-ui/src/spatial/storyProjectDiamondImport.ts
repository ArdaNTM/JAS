/** Reopen the current editor's V7 output as a draft, never as route permission. */
import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import type { CheckedStoryProject } from "./storyProjectPackages";
import {
  inspectProjectDiamond, PROJECT_DECISION_LIMITS,
  type BranchDraft, type BranchGroups, type ObservationDraft, type ObservationGroups,
  type PassageSide, type ProjectRouteDraft,
} from "./storyProjectPassage";

type Row = Record<string, unknown>;
export type ReopenedDiamond = Readonly<{
  draft: ProjectRouteDraft;
  observations: ObservationGroups;
  branches: BranchGroups;
}>;

function row(value: unknown, fields: readonly string[], label: string): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).length !== fields.length || !fields.every(field => Object.hasOwn(value, field))) {
    throw Error(`${label}: eksik veya beklenmeyen alan var.`);
  }
  return value as Row;
}

function list(value: unknown, min: number, max: number, label: string): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw Error(`${label}: öngörülen liste sayısı eşleşmiyor.`);
  }
  return value;
}

function text(value: unknown): string {
  if (typeof value !== "string") throw Error("Ayrım taslağında düz metin bekleniyor.");
  return value;
}

function integer(value: unknown): string {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw Error("Ayrım taslağında tam sayı bekleniyor.");
  return String(value);
}

function pair(value: unknown): [string, string] {
  const values = list(value, 2, 2, "Ayrım seçenekleri");
  return [text(values[0]), text(values[1])];
}

function side(value: unknown): PassageSide {
  const item = row(value, ["paket", "mekan", "ad", "x_cm", "derinlik_cm"], "Geçit işareti");
  return { package: integer(item.paket), room: text(item.mekan), name: text(item.ad),
    x: integer(item.x_cm), depth: integer(item.derinlik_cm) };
}

function observation(value: unknown): ObservationDraft {
  const item = row(value, ["ad", "metin", "x_cm", "derinlik_cm", "karakter", "tur"], "Yerel gözlem");
  return { name: text(item.ad), clue: text(item.metin), x: integer(item.x_cm), depth: integer(item.derinlik_cm),
    resident: item.karakter === null ? "" : text(item.karakter), style: text(item.tur) };
}

function branch(value: unknown): BranchDraft {
  const item = row(value, ["soru", "secenekler", "sonuclar", "hatirla"], "Mekân sonucu");
  const [first, second] = pair(item.secenekler);
  const [firstResult, secondResult] = pair(item.sonuclar);
  const basic = { question: text(item.soru), first, second, firstResult, secondResult };
  if (item.hatirla === null) return { ...basic, recall: "", firstRecall: "", secondRecall: "" };
  const hint = row(item.hatirla, ["paket", "mekan", "yanitlar"], "Önceki mekân sonucu");
  const [firstRecall, secondRecall] = pair(hint.yanitlar);
  return { ...basic, recall: integer(hint.paket) + ":" + text(hint.mekan), firstRecall, secondRecall };
}

function sameJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((element, index) => sameJson(element, right[index]));
  }
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const a = left as Row, b = right as Row;
  return Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

export function readProjectDiamondDraft(bytes: ArrayBuffer, proof: CheckedStoryProject, workspaceSha: string): ReopenedDiamond {
  const source = row(decodeBoundedLocalStoryObject(bytes, PROJECT_DECISION_LIMITS.bytes),
    ["surum", "calisma_sha256", "oyuncu", "baglantilar", "ipuclari", "yol"], "Ayrım rotası");
  if (source.surum !== 7 || source.calisma_sha256 !== workspaceSha) {
    throw Error("Ayrım dosyası sürüm 7 olmalı ve açık Godot teslimine ait olmalı.");
  }
  const actor = row(source.oyuncu, ["paket","kimlik","tasima"], "İlk çıkıştaki oyuncu");
  row(source.yol, ["secimler", "donusler"], "Ayrım geçitleri");
  const edges = list(source.baglantilar, 4, 4, "Ayrım geçitleri").map(value => {
    const link = row(value, ["kimlik", "cikis", "varis"], "Ayrım geçidi");
    return { exit: side(link.cikis), arrival: side(link.varis) };
  });
  const draft: ProjectRouteDraft = { edges, actor: text(actor.kimlik), portable: true };
  const stations = new Map<string, ObservationDraft[]>();
  const choices = new Map<string, BranchDraft>();
  for (const value of list(source.ipuclari, 4, 4, "Ayrım gözlemleri")) {
    const group = row(value, ["paket", "mekan", "gozlemler", "karar"], "Mekân gözlemleri");
    const id = integer(group.paket) + ":" + text(group.mekan);
    if (stations.has(id)) throw Error("Aynı mekân diliminin gözlemleri birden fazla kez yazılmış.");
    stations.set(id, list(group.gozlemler, 1, 3, "Yerel gözlemler").map(observation));
    choices.set(id, branch(group.karar));
  }
  const observations = Object.fromEntries(stations);
  const branches = Object.fromEntries(choices);
  const checked = inspectProjectDiamond(proof, workspaceSha, draft, observations, true, branches, true);
  // No drop/reorder of selected actors, branch identifiers, mapping, notes
  // or normalized values when restoring a file written by this editor.
  if (!sameJson(source, checked.plan)) throw Error("Ayrım dosyası bu editörün kesin oyuncu ve geçit bağlantılarını taşımıyor.");
  // A file can never give authority to transport an actor or a later plan.
  return { draft: { ...draft, portable: false }, observations, branches };
}
