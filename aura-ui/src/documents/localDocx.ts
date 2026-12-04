import { internalOfficeRelationships, invalidOffice, MAX_OFFICE_BYTES, readLocalOfficeParts, xmlRoot } from "./localOfficeArchive.ts";

export const MAX_DOCX_BYTES = MAX_OFFICE_BYTES;
const TYPES = "http://schemas.openxmlformats.org/package/2006/content-types";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const WORD_DOCUMENT = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";


export async function readLocalDocxParts(bytes: ArrayBuffer) {
  const parts = await readLocalOfficeParts(bytes, name => name === "word/document.xml" || name === "[content_types].xml");
  if (!parts.has("word/document.xml") || !parts.has("[content_types].xml")) invalidOffice();
  return parts;
}

export async function readLocalDocx(bytes: ArrayBuffer): Promise<string[]> {
  const parts = await readLocalDocxParts(bytes);
  const types = xmlRoot(parts.get("[content_types].xml"), TYPES, "Types");
  const entries = Array.from(types.getElementsByTagNameNS(TYPES, "*"));
  const documents = entries.filter(entry => entry.getAttribute("PartName") === "/word/document.xml");
  if (documents.length !== 1 || documents[0].localName !== "Override"
    || documents[0].getAttribute("ContentType") !== WORD_DOCUMENT
    || entries.some(entry => /macroenabled|vbaproject|activex|oleobject/i.test(entry.getAttribute("ContentType") ?? ""))) invalidOffice();
  for (const [name, content] of parts) {
    if (name.endsWith(".rels")) internalOfficeRelationships(content);
  }
  const doc = xmlRoot(parts.get("word/document.xml"), WORD, "document");
  const body = Array.from(doc.children).find(child => child.namespaceURI === WORD && child.localName === "body");
  if (!body) invalidOffice();
  const results: string[] = [];
  let total = 0, nodes = 0;
  function collect(element: Element, depth: number, current: number): void {
    if (++nodes > 30_000 || depth > 64) invalidOffice();
    if (element.namespaceURI === WORD) {
      if (element.localName === "p") {
        current = results.length;
        if (current >= 1201) return;
        results.push("");
      } else if (current >= 0 && ["t", "tab", "br", "cr"].includes(element.localName)) {
        if (element.childElementCount) invalidOffice();
        const text = element.localName === "t" ? (element.textContent ?? "").replace(/[\r\n\t]+/g, " ") : " ";
        total += text.length;
        if (total > 256 * 1024) invalidOffice();
        results[current] += text;
        return;
      }
    }
    for (const child of Array.from(element.children)) collect(child, depth + 1, current);
  }
  collect(body, 0, -1);
  return results;
}
