export const SCENE_HAND_MODEL = Object.freeze({
  name: "hand_landmarker.task",
  size: 7_819_105,
  sha256: "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
  version: 1,
});

export function canVerifySceneHandModel(name: string, size: number) {
  return name === SCENE_HAND_MODEL.name && size === SCENE_HAND_MODEL.size;
}

/** Never retrieve a URL. Authenticate exact bytes from an explicitly provided file. */
export async function verifySceneHandModelAsset(file: Pick<File, "name" | "size" | "arrayBuffer">, subtle: SubtleCrypto = crypto.subtle) {
  if (!canVerifySceneHandModel(file.name, file.size)) return false;
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== SCENE_HAND_MODEL.size) return false;
  const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") === SCENE_HAND_MODEL.sha256;
}
