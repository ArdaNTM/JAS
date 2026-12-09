/** Deterministic small, STORE-only transport for reviewed offline portre files. */
export type RosterArchiveEntry=Readonly<{name:string; bytes:Uint8Array<ArrayBuffer>}>;
const encoder=new TextEncoder();
const ZIP_LIMIT=384_000;
const LIMIT_ENTRIES=28;
const NAME=/^(?:aura-portre-isleri\.json|oyku\.json|portre-isleri\.html|portre-[a-z][a-z0-9-]{0,31}\.json)(?![\s\S])/u;

function crcTable():Uint32Array {
  return Uint32Array.from({length:256},(_,i)=>{
    let code=i;
    for(let n=0;n<8;n++)code=(code>>>1)^((code&1)?0xedb88320:0);
    return code>>>0;
  });
}
const table=crcTable();
function crc32(raw:Uint8Array):number {
  let code=0xffffffff;
  for(const byte of raw)code=(code>>>8)^table[(code^byte)&255];
  return (code^0xffffffff)>>>0;
}

type FileIndex=Readonly<{name:Uint8Array; data:Uint8Array; offset:number; checksum:number}>;
function assertRosterArchiveEntry(entry:RosterArchiveEntry,seen:Set<string>) {
  if(!NAME.test(entry.name)||seen.has(entry.name)||!(entry.bytes instanceof Uint8Array)||!entry.bytes.length) {
    throw Error("İş arşivi yalnız sabit adlarda tekil, boş olmayan yerel kaynak dosyalarını içerebilir.");
  }
  const ceiling=entry.name==="oyku.json"?32_768:entry.name==="aura-portre-isleri.json"?70_000:
    entry.name==="portre-isleri.html"?55_000:16_384;
  if(entry.bytes.length>ceiling)throw Error("İş arşivindeki dosya boyut sınırını aşıyor.");
  seen.add(entry.name);
}

/**
 * No compression, timestamps from the host, comments, archive paths,
 * Unicode/OS extras, embedded folder links, concealed trailing bytes, or
 * *arbitrary* filenames. The owner unpacks in an empty directory; this
 * module never reads archives or writes to a filesystem.
 */
export function writeRosterArchive(entries:readonly RosterArchiveEntry[]):Uint8Array<ArrayBuffer> {
  if(entries.length<4||entries.length>LIMIT_ENTRIES)throw Error("Bu iş arşivinde 1–25 ayrı portre olmalı.");
  const seen=new Set<string>();
  let localSize=0, directorySize=0;
  const indexed:FileIndex[]=entries.map(entry=>{
    assertRosterArchiveEntry(entry,seen);
    const name=encoder.encode(entry.name), offset=localSize, data=entry.bytes;
    localSize+=30+name.length+data.length;
    directorySize+=46+name.length;
    return {name,data,offset,checksum:crc32(data)};
  });
  const required=["aura-portre-isleri.json","oyku.json","portre-isleri.html"];
  const total=localSize+directorySize+22;
  if(required.some(name=>!seen.has(name))||total>ZIP_LIMIT)throw Error("Yerel iş arşivinin kapsamı veya boyutu geçersiz.");

  const output=new Uint8Array(total), view=new DataView(output.buffer);
  const u32=(offset:number,value:number)=>view.setUint32(offset,value,true);
  const u16=(offset:number,value:number)=>view.setUint16(offset,value,true);
  let directory=localSize;
  for(const {name,data,offset,checksum} of indexed){
    u32(offset,0x04034b50);
    u16(offset+4,20); // ZIP 2.0 without data descriptors.
    u16(offset+12,0x21); // Fixed meaningful DOS date: 1980-01-01. Time 00:00.
    u32(offset+14,checksum);
    u32(offset+18,data.length);
    u32(offset+22,data.length);
    u16(offset+26,name.length);
    output.set(name,offset+30);
    output.set(data,offset+30+name.length);

    u32(directory,0x02014b50);
    u16(directory+4,20); // Host system DOS. No symlink / special attributes.
    u16(directory+6,20);
    u16(directory+14,0x21);
    u32(directory+16,checksum);
    u32(directory+20,data.length);
    u32(directory+24,data.length);
    u16(directory+28,name.length);
    u32(directory+42,offset);
    output.set(name,directory+46);
    directory+=46+name.length;
  }
  u32(directory,0x06054b50);
  u16(directory+8,indexed.length);
  u16(directory+10,indexed.length);
  u32(directory+12,directorySize);
  u32(directory+16,localSize);
  return output;
}
