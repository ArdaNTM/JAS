/** Restricted exact-baseline restore for one visible authoring field. */
import type { RoleCastSceneDraft, RoleStoryReceipt } from "./storyRoleAdoption";

export type ActorRevisionField = "name" | "location";
export type RoomRevisionField = "label" | "kind" | "hook";
export type RoleSceneRestore =
  | Readonly<{ scope:"actor"; id:string; field:ActorRevisionField }>
  | Readonly<{ scope:"room"; id:string; field:RoomRevisionField }>;

const actorFields = Object.freeze({name:"Karakter adı",location:"Karakterin mekânı"});
const roomFields = Object.freeze({label:"Mekân adı",kind:"3B düzen",hook:"Öykü olayı"});

export function roleSceneRestoreLabel(choose:RoleSceneRestore):string {
  return (choose.scope==="actor"?actorFields[choose.field]:roomFields[choose.field])+" · Kaynaktaki değere dön";
}

export function restoreRoleSceneField(original:RoleStoryReceipt, draft:RoleCastSceneDraft,
  choose:RoleSceneRestore):RoleCastSceneDraft {
  if(choose.scope==="actor") {
    const before=original.characters.find(row=>row.id===choose.id);
    const current=draft.actors[choose.id];
    if(!before || !current || !Object.hasOwn(actorFields,choose.field)) throw Error("Geri alınacak karakter alanı açık kadroya ait değil.");
    const value=before[choose.field];
    if(current[choose.field]===value)return draft;
    return {...draft,actors:{...draft.actors,[choose.id]:{...current,[choose.field]:value}}};
  }
  if(choose.scope!=="room" || !Object.hasOwn(roomFields,choose.field)) throw Error("Geri alınacak alan açık kadroya ait değil.");
  const before=original.locations.find(row=>row.id===choose.id);
  const current=draft.rooms[choose.id];
  if(!before || !current) throw Error("Geri alınacak mekân açık kadroya ait değil.");
  const value=before[choose.field];
  if(current[choose.field]===value)return draft;
  return {...draft,rooms:{...draft.rooms,[choose.id]:{...current,[choose.field]:value}}};
}

export function previewRolePlacementRestore(original:RoleStoryReceipt, draft:RoleCastSceneDraft,id:string) {
  const prior=original.characters.find(row=>row.id===id);
  const current=draft.actors[id];
  if(!prior || !current || prior.location===current.location)return null;
  let fromCount=0,toCount=0;
  for(const person of Object.values(draft.actors)) {
    if(person.location===current.location)fromCount++;
    if(person.location===prior.location)toCount++;
  }
  return { from:current.location,to:prior.location,fromCount,toCount,emptyAfter:fromCount===1 };
}
