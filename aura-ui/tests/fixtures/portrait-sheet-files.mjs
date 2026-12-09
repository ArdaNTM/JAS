import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";

export const sha = bytes => createHash("sha256").update(Buffer.from(bytes)).digest("hex");
export const asFile = (name, payload) => ({
  name, size: payload.byteLength, arrayBuffer: async () => Uint8Array.from(payload).buffer,
});
export const names = [
  ["on","01-on.png"],["sol-uc-ceyrek","02-sol-uc-ceyrek.png"],
  ["sag-uc-ceyrek","03-sag-uc-ceyrek.png"],["sol-profil","04-sol-profil.png"],
  ["sag-profil","05-sag-profil.png"],["on-bicim","06-on-bicim.png"],
];
export const signature = Buffer.from([137,80,78,71,13,10,26,10]);

export function pngChunk(type, bytes = Buffer.alloc(0)) {
  const block = Buffer.alloc(bytes.length + 12);
  block.writeUInt32BE(bytes.length);
  block.write(type,4,"ascii");
  bytes.copy(block,8);
  let crc = 0xffffffff;
  for (const byte of block.subarray(4,8+bytes.length)) {
    crc ^= byte;
    for (let index=0;index<8;index++) crc = (crc>>>1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  block.writeUInt32BE((crc ^ 0xffffffff)>>>0,8+bytes.length);
  return block;
}

export function paintPng(width, height, pigment, extra = []) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);header.writeUInt32BE(height,4);
  header[8]=8;header[9]=2;
  const scan=Buffer.alloc(width*3+1);
  scan.fill(Buffer.from(pigment),1);
  const texture=deflateSync(Buffer.concat(Array.from({length:height},()=>scan)));
  return Buffer.concat([signature,pngChunk("IHDR",header),...extra,pngChunk("IDAT",texture),pngChunk("IEND")]);
}

export function makeSheet(source, actor="ipek") {
  const files=new Map();
  const evidence=(dosya,genislik,yukseklik,pigment)=>{
    const bytes=paintPng(genislik,yukseklik,pigment);
    files.set(dosya,bytes);
    return {dosya,genislik,yukseklik,bayt:bytes.byteLength,sha256:sha(bytes)};
  };
  const doc = {surum:1,profil:"yerel-portre-kareleri-1",kaynak: {
    bildirim_sha256:"a".repeat(64),oyku_sha256:sha(source),karakter:actor,blend_sha256:"b".repeat(64),glb_sha256:"c".repeat(64),
  },kareler:names.map(([kimlik,name],i)=>({kimlik,...evidence(name,320,320,[i*23,22,101-i])})),
  levha:evidence("portre-levhasi.png",1008,676,[17,17,17]),
  indeks:{dosya:"portre-inceleme.html",bayt:120,sha256:"d".repeat(64)}};
  files.set("aura-portre-inceleme.json",Buffer.from(JSON.stringify(doc)+"\n"));
  return {doc,files};
}
