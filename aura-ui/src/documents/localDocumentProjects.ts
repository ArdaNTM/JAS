import type { LocalSource } from "./localDocumentComparison.ts";

export type LocalDocumentProject = "project-a" | "project-b";
export type LocalDocumentSession = { project: LocalDocumentProject; epoch: number };
export type LocalDocumentProjects = Record<LocalDocumentProject, readonly LocalSource[]>;

/** Each newly opened project has a distinct session, even on an A → B → A switch. */
export function selectDocumentProject(
  current: LocalDocumentSession, next: LocalDocumentProject,
): LocalDocumentSession {
  return current.project === next ? current : { project: next, epoch: current.epoch + 1 };
}

export function storeDocumentProjectSources(
  projects: LocalDocumentProjects, active: LocalDocumentSession, origin: LocalDocumentSession,
  sources: readonly LocalSource[],
): LocalDocumentProjects {
  if (active.project !== origin.project || active.epoch !== origin.epoch) return projects;
  return { ...projects, [origin.project]: sources };
}
