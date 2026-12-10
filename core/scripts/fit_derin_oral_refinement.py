"""Reproduce the verified one-actor, three-morph correction in stock Blender.

Read only the exact, known original fictional Derin asset. No rendering,
plug-ins, network, appliers, external data, or on-the-fly character synthesis.
Invoke stock Blender --background --factory-startup --disable-autoexec
--offline-mode --python-exit-code 17 --python <this script> -- IN OUT
OUT must be an existing dedicated output directory and this never overwrites.
"""
from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from pathlib import Path
import math
import os
import stat
import struct
import sys
from tempfile import TemporaryDirectory

INPUT_SHA="c23cf330801a8a3c6b7c13852841fc6a714f8110e8cbfced27c5801c0759cb1e"
EXPECTED_BYTES=48_521_716
ROLE="derin-kurgu"
TEETH="Dişler ve diş eti"
TONGUE="Dil"
HUMAN="Derin • düzenlenebilir insan anatomisi"
KEY="jawOpen"


def require(condition,reason):
    if not condition:
        raise ValueError(reason)


def path_has_symlink(path):
    return any(p.is_symlink() for p in (path,*path.parents))


def inputs(source, destination):
    file=Path(os.path.abspath(source))
    out=Path(os.path.abspath(destination))
    require(file.name=="karakter.blend" and not path_has_symlink(file) and not path_has_symlink(out),
            "Yalnız bağlantısız, sabit adlı yerel girdiler açılır.")
    st=file.stat()
    require(stat.S_ISREG(st.st_mode) and st.st_size==EXPECTED_BYTES and st.st_nlink==1,
            "Bilinen kaynak dosyası boyut veya biçim açısından eşleşmiyor.")
    require(out!=file.parent and out.is_dir() and not any(out.iterdir()),
            "Önce boş ve ayrı bir deneme klasörü oluşturulmalı.")
    return file,out

def verified_snapshot(source, to):
    digest=hashlib.sha256()
    size=0
    flags=os.O_RDONLY | getattr(os,"O_NOFOLLOW",0) | getattr(os,"O_BINARY",0) | getattr(os,"O_NONBLOCK",0)
    with os.fdopen(os.open(source,flags),"rb") as f, to.open("xb") as target:
        st=os.fstat(f.fileno())
        require(stat.S_ISREG(st.st_mode) and st.st_size==EXPECTED_BYTES and st.st_nlink==1,
                "Kaynak okuma sırasında değişti.")
        while chunk:=f.read(1024*1024):
            size+=len(chunk)
            require(size<=EXPECTED_BYTES,"Kaynak okuma sırasında büyüdü.")
            target.write(chunk);digest.update(chunk)
    require(size==EXPECTED_BYTES and digest.hexdigest()==INPUT_SHA,
            "Seçilen kaynak Derin’in sabit kayıtlı izi değil.")


def smooth(x):
    t=max(0.,min(1.,x))
    return t*t*(3.-2.*t)


def connected(mesh):
    nb=defaultdict(set)
    for edge in mesh.edges:
        a,b=edge.vertices
        nb[a].add(b)
        nb[b].add(a)
    pending=set(range(len(mesh.vertices)))
    while pending:
        group=[pending.pop()]
        for v in group:
            for n in nb[v]:
                if n in pending:
                    pending.remove(n)
                    group.append(n)
        yield group


def exact_key(obj):
    s=obj.data.shape_keys
    require(s and s.use_relative and KEY in s.key_blocks and "Basis" in s.key_blocks,
            "Geçerli göreli çene biçimi yok.")
    base,jaw=(s.key_blocks[x] for x in ("Basis",KEY))
    require(jaw.relative_key==base and jaw.value==0. and not any(
        x.value!=0. for x in s.key_blocks if not x.name.startswith("$") and x.name!="Basis"
    ),"Kaydedilen deneme duruşu doğal başlangıç duruşu değil.")
    return base,jaw


def components_for_teeth(obj,before,old):
    ranks={}
    totals=[0,0,0]
    for g in connected(obj.data):
        rank=0 if len(g)==1852 else 1 if len(g)==63 and all((old[i]-before[i]).length<1e-8 for i in g) else 2
        require(len(g)==(1852 if rank==0 else 63),"Diş ve diş eti bileşenleri beklenen biçimde değil.")
        totals[rank]+=1
        ranks.update({i:rank for i in g})
    require(totals==[1,16,16],"Alt ve üst çene beklenen bileşenlere sahip olmalı.")
    return ranks


