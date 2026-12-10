import { inspectCharacterGlbContainer, type CharacterArtifactReceipt, type CharacterArtifactReview } from "./singleCharacterArtifactReview";

import {DERIN_SKIN_STUDY_ASSET} from "./derinSkinMaterialStudy";

export const DERIN_PREVIEW_ASSET = Object.freeze({
  actor: "derin-kurgu",
  story: "8df5778b81de6b298b631b116277932e372ca2249e53ea01970f125d52e94d50",
  receipt: "b56ab1adc9b852192cdae232d8a127d21c604b3850594c19a8001791ce754d69",
  glb: "e9caf34b7294d3da7a7be23a7d1a83a82f3d9d818496c2b7670d087f526a664d",
  size: 25_025_456,
  skin: "Derin • düzenlenebilir insan anatomisi.body",
  morphs: ["cheekSquintLeft","cheekSquintRight","eyeBlinkLeft","eyeBlinkRight","jawOpen","mouthSmileLeft","mouthSmileRight"],
});

// These are immutable paired pins, not interchangeable hashes. Revision 2 only
// changes two clothing draw modes in the GLB. The Blender and portrait files
// remain the reviewed source and face evidence, not a second production run.
export const DERIN_CLOTHING_PREVIEW_ASSET = Object.freeze({
  receipt: "8fcdb61f43f85960cdd5f1195b769f33e2d232056cd2e1607bfcc926ab3ebf3b",
  glb: "f3684b516cf5b6858c010ac33497713bd8fb2eaad06aa45d9c561600c8cd72c2",
  size: 25_025_460,
});

type FileContents = Pick<File, "name" | "size" | "arrayBuffer">;

export function eligibleDerinPreview(receipt: CharacterArtifactReceipt, proof: CharacterArtifactReview) {
  if (receipt.actor !== DERIN_PREVIEW_ASSET.actor || receipt.storySha !== DERIN_PREVIEW_ASSET.story
      || proof.manifest !== receipt.sha || receipt.glb.name !== "karakter.glb") return null;
  if (receiptMatches(DERIN_SKIN_STUDY_ASSET)) return "ten-denemesi" as const;
  if (receiptMatches(DERIN_CLOTHING_PREVIEW_ASSET)) return "giysi" as const;
  if (receiptMatches(DERIN_PREVIEW_ASSET)) return "cilt" as const;
  return null;

  function receiptMatches(stamp: Readonly<{receipt:string; glb:string; size:number}>) {
    return receipt.sha === stamp.receipt && receipt.glb.size === stamp.size && receipt.glb.hash === stamp.glb;
  }
}

export async function readDerinPreview(file: FileContents, receipt: CharacterArtifactReceipt,
  proof: CharacterArtifactReview, signal: AbortSignal) {
  signal.throwIfAborted();
  const fail = () => Error("Etkileşimli görünüm için doğrulanmış tek Derin GLB’si gerekli.");
  if (!eligibleDerinPreview(receipt, proof)
      || file.name !== receipt.glb.name || file.size !== receipt.glb.size || !globalThis.crypto?.subtle) throw fail();
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  if (bytes.byteLength !== file.size) throw fail();
  const raw = await crypto.subtle.digest("SHA-256", bytes);
  signal.throwIfAborted();
  const pin = Array.from(new Uint8Array(raw), b => b.toString(16).padStart(2, "0")).join("");
  if (pin !== receipt.glb.hash) throw fail();
  // This is only after collision-resistant equality to the audited binary.
  // Never run the Three loader for another user-selected payload.
  inspectCharacterGlbContainer(bytes);
  signal.throwIfAborted();
  return bytes;
}

export type DerinView = Readonly<{ rotation: number; jaw: number; frame: "yuz" | "govde" }>;
export const NEUTRAL_DERIN_VIEW: DerinView = Object.freeze({rotation:0, jaw:0, frame:"yuz"});
export function derinView(rotation: number, jaw: number, frame: unknown): DerinView {
  return {
    rotation: Number.isFinite(rotation) ? Math.min(42, Math.max(-42, Math.round(rotation))) : 0,
    jaw: Number.isFinite(jaw) ? Math.min(48, Math.max(0, Math.round(jaw))) : 0,
    frame: frame === "govde" ? "govde" : "yuz",
  };
}

export function dragDerinOrbit(start: number, x: number, y: number, width: number) {
  if (![start,x,y,width].every(Number.isFinite) || width<=0 || Math.abs(x)<6 || Math.abs(x)<Math.abs(y)*1.25) return null;
  return derinView(start + x/Math.max(180,width)*100,0,"yuz").rotation;
}

export function previewCanvasDimensions(width: number,height: number,scale: number) {
  const clean=(v:number)=>Number.isFinite(v)?Math.max(1,Math.min(1120,Math.floor(v))):1;
  const w=clean(width),h=clean(height);
  const desired=Number.isFinite(scale)?Math.max(1,Math.min(1.5,scale)):1;
  return {w,h,scale:Math.min(desired,Math.sqrt(844_800/(w*h)))};
}

export function permitEmbeddedDerinImage(url: string, origin: string) {
  let parsed: URL;
  try { parsed = new URL(url); }
  catch { throw Error("Derin görünümü ayrı kaynak açamaz."); }
  if (parsed.protocol !== "blob:" || parsed.origin !== origin || parsed.search || parsed.hash
      || !/^https?:\/\/[^/]+\/[a-f0-9-]{36}$/u.test(parsed.pathname)) {
    throw Error("Derin görünümü ayrı kaynak açamaz.");
  }
  return parsed.href;
}

export type FramingPoint = readonly [number,number,number];

/** Distance at which every rotated bounding corner lies inside the safe
 * viewport inset. Coordinates are already in the camera basis: horizontal,
 * vertical, and toward-camera depth. This uses the actual drawer aspect. */
export function derinFullFrameDistance(corners: readonly FramingPoint[], aspect: number, fovDegrees=26) {
  const valid=Number.isFinite(aspect)&&aspect>0?Math.min(3,Math.max(.05,aspect)):1;
  const vertical=Math.tan(fovDegrees*Math.PI/360)*.88;
  const horizontal=vertical*valid;
  let distance=.20;
  for(const [x,y,z] of corners){
    if(![x,y,z].every(Number.isFinite))throw Error("Karakter kadrajı ölçülemedi.");
    distance=Math.max(distance,z+Math.max(Math.abs(x)/horizontal, Math.abs(y)/vertical)+.025);
  }
  return distance;
}
