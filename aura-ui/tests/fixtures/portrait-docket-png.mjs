import { deflateSync } from "node:zlib";

function crc32(bytes) {
  let crc=-1;
  for(const byte of bytes){
    crc^=byte;
    for(let i=0;i<8;i++)crc=crc>>>1^((crc&1)?0xedb88320:0);
  }
  return (crc^-1)>>>0;
}

export function pngChunk(kind,data) {
  const name=Buffer.from(kind,"ascii"), bits=Buffer.concat([name,data]), buffer=Buffer.alloc(data.length+12);
  buffer.writeUInt32BE(data.length,0);
  bits.copy(buffer,4);
  buffer.writeUInt32BE(crc32(bits),data.length+8);
  return buffer;
}

export function docketPng(color,{rgb=2,side=20,filter=0,extra=[]}={}) {
  const signature=Buffer.from([137,80,78,71,13,10,26,10]), header=Buffer.alloc(13);
  header.writeUInt32BE(side,0);header.writeUInt32BE(side,4);
  header.set([8,rgb,0,0,0],8);
  const rows=[];
  for(let y=0;y<side;y++) {
    const row=Buffer.alloc(side*3+1);
    row[0]=filter;
    for(let x=0;x<side;x++)row.set(color(x,y),x*3+1);
    rows.push(row);
  }
  return Buffer.concat([signature,pngChunk("IHDR",header),...extra,
    pngChunk("IDAT",deflateSync(Buffer.concat(rows),{level:0})),pngChunk("IEND",Buffer.alloc(0))]);
}