def fit_actor(bpy, objects):
    from mathutils import Matrix, Vector
    by_name={}
    lip_control=objects[HUMAN].vertex_groups["lips"].index
    hinge=Vector((0.,-.130,1.435))
    rot=Matrix.Rotation(math.radians(10),3,"X")
    for label,obj in objects.items():
        base,jaw=exact_key(obj)
        old=[v.co.copy() for v in jaw.data]
        neutral=[v.co.copy() for v in base.data]
        ids=components_for_teeth(obj,neutral,old) if label==TEETH else {}
        packed=hashlib.sha256()
        changed=0
        distance=0.
        for i,(p,value,record) in enumerate(zip(neutral,old,jaw.data,strict=True)):
            if label==HUMAN:
                original=value-p
                g=max((v.weight for v in obj.data.vertices[i].groups if v.group==lip_control),default=0.)
                w=smooth((-original.z-.010)/.013)*smooth((.028-abs(p.x))/.015)*g*smooth((-.120-p.y)/.032)
                c=Vector((0.,0.,w*.007))
                corrected=value+c if c.length>1e-7 else value
                record.co=value+(corrected-value)*.85
            elif label==TEETH:
                w=1. if ids[i]==2 else smooth((p.z-value.z)/.009)
                require(ids[i]!=1 or w==0.,"Üst dişlerin konumu korunmalı.")
                correction=rot@(value-hinge)+hinge-value+Vector((0.,0.,0.))
                corrected=value+w*correction
                record.co=value+(corrected-value)*.30
            else:
                front=smooth((-.070-p.y)/.043)
                corrected=value+front*Vector((-p.x*5*.045,.007,.006))
                record.co=value+(corrected-value)
            m=(record.co-value).length
            if m:
                changed+=1
                distance=max(distance,m)
            packed.update(struct.pack("<fff",*record.co))
        obj.data.update()
        by_name[label]={"konumlar":len(old),"degisen":changed,
                        "ust_hareket_mm":round(distance*1000,7),
                        "mimik_konum_sha256":packed.hexdigest()}
    require([by_name[k]["degisen"] for k in (HUMAN,TEETH,TONGUE)]==[217,1884,211],
            "Ağızda beklenen konum kapsamı değişti.")
    return by_name


def main():
    import bpy
    require(not bpy.app.online_access,"Çevrimdışı Blender zorunlu.")
    args=sys.argv[sys.argv.index("--")+1:]
    require(len(args)==2,"Girdi ve ayrı boş çıktı klasörü gerekli.")
    source,out=inputs(*args)
    with TemporaryDirectory(prefix="aura-tek-karakter-",dir=out) as sandbox:
        pinned=Path(sandbox)/"karakter.blend"
        verified_snapshot(source,pinned)
        bpy.ops.wm.open_mainfile(filepath=str(pinned),load_ui=False,use_scripts=False)
    require(not bpy.data.libraries and not bpy.data.texts
            and all("mpfb" not in addon.module.lower() for addon in bpy.context.preferences.addons),
            "Harici kitaplık, betik veya eklenti kapsam dışı.")
    body=bpy.data.objects[HUMAN]
    rig=body.parent
    require(body.get("aura_role")==ROLE and len(rig.data.bones)==53 and len([
        o for o in rig.children_recursive if o.type=="MESH"])==9,"Bir özgün Derin karakteri gerekli.")
    objects={name:bpy.data.objects[name] for name in (HUMAN,TEETH,TONGUE)}
    require(all(o.parent==rig and o.matrix_world.is_identity for o in objects.values()),
            "Ağız ağları ortak ve birim dönüşümde olmalı.")
    summary=fit_actor(bpy,objects)
    require(not any(out.iterdir()),"Çıktı klasörü artık boş değil.")
    bpy.ops.wm.save_as_mainfile(filepath=str(out/"karakter.blend"),relative_remap=False,compress=False)
    (out/"agiz-duzeltme-makbuzu.json").write_text(json.dumps({
        "surum":1,"profil":"tek-derin-agiz-mimigi-1","kaynak_sha256":INPUT_SHA,"aglar":summary,
        "asıl_paket_degisikligi":False,"aktor":ROLE,"yeni_uretim_yetkisi":False,
    },ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print("AURA_DERIN_REBUILD_OK",[(k,v["degisen"]) for k,v in summary.items()],flush=True)


if __name__=="__main__":
    main()
