/** Reopen editor-authored route output as an editable draft, never as permission. */
import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import type { CheckedStoryProject } from "./storyProjectPackages";
import {
  inspectProjectRoute, inspectProjectObservations, inspectProjectDecisions, inspectProjectBranches,
  inspectProjectDiamond, PROJECT_DECISION_LIMITS, PROJECT_OBSERVATION_LIMITS, PROJECT_ROUTE_LIMITS,
  type BranchDraft, type BranchGroups, type DecisionDraft, type DecisionGroups, type ObservationDraft, type ObservationGroups,
  type PassageSide, type ProjectRouteDraft,
} from "./storyProjectPassage";

import { CLUE_ROUTE_BYTES, inspectProjectClueRoute } from "./storyProjectClueRoute";

type Row = Record<string, unknown>;
export type EditableProjectRouteVersion = 2 | 3 | 4 | 5 | 6 | 7;
export const PROJECT_ROUTE_IMPORT_BYTES = Object.freeze({
  2: PROJECT_ROUTE_LIMITS.bytes,
  3: CLUE_ROUTE_BYTES,
  4: PROJECT_OBSERVATION_LIMITS.bytes,
  5: PROJECT_DECISION_LIMITS.bytes,
  6: PROJECT_DECISION_LIMITS.bytes,
  7: PROJECT_DECISION_LIMITS.bytes,
});
export type ReopenedProjectRoute = Readonly<{
  draft: ProjectRouteDraft;
  observations: ObservationGroups;
  branches: BranchGroups;
  decisions: DecisionGroups;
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
  if (typeof value !== "string") throw Error("Rota taslağında düz metin bekleniyor.");
  return value;
}

function integer(value: unknown): string {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw Error("Rota taslağında tam sayı bekleniyor.");
  return String(value);
}

function pair(value: unknown): [string, string] {
  const values = list(value, 2, 2, "Rota seçenekleri");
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

function decision(value: unknown): DecisionDraft {
  const item = row(value, ["soru", "secenekler", "dogru", "yanlis_yanit", "dogru_yanit"], "Mekân kararı");
  const [first, second] = pair(item.secenekler);
  return { question: text(item.soru), first, second, right: integer(item.dogru),
    retry: text(item.yanlis_yanit), accept: text(item.dogru_yanit) };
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

export function readProjectRouteDraft(bytes: ArrayBuffer, proof: CheckedStoryProject, workspaceSha: string,
  version: EditableProjectRouteVersion): ReopenedProjectRoute {
  const sourceKeys = ["surum", "calisma_sha256", "oyuncu", "baglantilar"];
  if (version >= 3) sourceKeys.push("ipuclari");
  if (version === 7) sourceKeys.push("yol");
  const source = row(decodeBoundedLocalStoryObject(bytes, PROJECT_ROUTE_IMPORT_BYTES[version]), sourceKeys, "Paket rotası");
  if (source.surum !== version || source.calisma_sha256 !== workspaceSha) {
    throw Error(`Rota dosyası sürüm ${version} olmalı ve açık Godot teslimine ait olmalı.`);
  }
  const actor = row(source.oyuncu, ["paket","kimlik","tasima"], "İlk çıkıştaki oyuncu");
  if (version === 7) row(source.yol, ["secimler", "donusler"], "Ayrım geçitleri");
  const min = version === 7 ? 4 : PROJECT_ROUTE_LIMITS.minEdges;
  const max = version === 7 ? 4 : PROJECT_ROUTE_LIMITS.maxEdges;
  const edges = list(source.baglantilar, min, max, "Onaylı geçitler").map(value => {
    const link = row(value, ["kimlik", "cikis", "varis"], "Paket geçidi");
    return { exit: side(link.cikis), arrival: side(link.varis) };
  });
  const draft: ProjectRouteDraft = { edges, actor: text(actor.kimlik), portable: true };
  const stations = new Map<string, ObservationDraft[]>();
  const statuses = new Map<string, DecisionDraft>();
  const choices = new Map<string, BranchDraft>();
  if (version===3) {
    for(const value of list(source.ipuclari, edges.length+1, edges.length+1,"Mekân ipuçları")) {
      const rowClue=row(value,["paket","mekan","ad","metin","x_cm","derinlik_cm","karakter"],"Mekân ipucu");
      const id=integer(rowClue.paket)+":"+text(rowClue.mekan);
      if(stations.has(id))throw Error("Aynı mekân için birden fazla ipucu yazılmış.");
      stations.set(id,[{...observation({ad:rowClue.ad,metin:rowClue.metin,x_cm:rowClue.x_cm,
        derinlik_cm:rowClue.derinlik_cm,karakter:rowClue.karakter,tur:"defter"}),style:""}]);
    }
  }
  if (version >= 4) {
    const roomCount = version === 7 ? 4 : edges.length + 1;
    const groupKeys = version === 4 ? ["paket", "mekan", "gozlemler"] : ["paket", "mekan", "gozlemler", "karar"];
    for (const value of list(source.ipuclari, roomCount, roomCount, "Mekân gözlemleri")) {
      const group = row(value, groupKeys, "Mekân gözlemleri");
      const id = integer(group.paket) + ":" + text(group.mekan);
      if (stations.has(id)) throw Error("Aynı mekân diliminin gözlemleri birden fazla kez yazılmış.");
      stations.set(id, list(group.gozlemler, 1, PROJECT_OBSERVATION_LIMITS.stations, "Yerel gözlemler").map(observation));
      if (version === 5) statuses.set(id, decision(group.karar));
      if (version >= 6) choices.set(id, branch(group.karar));
    }
  }
  const observations = Object.fromEntries(stations);
  const decisions = Object.fromEntries(statuses);
  const branches = Object.fromEntries(choices);
  const checked = version === 2 ? inspectProjectRoute(proof, workspaceSha, draft)
    : version === 3 ? inspectProjectClueRoute(proof,workspaceSha,draft,
      Object.fromEntries([...stations].map(([key,parts])=>[key,parts[0]])),true)
    : version === 4 ? inspectProjectObservations(proof, workspaceSha, draft, observations, true)
    : version === 5 ? inspectProjectDecisions(proof, workspaceSha, draft, observations, true, decisions, true)
    : version === 6 ? inspectProjectBranches(proof, workspaceSha, draft, observations, true, branches, true)
    : inspectProjectDiamond(proof, workspaceSha, draft, observations, true, branches, true);
  // Compare exact authored values after the same typed validation used at export.
  // Never silently reorder, canonicalize, drop or upgrade material from another mode.
  if (!sameJson(source, checked.plan)) throw Error("Rota dosyası bu editörün kesin oyuncu ve geçit bağlantılarını taşımıyor.");
  return { draft: { ...draft, portable: false }, observations, decisions, branches };
}

export function readProjectDiamondDraft(bytes: ArrayBuffer, proof: CheckedStoryProject, workspaceSha: string) {
  const { draft, observations, branches } = readProjectRouteDraft(bytes, proof, workspaceSha, 7);
  return { draft, observations, branches };
}
