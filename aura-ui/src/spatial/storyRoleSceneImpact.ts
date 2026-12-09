/** Explain explicit layout and roster changes without claiming existing assets were rebuilt. */
import type { RoleCastSceneDraft, RoleStoryReceipt } from "./storyRoleAdoption";

type Room = RoleStoryReceipt["locations"][number];

export function roleSceneImpact(original: RoleStoryReceipt, draft: RoleCastSceneDraft) {
  const baseline = new Map(original.locations.map(({id}) => [id, 0]));
  const revised = new Map(original.locations.map(({id}) => [id, 0]));
  type Arrival = { id: string; name: string; room: string };
  type Rename = { id: string; before: string; after: string };
  type ActorImpact = { arrivals: Arrival[]; departures: Arrival[]; renames: Rename[] };
  const actorImpacts = new Map<string, ActorImpact>(original.locations.map(({id}) =>
    [id, { arrivals: [], departures: [], renames: [] }]));
  const relocation: {id:string; before:string; after:string}[] = [];
  for (const actor of original.characters) {
    const current = draft.actors[actor.id];
    baseline.set(actor.location, baseline.get(actor.location)! + 1);
    revised.set(current.location, revised.get(current.location)! + 1);
    if (actor.location !== current.location) {
      actorImpacts.get(actor.location)!.departures.push({id:actor.id,name:actor.name,room:current.location});
      actorImpacts.get(current.location)!.arrivals.push({id:actor.id,name:current.name,room:actor.location});
      relocation.push({id:actor.id,before:actor.location,after:current.location});
    }
    if (actor.name !== current.name) {
      actorImpacts.get(current.location)!.renames.push({id:actor.id,before:actor.name,after:current.name});
    }
  }
  const roomChanges = original.locations.map((before:Room) => {
    const after = draft.rooms[before.id], actors = actorImpacts.get(before.id)!;
    const geometry = before.kind !== after.kind;
    const story = before.hook !== after.hook;
    const title = before.label !== after.label;
    const placement = Boolean(actors.arrivals.length || actors.departures.length);
    return { id:before.id, before, after, beforeCount:baseline.get(before.id)!, afterCount:revised.get(before.id)!,
      geometry, story, title, placement, ...actors,
      affected:geometry || story || title || placement || actors.renames.length !== 0 };
  });
  return { rooms:roomChanges, relocation, geometry: roomChanges.filter(room=>room.geometry).length,
    affected:roomChanges.filter(room=>room.affected).length };
}
