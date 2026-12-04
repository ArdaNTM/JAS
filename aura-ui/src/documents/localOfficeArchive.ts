export const MAX_OFFICE_BYTES = 4 * 1024 * 1024;
const MAX_ARCHIVE_EXPANSION = 8 * 1024 * 1024;
const MAX_XML = 1024 * 1024;
const utf8 = () => new TextDecoder("utf-8", { fatal: true });
export function invalidOffice(): never {
  throw new Error("DOCX/XLSX biçimi geçersiz veya yerel önizleme sınırlarının dışında.");
}

type Member = { name: string; start: number; end: number; size: number; method: number; crc: number };

function crc32(bytes: Uint8Array) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (~crc) >>> 0;
}

function readDirectory(bytes: ArrayBuffer) {
  if (bytes.byteLength < 22 || bytes.byteLength > MAX_OFFICE_BYTES) invalidOffice();
  const data = new DataView(bytes);
  const u16 = (n: number) => data.getUint16(n, true);
  const u32 = (n: number) => data.getUint32(n, true);
  const text = (start: number, size: number) => utf8().decode(new Uint8Array(bytes, start, size));
  // Strict non-ZIP64 single-disk archive without trailing comments or data descriptors.
  const eocd = bytes.byteLength - 22;
  if (u32(eocd) !== 0x06054b50 || u16(eocd + 4) || u16(eocd + 6) || u16(eocd + 20)) invalidOffice();
  const count = u16(eocd + 10);
  if (count < 2 || count > 128 || u16(eocd + 8) !== count) invalidOffice();
  const directory = u32(eocd + 16);
  if (directory + u32(eocd + 12) !== eocd) invalidOffice();

  const members = new Map<string, Member>();
  const ranges: Array<[number, number]> = [];
  let cursor = directory;
  let expanded = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > eocd || u32(cursor) !== 0x02014b50 || u16(cursor + 34)) invalidOffice();
    const flags = u16(cursor + 8), method = u16(cursor + 10);
    if ((flags & ~0x806) || (method !== 0 && method !== 8)) invalidOffice();
    const crc = u32(cursor + 16), compressed = u32(cursor + 20), size = u32(cursor + 24);
    const nameSize = u16(cursor + 28), extra = u16(cursor + 30), comment = u16(cursor + 32);
    const local = u32(cursor + 42), next = cursor + 46 + nameSize + extra + comment;
    if (!nameSize || nameSize > 240 || next > eocd || local + 30 > directory) invalidOffice();
    const name = text(cursor + 46, nameSize).toLowerCase();
    const mode = (u32(cursor + 38) >>> 16) & 0xf000;
    if (!/^[a-z0-9._[\]/-]+$/u.test(name) || name.split("/").some(part => !part || part === "." || part === "..")
      || members.has(name) || mode === 0xa000 || /vbaproject|macros|activex|embeddings|oleobject/i.test(name)) invalidOffice();
    if (u32(local) !== 0x04034b50 || u16(local + 6) !== flags || u16(local + 8) !== method
      || u32(local + 14) !== crc || u32(local + 18) !== compressed || u32(local + 22) !== size
      || u16(local + 26) !== nameSize) invalidOffice();
    const start = local + 30 + nameSize + u16(local + 28);
    const end = start + compressed;
    if (end > directory || text(local + 30, nameSize).toLowerCase() !== name
      || (method === 0 && size !== compressed) || size > Math.max(1, compressed) * 100) invalidOffice();
    expanded += size;
    if (expanded > MAX_ARCHIVE_EXPANSION) invalidOffice();
    members.set(name, { name, start, end, size, method, crc });
    ranges.push([local, end]);
    cursor = next;
  }
  if (cursor !== eocd) invalidOffice();
  ranges.sort((a, b) => a[0] - b[0]);
  let last = 0;
  for (const [start, end] of ranges) {
    if (start !== last) invalidOffice();
    last = end;
  }
  if (last !== directory) invalidOffice();
  return members;
}

async function readMember(bytes: ArrayBuffer, member: Member): Promise<Uint8Array> {
  const { start, end, size, method, crc } = member;
  if (!size || size > MAX_XML) invalidOffice();
  const input = new Uint8Array(bytes, start, end - start);
  let result: Uint8Array;
  if (method === 0) {
    result = input;
  } else {
    const reader = new Blob([input]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    result = new Uint8Array(size);
    let at = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (at + value.length > size) invalidOffice();
        result.set(value, at);
        at += value.length;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    if (at !== size) invalidOffice();
  }
  if (crc32(result) !== crc) invalidOffice();
  return result;
}

export async function readLocalOfficeParts(bytes: ArrayBuffer, use: (name: string) => boolean, reject: (name: string) => boolean = () => false) {
  const members = readDirectory(bytes);
  if ([...members.keys()].some(reject)) invalidOffice();
  const parts = new Map<string, string>();
  let total = 0;
  for (const member of members.values()) {
    if (!use(member.name) && !member.name.endsWith(".rels")) continue;
    total += member.size;
    if (total > MAX_XML) invalidOffice();
    const xml = utf8().decode(await readMember(bytes, member));
    const content = xml.replace(/^<\?xml\s+[^<>?]*\?>/u, "");
    if (/<[!?]/u.test(content)) invalidOffice(); // No DTD/entity declarations or processing instructions.
    parts.set(member.name, xml);
  }
  return parts;
}

export function xmlRoot(text: string | undefined, namespace: string, name: string): Element {
  if (!text) invalidOffice();
  const root = new DOMParser().parseFromString(text, "application/xml").documentElement;
  if (root.namespaceURI !== namespace || root.localName !== name) invalidOffice();
  return root;
}

export const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
export function internalOfficeRelationships(content: string): Element[] {
  const root = xmlRoot(content, RELS, "Relationships");
  const entries = Array.from(root.children);
  if (entries.length > 128 || entries.some(rel => {
    const mode = rel.getAttribute("TargetMode");
    const target = rel.getAttribute("Target");
    return rel.namespaceURI !== RELS || rel.localName !== "Relationship"
      || (mode !== null && mode !== "Internal") || !target || /^([a-z][a-z0-9+.-]*:|\/\/|\\\\)/iu.test(target.trim());
  })) invalidOffice();
  return entries;
}
