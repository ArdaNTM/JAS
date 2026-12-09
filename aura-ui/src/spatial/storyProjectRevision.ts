/** In-memory authoring history. Snapshots carry content, never review/permission state. */
import type { BranchGroups, DecisionGroups, ObservationGroups, ProjectRouteDraft } from "./storyProjectPassage";

export const PROJECT_REVISION_LIMIT = 40;

type ContentDraft = Omit<ProjectRouteDraft, "portable">;
export type StoryRouteRevisionContent = Readonly<{
  draft: ContentDraft;
  observations: ObservationGroups;
  decisions: DecisionGroups;
  branches: BranchGroups;
}>;
export type StoryRouteRevision = Readonly<{
  action: string;
  content: StoryRouteRevisionContent;
}>;
export type StoryRouteHistory = Readonly<{
  past: readonly StoryRouteRevision[];
  current: StoryRouteRevision;
  future: readonly StoryRouteRevision[];
}>;

export function projectRouteContent(draft: ContentDraft, observations: ObservationGroups = {},
  decisions: DecisionGroups = {}, branches: BranchGroups = {}): StoryRouteRevisionContent {
  // Select fields explicitly so even the exact receipt importer cannot put
  // its compatibility validation's temporary portable=true into history.
  return { draft: { edges: draft.edges, actor: draft.actor }, observations, decisions, branches };
}

const withoutGrant = (content: StoryRouteRevisionContent) =>
  projectRouteContent(content.draft, content.observations, content.decisions, content.branches);

export function newStoryRouteHistory(initial: StoryRouteRevisionContent): StoryRouteHistory {
  return { past: [], current: { action: "", content: withoutGrant(initial) }, future: [] };
}

export function recordStoryRouteRevision(state: StoryRouteHistory, action: string,
  content: StoryRouteRevisionContent): StoryRouteHistory {
  const clean = withoutGrant(content);
  if (JSON.stringify(state.current.content) === JSON.stringify(clean)) return state;
  return { past: [...state.past, state.current].slice(-PROJECT_REVISION_LIMIT),
    current: { action, content: clean }, future: [] };
}

export function stepStoryRouteRevision(state: StoryRouteHistory, direction: "back" | "forward"): StoryRouteHistory {
  if (direction === "back") {
    const previous = state.past.at(-1);
    return previous ? { past: state.past.slice(0, -1), current: previous, future: [state.current, ...state.future] } : state;
  }
  const next = state.future[0];
  return next ? { past: [...state.past, state.current], current: next, future: state.future.slice(1) } : state;
}
