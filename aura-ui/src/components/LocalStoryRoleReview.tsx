import { useEffect, useRef, useState } from "react";
import { decodeBoundedLocalStoryObject } from "../spatial/storyCostumeDraft";

const PROPOSAL_BYTES = 96_000;
const LIMIT = 60;
const KEY = /^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const DENIED = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>{}`]|(?:^|\b)(?:https?:\/\/|res:\/\/|file:|data:|www\.|[a-z]:[\\/])|(?:^|[\s(])[\\/][\w.~/-]|\.\.[\\/]/iu;
type Role = Record<"kimlik" | "rol" | "amac" | "gerekce", string>;

function validate(value: unknown, fields: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== fields.length
    || fields.some(key => !Object.hasOwn(value, key))) throw Error("Rol önerisinin alanları eksik veya beklenenden farklı.");
  return value as Record<string, unknown>;
}
function plain(value: unknown, max: number) {
  if (typeof value !== "string" || value !== value.trim() || Array.from(value).length > max || !value || DENIED.test(value)) {
    throw Error("Rol önerisi bağlantısız ve görünür Türkçe düz metin olmalı.");
  }
  return value;
}
const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase("tr-TR").replace(/\s+/gu, " ");
export function readLocalRoleProposal(buffer: ArrayBuffer, brief: string) {
  const idea = validate(decodeBoundedLocalStoryObject(buffer, PROPOSAL_BYTES),
    ["surum", "kaynak_sha256", "onerilen_sayi", "gerekce", "roller"]);
  if (idea.surum !== 1 || idea.kaynak_sha256 !== brief) {
    throw Error("Bu rol önerisi seçili öykü başlangıcına ait değil.");
  }
  if (!Array.isArray(idea.roller) || idea.roller.length < 1 || idea.roller.length > LIMIT
    || idea.onerilen_sayi !== idea.roller.length) throw Error("Önerilen sayı tam rol listesiyle eşleşmiyor.");
  const seen = new Map<string, Set<string>>(["kimlik", "rol", "amac", "gerekce"].map(key => [key, new Set<string>()]));
  const roles: Role[] = idea.roller.map(value => {
    const row = validate(value, ["kimlik", "rol", "amac", "gerekce"]);
    if (typeof row.kimlik !== "string" || !KEY.test(row.kimlik)) throw Error("Rol kimliği geçersiz.");
    const role = { kimlik: row.kimlik, rol: plain(row.rol, 80), amac: plain(row.amac, 160), gerekce: plain(row.gerekce, 200) };
    for (const [key, text] of Object.entries(role)) {
      const expected = normalize(text);
      const existing = seen.get(key)!;
      if (existing.has(expected)) throw Error("Yinelenen rol, amaç veya gerekçe var.");
      existing.add(expected);
    }
    return role;
  });
  return { rationale: plain(idea.gerekce, 480), roles };
}

export default function LocalStoryRoleReview({ sourceHash }: { sourceHash: string }) {
  const [selected, setSelected] = useState<ReturnType<typeof readLocalRoleProposal> | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const revision = useRef(0);

  useEffect(() => () => { revision.current++; }, []);

  async function pick(file: File | undefined) {
    const ticket = ++revision.current;
    setError("");
    setSelected(null);
    setNotice("");
    if (!file) return;
    if (!file.size || file.size > PROPOSAL_BYTES) {
      setError("Rol önerisi dosyası boş veya boyut sınırını aşıyor.");
      return;
    }
    try {
      const result = readLocalRoleProposal(await file.arrayBuffer(), sourceHash);
      if (ticket !== revision.current) return;
      setSelected(result);
      setNotice(`${result.roles.length} rol önerisi incelenebilir. Henüz hiçbir rol onaylanmadı.`);
    } catch (reason) {
      if (ticket !== revision.current) return;
      setError(reason instanceof Error ? reason.message : "Rol önerisi bu cihazda okunamadı.");
    }
  }

  return <section aria-label="Öyküye göre rol önerisi">
    <h4>Öyküye göre kadro</h4>
    <p>Yerel öykü yardımcısında başlangıç dosyasını <code>--oyku</code> ile ver.
      <code> --rol-onerisi</code> ve yukarıdaki <code>--kaynak-onayi</code> izini kullan.
      <code> --plan</code> ile yazdırdığın öneri dosyasını burada aç.</p>
    <p>Bu aşama sayı ve rol önerir; karakter, sahne veya 3B dosyası üretmez.</p>
    <label className="aura-stage-field">Yerel rol önerisi dosyası
      <input type="file" accept=".json,application/json" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        void pick(file);
      }} />
    </label>
    <p role="status">{notice}</p>
    {error && <p role="alert">{error}</p>}
    {selected && <>
      <p><strong>Kadro gerekçesi:</strong> {selected.rationale}</p>
      <ol aria-label="Bütün önerilen roller" tabIndex={0} className="story-cast-project-actors">
        {selected.roles.map(({ kimlik, rol, amac, gerekce }) => <li key={kimlik}>
          <div><strong>{rol}</strong></div>
          <div>Amaç: {amac}</div>
          <div>Gerekçe: {gerekce}</div>
        </li>)}
      </ol>
    </>}
  </section>;
}
