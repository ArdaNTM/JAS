import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, crc32 } from "node:zlib";
import { readLocalDocxParts } from "../src/documents/localDocx.ts";

function zip(entries, method = 8) {
  const members = [], directory = [];
  let cursor = 0;
  for (const [name, text] of entries) {
    const file = Buffer.from(name), raw = Buffer.from(text);
    const value = method === 8 ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30), central = Buffer.alloc(46), crc = crc32(raw);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(value.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(file.length, 26);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(value.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(file.length, 28);
    central.writeUInt32LE(cursor, 42);
    members.push(local, file, value);
    directory.push(central, file);
    cursor += local.length + file.length + value.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(Buffer.concat(directory).length, 12);
  end.writeUInt32LE(cursor, 16);
  return new Uint8Array(Buffer.concat([...members, ...directory, end])).buffer;
}

const entries = [
  ["[Content_Types].xml", "<?xml version='1.0'?><Types/>"],
  ["word/document.xml", "<document><p>İzmir ve Berlin</p></document>"],
  ["word/_rels/document.xml.rels", "<Relationships/>"],
  ["word/media/image.png", "ignored"],
];

test("reads only selected known XML parts from stored or deflate-raw archives", async () => {
  for (const method of [0, 8]) {
    const parts = await readLocalDocxParts(zip(entries, method));
    assert.deepEqual([...parts.keys()], ["[content_types].xml", "word/document.xml", "word/_rels/document.xml.rels"]);
    assert.match(parts.get("word/document.xml"), /İzmir ve Berlin/);
  }
});

test("rejects forbidden namespaces of archive members and declarative XML side effects", async () => {
  for (const member of ["word/vbaProject.bin", "word/embeddings/item.bin", "../word.xml", "WORD/DOCUMENT.XML"]) {
    await assert.rejects(readLocalDocxParts(zip([...entries, [member, "unsupported"]])), /DOCX/);
  }
  for (const marker of ["<!DOCTYPE doc>", "<?xml-stylesheet href='https://example.invalid/x'?>"]) {
    const input = [["[Content_Types].xml", "<Types/>"], ["word/document.xml", marker + "<document/>"]];
    await assert.rejects(readLocalDocxParts(zip(input)), /DOCX/);
  }
});

test("bounds declared expansion, rejects corrupted storage, and fails closed on truncated archives", async () => {
  const large = [["[Content_Types].xml", "<Types/>"], ["word/document.xml", "x".repeat(900000)]];
  await assert.rejects(readLocalDocxParts(zip(large)), /DOCX/);
  const bytes = zip(entries, 0);
  new Uint8Array(bytes)[50] ^= 1;
  await assert.rejects(readLocalDocxParts(bytes), /DOCX/);
  await assert.rejects(readLocalDocxParts(zip(entries).slice(0, -4)), /DOCX/);
});
