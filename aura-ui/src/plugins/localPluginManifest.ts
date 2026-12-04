export const PLUGIN_MANIFEST_LIMIT = 16 * 1024;
const invalid = () => new Error("Desteklenen AURA eklenti bildirim biçimi değil.");
const token = /^[a-z][a-z0-9._-]{0,63}$/i;
const metadataKeys = new Set(["plugin_id","version","capabilities","required_permissions"]);
const scopeLabels = {
  network: "Ağ veya dış hizmet",
  storage: "Dosya veya yerel veri",
  device: "Cihaz veya sensör",
  execution: "Sistem veya kod çalıştırma",
  other: "Diğer veya tanınmayan kapsam",
};
function declaredScope(value: string) {
  const lower = value.toLowerCase();
  if (/^(internet|network|web)[._-]/.test(lower)) return scopeLabels.network;
  if (/^(filesystem|memory|storage)[._-]/.test(lower)) return scopeLabels.storage;
  if (/^(camera|microphone|device|iot)[._-]/.test(lower) || lower === "screenread") return scopeLabels.device;
  if (/^(system|shell|execution)[._-]/.test(lower) || lower === "screencontrol") return scopeLabels.execution;
  return scopeLabels.other;
}
function list(input: unknown, optional = false): string[] {
  if (input === undefined && optional) return [];
  if (!Array.isArray(input) || input.length > 32
      || input.some(value => typeof value !== "string" || !token.test(value))
      || new Set(input).size !== input.length) throw invalid();
  return [...input].sort();
}
export async function inspectLocalPluginManifest(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > PLUGIN_MANIFEST_LIMIT) throw invalid();
  let decoded: unknown;
  try { decoded = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); } catch { throw invalid(); }
  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) throw invalid();
  const data = decoded as Record<string,unknown>;
  if (typeof data.plugin_id !== "string" || !token.test(data.plugin_id)
      || typeof data.version !== "string" || !/^[0-9][a-z0-9.+-]{0,39}$/i.test(data.version)) throw invalid();
  const capabilities = list(data.capabilities);
  const permissions = list(data.required_permissions,true).map(id => ({id,description:declaredScope(id)}));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(bytes)));
  const sha256 = Array.from(digest,byte=>byte.toString(16).padStart(2,"0")).join("");
  return { id:data.plugin_id,version:data.version,capabilities,permissions,sha256,
    ignored: Object.keys(data).filter(key=>!metadataKeys.has(key)).length,
    integrity:"fingerprint-only" as const };
}
