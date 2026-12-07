const localFormats = ["GLB"] as const;
const lampFormats = ["GLB", "STL"] as const;
type SceneFileFormat = typeof lampFormats[number];
type SceneFileTarget = "active" | "toy-robot-v1" | "lamp-v1";
type SceneFileRequest = Readonly<{ target: SceneFileTarget; format: string }>;

export function sceneFileFormats(model: string, lampIsSeparated: boolean): readonly SceneFileFormat[] {
  return model === "lamp-v1" && !lampIsSeparated ? lampFormats : localFormats;
}

const knownFormats = new Set("GLB GLTF STL FBX OBJ STEP STP 3MF PLY DAE USD USDA USDZ IGES IGS BLEND DWG DXF".split(" "));
// These are complete, local model requests, not filenames, paths, or general commands.
const englishExport = /^export (?:the )?(toy robot|desk lamp|model|3d model|scene) (?:as|to) \.?([a-z0-9]{2,5})$/i;
const turkishExport = /^(oyuncak robotu|masa lambasını|modeli|3b modeli|sahneyi) \.?([a-zı0-9]{2,5}) (?:olarak|biçiminde|formatında) dışa aktar$/u;

export function parseSceneFileRequest(raw: string): SceneFileRequest | null {
  if (raw.length > 100 || /[\r\n]/.test(raw)) return null;
  const text = raw.normalize("NFC").trim().replace(/[.!]$/, "").replace(/ +/g, " ");
  const match = englishExport.exec(text) ?? turkishExport.exec(text.toLocaleLowerCase("tr-TR"));
  if (!match) return null;
  const format = match[2].toUpperCase();
  if (!knownFormats.has(format)) return null;
  const noun = match[1].toLocaleLowerCase("tr-TR");
  const target = noun === "toy robot" || noun === "oyuncak robotu" ? "toy-robot-v1"
    : noun === "desk lamp" || noun === "masa lambasını" ? "lamp-v1" : "active";
  return { target, format };
}

export function describeSceneFileRequest(request: SceneFileRequest, model: string | null, lampIsSeparated: boolean): string {
  if (!model || (request.target !== "active" && request.target !== model)) {
    return "Dışa aktarma biçimini kontrol etmek için önce ilgili yerel 3B modeli aç.";
  }
  const formats = sceneFileFormats(model, lampIsSeparated);
  if (!formats.some(format => format === request.format)) {
    return `${request.format} bu modelde desteklenmiyor. Kullanılabilir biçim${formats.length > 1 ? "ler" : ""}: ${formats.join(", ")}. Dosya hazırlanmadı.`;
  }
  return request.format === "GLB"
    ? "Bu model GLB olarak kaydedilebilir. Hazırlamak için 3B panelindeki “GLB kopyasını önizle” düğmesini kullan."
    : "Bu model STL olarak kaydedilebilir. İndirmek için 3B panelindeki “STL olarak indir” düğmesini kullan.";
}
