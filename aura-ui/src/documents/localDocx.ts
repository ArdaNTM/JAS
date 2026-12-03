export const MAX_DOCX_BYTES = 4 * 1024 * 1024;
const MAX_ARCHIVE_EXPANSION = 8 * 1024 * 1024;
const MAX_XML = 1024 * 1024;
const TYPES = "http://schemas.openxmlformats.org/package/2006/content-types";
const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const WORD_DOCUMENT = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";

const utf8 = () => new TextDecoder("utf-8", { fatal: true });
function invalid(): never {
  throw new Error("DOCX biçimi geçersiz veya yerel önizleme sınırlarının dışında.");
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
  if (bytes.byteLength < 22 || bytes.byteLength > MAX_DOCX_BYTES) invalid();
  const data = new DataView(bytes);
  const u16 = (n: number) => data.getUint16(n, true);
  const u32 = (n: number) => data.getUint32(n, true);
  const text = (start: number, size: number) => utf8().decode(new Uint8Array(bytes, start, size));
  // Strict non-ZIP64 single-disk archive without trailing comments or data descriptors.
  const eocd = bytes.byteLength - 22;
  if (u32(eocd) !== 0x06054b50 || u16(eocd + 4) || u16(eocd + 6) || u16(eocd + 20)) invalid();
  const count = u16(eocd + 10);
  if (count < 2 || count > 128 || u16(eocd + 8) !== count) invalid();
  const directory = u32(eocd + 16);
  if (directory + u32(eocd + 12) !== eocd) invalid();

  const members = new Map<string, Member>();
  const ranges: Array<[number, number]> = [];
  let cursor = directory;
  let expanded = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > eocd || u32(cursor) !== 0x02014b50 || u16(cursor + 34)) invalid();
    const flags = u16(cursor + 8), method = u16(cursor + 10);
    if ((flags & ~0x806) || (method !== 0 && method !== 8)) invalid();
    const crc = u32(cursor + 16), compressed = u32(cursor + 20), size = u32(cursor + 24);
    const nameSize = u16(cursor + 28), extra = u16(cursor + 30), comment = u16(cursor + 32);
    const local = u32(cursor + 42), next = cursor + 46 + nameSize + extra + comment;
    if (!nameSize || nameSize > 240 || next > eocd || local + 30 > directory) invalid();
    const name = text(cursor + 46, nameSize).toLowerCase();
    const mode = (u32(cursor + 38) >>> 16) & 0xf000;
    if (!/^[a-z0-9._[\]/-]+$/u.test(name) || name.split("/").some(part => !part || part === "." || part === "..")
      || members.has(name) || mode === 0xa000 || /vbaproject|macros|activex|embeddings|oleobject/i.test(name)) invalid();
    if (u32(local) !== 0x04034b50 || u16(local + 6) !== flags || u16(local + 8) !== method
      || u32(local + 14) !== crc || u32(local + 18) !== compressed || u32(local + 22) !== size
      || u16(local + 26) !== nameSize) invalid();
    const start = local + 30 + nameSize + u16(local + 28);
    const end = start + compressed;
    if (end > directory || text(local + 30, nameSize).toLowerCase() !== name
      || (method === 0 && size !== compressed) || size > Math.max(1, compressed) * 100) invalid();
    expanded += size;
    if (expanded > MAX_ARCHIVE_EXPANSION) invalid();
    members.set(name, { name, start, end, size, method, crc });
    ranges.push([local, end]);
    cursor = next;
  }
  if (cursor !== eocd) invalid();
  ranges.sort((a, b) => a[0] - b[0]);
  let last = 0;
  for (const [start, end] of ranges) {
    if (start !== last) invalid();
    last = end;
  }
  if (last !== directory) invalid();
  return members;
}

async function readMember(bytes: ArrayBuffer, member: Member): Promise<Uint8Array> {
  const { start, end, size, method, crc } = member;
  if (!size || size > MAX_XML) invalid();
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
        if (at + value.length > size) invalid();
        result.set(value, at);
        at += value.length;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    if (at !== size) invalid();
  }
  if (crc32(result) !== crc) invalid();
  return result;
}

export async function readLocalDocxParts(bytes: ArrayBuffer) {
  const members = readDirectory(bytes);
  if (!members.has("word/document.xml") || !members.has("[content_types].xml")) invalid();
  const parts = new Map<string, string>();
  let total = 0;
  for (const member of members.values()) {
    if (member.name !== "word/document.xml" && member.name !== "[content_types].xml" && !member.name.endsWith(".rels")) continue;
    total += member.size;
    if (total > MAX_XML) invalid();
    const xml = utf8().decode(await readMember(bytes, member));
    const content = xml.replace(/^<\?xml\s+[^<>?]*\?>/u, "");
    if (/<[!?]/u.test(content)) invalid(); // No DTD/entity declarations or processing instructions.
    parts.set(member.name, xml);
  }
  return parts;
}

function xmlRoot(text: string | undefined, namespace: string, name: string): Element {
  if (!text) invalid();
  const root = new DOMParser().parseFromString(text, "application/xml").documentElement;
  if (root.namespaceURI !== namespace || root.localName !== name) invalid();
  return root;
}

export async function readLocalDocx(bytes: ArrayBuffer): Promise<string[]> {
  const parts = await readLocalDocxParts(bytes);
  const types = xmlRoot(parts.get("[content_types].xml"), TYPES, "Types");
  const entries = Array.from(types.getElementsByTagNameNS(TYPES, "*"));
  const documents = entries.filter(entry => entry.getAttribute("PartName") === "/word/document.xml");
  if (documents.length !== 1 || documents[0].localName !== "Override"
    || documents[0].getAttribute("ContentType") !== WORD_DOCUMENT
    || entries.some(entry => /macroenabled|vbaproject|activex|oleobject/i.test(entry.getAttribute("ContentType") ?? ""))) invalid();
  for (const [name, content] of parts) {
    if (!name.endsWith(".rels")) continue;
    const rels = xmlRoot(content, RELS, "Relationships");
    if (Array.from(rels.children).some(rel => {
      const mode = rel.getAttribute("TargetMode");
      const target = rel.getAttribute("Target");
      return rel.namespaceURI !== RELS || rel.localName !== "Relationship"
        || (mode !== null && mode !== "Internal") || !target || /^([a-z][a-z0-9+.-]*:|\/\/|\\)/iu.test(target.trim());
    })) invalid();
  }
  const doc = xmlRoot(parts.get("word/document.xml"), WORD, "document");
  const body = Array.from(doc.children).find(child => child.namespaceURI === WORD && child.localName === "body");
  if (!body) invalid();
  const results: string[] = [];
  let total = 0, nodes = 0;
  function collect(element: Element, depth: number, current: number): void {
    if (++nodes > 30_000 || depth > 64) invalid();
    if (element.namespaceURI === WORD) {
      if (element.localName === "p") {
        current = results.length;
        if (current >= 1201) return;
        results.push("");
      } else if (current >= 0 && ["t", "tab", "br", "cr"].includes(element.localName)) {
        if (element.childElementCount) invalid();
        const text = element.localName === "t" ? (element.textContent ?? "").replace(/[\r\n\t]+/g, " ") : " ";
        total += text.length;
        if (total > 256 * 1024) invalid();
        results[current] += text;
        return;
      }
    }
    for (const child of Array.from(element.children)) collect(child, depth + 1, current);
  }
  collect(body, 0, -1);
  return results;
}
