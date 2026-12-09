"""Small closed RGB PNG reader/writer for locally rendered review sheets.

Decodes only bounded noninterlaced 8-bit RGB/RGBA, so building a sheet does
not add an image library or execute any supplied asset/control data.
"""
from __future__ import annotations

import struct
import zlib

SIGNATURE = b"\x89PNG\r\n\x1a\n"
MAX_PNG = 4 * 1024**2
WIDTH, HEIGHT = 320, 320
SHEET_WIDTH, SHEET_HEIGHT = 1008, 676
GAP = 12


def read_chunks(png: bytes):
    if not png.startswith(SIGNATURE) or len(png)>MAX_PNG:
        raise ValueError("Portre karesi geçerli, boyutu sınırlı bir PNG değil.")
    offset=len(SIGNATURE)
    ended=False
    count=0
    while offset<len(png):
        if ended or len(png)-offset<12 or count>=1024:
            raise ValueError("PNG parça sınırı veya son işareti geçersiz.")
        size,kind=struct.unpack_from(">I4s",png,offset)
        following=offset+12+size
        if following>len(png):
            raise ValueError("PNG parçası kesilmiş.")
        data=png[offset+8:following-4]
        expected,=struct.unpack_from(">I",png,following-4)
        if zlib.crc32(kind+data)!=expected:
            raise ValueError("PNG parçasının bütünlük izi eşleşmiyor.")
        offset=following
        count+=1
        if kind==b"IEND":
            if size or offset!=len(png):
                raise ValueError("PNG son parçası geçersiz.")
            ended=True
        yield kind,data
    if not ended:
        raise ValueError("PNG son işareti eksik.")


def paeth(a: int,b: int,c: int):
    p=a+b-c
    distances=abs(p-a),abs(p-b),abs(p-c)
    return (a,b,c)[distances.index(min(distances))]


def read_rgb(png: bytes,width: int,height: int) -> list[bytes]:
    if not 0<width<=SHEET_WIDTH or not 0<height<=SHEET_HEIGHT:
        raise ValueError("Portre karesi için boyut sınırı geçersiz.")
    parts=iter(read_chunks(png))
    kind,header=next(parts)
    if kind!=b"IHDR" or len(header)!=13:
        raise ValueError("PNG başlığı eksik.")
    w,h,depth,color,compress,filter_type,interlace=struct.unpack(">IIBBBBB",header)
    if (w,h,depth,compress,filter_type,interlace)!=(width,height,8,0,0,0) or color not in (2,6):
        raise ValueError("PNG renk biçimi veya beklenen boyutu farklı.")
    channels=3 if color==2 else 4
    compressed=[]
    seen_idat=False
    past_idat=False
    for kind,data in parts:
        if kind==b"IDAT" and not past_idat:
            compressed.append(data)
            seen_idat=True
        elif kind!=b"IEND":
            if kind in {b"IHDR",b"PLTE",b"IDAT",b"tRNS"} or (kind[0]&32)==0:
                raise ValueError("PNG desteklenmeyen veya sıra dışı parça içeriyor.")
            past_idat=seen_idat
    stride=width*channels
    max_size=height*(stride+1)
    if not seen_idat:
        raise ValueError("PNG piksel verisi yok.")
    decoder=zlib.decompressobj()
    try:
        pixels=decoder.decompress(b"".join(compressed),max_size+1)
    except zlib.error as error:
        raise ValueError("PNG piksel verisi bozuk.") from error
    if len(pixels)!=max_size or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
        raise ValueError("PNG çözülmüş boyutu beklenen boyuttan farklı.")
    result=[]
    prev=bytes(stride)
    for start in range(0,max_size,stride+1):
        method=pixels[start]
        row=bytearray(pixels[start+1:start+1+stride])
        if method not in range(5):
            raise ValueError("PNG satır filtresi geçersiz.")
        if method:
            for i,num in enumerate(row):
                left=row[i-channels] if i>=channels else 0
                above=prev[i]
                diagonal=prev[i-channels] if i>=channels else 0
                predict=(left if method==1 else above if method==2 else (left+above)//2
                         if method==3 else paeth(left,above,diagonal))
                row[i]=(num+predict)&255
        if channels==4:
            if min(row[3::4])!=255:
                raise ValueError("Portre karesi beklenmeyen saydamlık içeriyor.")
            result.append(bytes(v for i,v in enumerate(row) if i%4!=3))
        else:
            result.append(bytes(row))
        prev=row
    return result


def chunk(kind: bytes,data: bytes) -> bytes:
    return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))


def write_rgb(rows: list[bytes],width: int,height: int) -> bytes:
    if (not 0<width<=SHEET_WIDTH or not 0<height<=SHEET_HEIGHT or
        len(rows)!=height or any(len(row)!=width*3 for row in rows)):
        raise ValueError("Levha satırları beklenen boyutla eşleşmiyor.")
    payload=bytearray()
    for row in rows:
        # Fixed Sub filter compresses large flat margins without re-encoding
        # or color transforming the source comparison pixels.
        payload.extend((1,))
        payload.extend(row[:3])
        payload.extend((right-left)&255 for left,right in zip(row,row[3:]))
    return (SIGNATURE+chunk(b"IHDR",struct.pack(">IIBBBBB",width,height,8,2,0,0,0))
            +chunk(b"IDAT",zlib.compress(payload,5))+chunk(b"IEND",b""))


def assemble(views: list[list[bytes]]) -> bytes:
    if len(views)!=6 or any(len(tile)!=HEIGHT or any(len(row)!=WIDTH*3 for row in tile) for tile in views):
        raise ValueError("Levha için altı tam boyutlu karşılaştırma karesi gerekir.")
    field=bytes((18,24,33))
    stripe=bytes((28,39,52))
    inset=18
    pitch_x=WIDTH+GAP
    pitch_y=HEIGHT+GAP
    out=[]
    for y in range(SHEET_HEIGHT):
        background=stripe if y in (5,6,SHEET_HEIGHT-7,SHEET_HEIGHT-6) else field
        row=bytearray(background*SHEET_WIDTH)
        for i,tile in enumerate(views):
            left=GAP+(i%3)*pitch_x
            top=inset+(i//3)*pitch_y-6
            ty=y-top
            if 0<=ty<HEIGHT:
                row[left*3:(left+WIDTH)*3]=tile[ty]
        out.append(bytes(row))
    return write_rgb(out,SHEET_WIDTH,SHEET_HEIGHT)
