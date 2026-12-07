export type CreativeModelId = "house-v1" | "character-v1" | "room-v1" | "lamp-v1" | "relief-v1" | "toy-robot-v1";

export function isCreativeModel(id: string): id is CreativeModelId {
  return id === "house-v1" || id === "character-v1" || id === "room-v1" || id === "lamp-v1" || id === "relief-v1" || id === "toy-robot-v1";
}

export const foldSceneWords = (text: string) => text.toLocaleLowerCase("tr-TR").normalize("NFKD")
  .replace(/\p{M}/gu, "").replace(/ı/g, "i");
export function classifyCreativeScene(text: string): CreativeModelId | undefined {
  const request = foldSceneWords(text.slice(0, 120));
  if (/\b(karakter(?:i|ini)?|character|robot|avatar)\b/.test(request)) return "character-v1";
  if (/\b(oda(?:yi|si|sini)?|room|interior|ofis(?:i)?|office|studyo(?:yu)?|studio)\b/.test(request)) return "room-v1";
  if (/\b(ev|evi|evini|villa|house|cabin|kulube|konut)\b/.test(request)) return "house-v1";
}
