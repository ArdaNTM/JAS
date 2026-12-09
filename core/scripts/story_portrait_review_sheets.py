"""AURA'nın kaynak paketini değiştirmeden seçili portre için çevrimdışı inceleme levhası.

Yerel açılar ve ışık sabittir; fiziksel görünüş, gerçek kişi veya oyun kalitesi
tespiti yapmaz. Çalıştırılan tek işlem yerel Blender ve sabit inceleme betiğidir.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import hashlib
from html import escape
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile

from build_story_game_assets_blender import APPROVED_CAST_SOURCE, STORY_PLAN_BYTES, parse_story, require_story_roster
from story_cast_project import _new_output, regular
from story_godot_export import MAX_GLB, MAX_MANIFEST, decode, glb_contents
from story_portrait_review_sheets_png import HEIGHT, WIDTH, MAX_PNG, SHEET_HEIGHT, SHEET_WIDTH, assemble, read_rgb

ID = re.compile(r"[a-z][a-z0-9-]{0,31}\Z")
SHA = re.compile(r"[0-9a-f]{64}\Z")
PROFILE = "yerel-portre-kareleri-1"
RECEIPT = "aura-portre-inceleme.json"
SHEET = "portre-levhasi.png"
INDEX = "portre-inceleme.html"
MAX_BLEND = 48_000_000
MAX_RECEIPT = 16_384
MAX_INDEX = 12_288
VIEWS = (
    ("on","01-on.png","Önden · yumuşak ışık",0),
    ("sol-uc-ceyrek","02-sol-uc-ceyrek.png","Sol üç çeyrek",-45),
    ("sag-uc-ceyrek","03-sag-uc-ceyrek.png","Sağ üç çeyrek",45),
    ("sol-profil","04-sol-profil.png","Sol profil",-88),
    ("sag-profil","05-sag-profil.png","Sağ profil",88),
    ("on-bicim","06-on-bicim.png","Önden · biçim ışığı",0),
)


def sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def match_sha(value):
    return isinstance(value,str) and SHA.fullmatch(value) is not None


def check(ok: bool,message: str):
    if not ok:
        raise ValueError(message)


def closed(value,keys,label):
    check(type(value) is dict and set(value)==set(keys),f"{label}: eksik veya tanınmayan alan.")
    return value


def known_dir(path: Path):
    check(path.is_dir() and not path.is_symlink() and not getattr(path,"is_junction",lambda:False)(),
          "Normal, yerel ve doğrudan bir klasör seç.")
    return path


@dataclass(frozen=True)
class Selected:
    actor: str
    label: str
    manifest: str
    story: str
    blend: str
    glb: str
    portable: bytes
    paths: tuple[Path, Path, Path, Path]

    @property
    def provenance(self) -> dict:
        return {"bildirim_sha256":self.manifest,"oyku_sha256":self.story,"karakter":self.actor,
                "blend_sha256":self.blend,"glb_sha256":self.glb}


def inspect_portable(data: bytes, actor: str, location: str):
    model=glb_contents(data) # external URI, scripts, buffers, extensions refused
    check(not model.get("images") and not model.get("cameras")
          and "KHR_lights_punctual" not in model.get("extensionsUsed",[]),
          "Bu çalışma yalnız kendi ağları ve iç renkleri olan AURA portrelerini açar.")
    limits={"nodes":390,"meshes":210,"materials":210,"accessors":2400,
            "bufferViews":2450,"animations":8,"scenes":1,"skins":1}
    for key,limit in limits.items():
        items=model.get(key)
        check(type(items) is list and 0<len(items)<=limit,f"Yerel portre {key} sınırını aşıyor.")
    buffer_limit=model["buffers"][0]["byteLength"]
    views=model["bufferViews"]
    for view in views:
        check(type(view) is dict and type(view.get("buffer")) is int and view["buffer"]==0,
              "Portre ağ bölümü tek yerel ikili kaynağa bağlı olmalı.")
        base,length,stride=view.get("byteOffset",0),view.get("byteLength"),view.get("byteStride")
        check(type(base) is int and base>=0 and type(length) is int and 0<length<=buffer_limit-base
              and (stride is None or type(stride) is int and 4<=stride<=256 and stride%4==0),
              "Portre ağ bölümünün boyutu kendi ikili kaynağını aşıyor.")
    accessors=model["accessors"]
    check(all(type(x) is dict and type(x.get("count")) is int and
              0<x["count"]<=120_000 for x in accessors)
          and sum(x["count"] for x in accessors)<=1_500_000,
          "Yerel portre ağ ve hareket bütçesi aşıldı.")
    for item in accessors:
        reference=item.get("bufferView")
        start=item.get("byteOffset",0)
        check(type(start) is int and start>=0 and
              (reference is None or type(reference) is int and 0<=reference<len(views)
               and start<views[reference]["byteLength"]),
              "Portre ağ verisi geçersiz bir yerel bölüm istiyor.")
        if "sparse" not in item:
            check(reference is not None,"Portre ağ verisinin yerel bölümü eksik.")
            continue
        sparse=closed(item["sparse"],["count","indices","values"],"Seyrek portre kanalı")
        check(type(sparse["count"]) is int and 0<sparse["count"]<=item["count"],
              "Seyrek portre kanalı ana ağdan büyük.")
        for part in ("indices","values"):
            reference=sparse[part]
            check(type(reference) is dict and type(reference.get("bufferView")) is int
                  and 0<=reference["bufferView"]<len(model["bufferViews"]),
                  "Seyrek portre noktası kendi GLB bölümünde bulunmalı.")
    nodes=model["nodes"]
    check(all(type(n) is dict for n in nodes),"Portre nesne kaydı geçersiz.")
    extras=[n.get("extras",{}) for n in nodes]
    check(all(type(x) is dict for x in extras),"Portre nesne bilgisi geçersiz.")
    rigs=[x for x in extras if x.get("aura_role")=="character-rig"]
    check(len(rigs)==1 and rigs[0].get("aura_story_id")==actor and rigs[0].get("aura_location_id")==location,
          "Taşınabilir portre, seçilen oyuncu ve onaylı mekânla eşleşmiyor.")
    faces=[(n,x) for n,x in zip(nodes,extras,strict=True) if x.get("aura_portrait_part")=="face"]
    check(len(faces)==1 and faces[0][0].get("skin")==0 and type(faces[0][0].get("mesh")) is int
          and 0<=faces[0][0]["mesh"]<len(model["meshes"]),
          "Portre, doğrulanabilir tek bir iskelete bağlı yüz içermeli.")
    graph=[]
    parents:set[int]=set()
    for node in nodes:
        links=node.get("children",[])
        check(type(links) is list and all(type(j) is int and 0<=j<len(nodes) for j in links),
              "Portre nesne bağı geçersiz.")
        for child in links:
            check(child not in parents,"Portre birden fazla üst nesneye bağlı.")
            parents.add(child)
        graph.append(links)
    pending=list(set(range(len(nodes)))-parents)
    visited=0
    while pending:
        visited+=1
        pending.extend(graph[pending.pop()])
    check(visited==len(nodes),"Portre nesne zinciri döngü içeriyor.")


def select(package: Path, actor: str, approved: str, story_file: Path|None=None) -> Selected:
    known_dir(package)
    check(isinstance(actor,str) and ID.fullmatch(actor) is not None,"Öyküde var olan tek karakter kimliğini seç.")
    manifest_path=package/"manifest.json"
    manifest_raw=regular(manifest_path,MAX_MANIFEST)
    manifest_sha=sha(manifest_raw)
    check(match_sha(approved) and approved==manifest_sha,"Paket bildirimi onayı dosyanın tam iziyle eşleşmiyor.")
    manifest=decode(manifest_raw)
    check(type(manifest) is dict and manifest.get("mode")=="parametric-game-blockout"
          and manifest.get("external_upload") is False,"Yalnız yerel AURA öykü paketi incelenebilir.")
    story_path=story_file or package/APPROVED_CAST_SOURCE
    raw_story=regular(story_path,STORY_PLAN_BYTES)
    story_sha=sha(raw_story)
    check(story_sha==manifest.get("brief_sha256"),"Seçilen öykü dosyası paketin özgün kaynak iziyle eşleşmiyor.")
    story=parse_story(raw_story)
    require_story_roster(story,manifest)
    rows=[row for row in manifest["characters"] if row["id"]==actor]
    check(len(rows)==1,"Onaylı öyküde seçilen karakter bulunamadı.")
    original=rows[0]
    records=closed(original["files"],["blend","glb"],"Karakter kaynakları")
    hashes=[]
    paths=[]
    for extension,limit in (("blend",MAX_BLEND),("glb",MAX_GLB)):
        info=closed(records[extension],["file","bytes","sha256"],"Seçilen karakter kaydı")
        name=f"karakter-{actor}.{extension}"
        check(info["file"]==name and type(info["bytes"]) is int and 1<=info["bytes"]<=limit and match_sha(info["sha256"]),
              "Karakter için normal ve doğrulanabilir yerel dosya kaydı gerekli.")
        path=package/name
        raw=regular(path,limit)
        observed=sha(raw)
        check(len(raw)==info["bytes"] and observed==info["sha256"],
              "Seçilen karakterin Blender veya GLB içeriği onaylı bildirime uymuyor.")
        hashes.append(observed)
        paths.append(path)
        if extension=="blend":
            # Never open this input as a scene. Its byte identity demonstrates
            # that the native editable original shipped next to the GLB.
            check(raw.startswith((b"BLENDER",b"\x28\xb5\x2f\xfd")),"Düzenlenebilir Blender kaynağı tanınamadı.")
    inspect_portable(raw,actor,original["location"])
    return Selected(actor,original["name"],manifest_sha,story_sha,*hashes,raw,
                    (manifest_path,story_path,*paths))


def blender_run(arguments,executable:str,profile:Path,timeout:int,marker:bytes):
    env={**os.environ,"BLENDER_USER_CONFIG":str(profile),"BLENDER_USER_SCRIPTS":str(profile),
         "BLENDER_USER_DATAFILES":str(profile),"PYTHONNOUSERSITE":"1"}
    for key in ("PYTHONPATH","PYTHONHOME"):
        env.pop(key,None)
    log=profile/"blender.log"
    command=[executable,"-b","-t","2","--factory-startup","--disable-autoexec","--python-exit-code","1",
             "--python",str(Path(__file__).with_name("story_portrait_review_sheets_blender.py")),
             "--",*arguments]
    try:
        with log.open("xb") as captured:
            done=subprocess.run(command,stdin=subprocess.DEVNULL,stdout=captured,stderr=subprocess.STDOUT,
                                cwd=profile,env=env,timeout=timeout,check=False)
    except subprocess.TimeoutExpired as error:
        raise ValueError("Blender incelemesi süre sınırını aştı; hiçbir çıktı teslim edilmedi.") from error
    with log.open("rb") as reader:
        reader.seek(max(0,log.stat().st_size-8192))
        tail=reader.read()
    check(done.returncode==0 and marker in tail,
          "Blender yerel portre karelerini üretmedi; giriş ve kurulu Blender sürümünü doğrula.")


def render_review(portable: Path,actor: str,output:Path,executable:str,profile:Path):
    blender_run((str(portable),actor,str(output)),executable,profile,150,b"AURA_PORTRE_KARELERI_OK")


def render_index(label: str) -> bytes:
    cards="".join(f'<figure><img src="{name}" width="320" height="320" alt="{title}"><figcaption>{title}</figcaption></figure>'
                  for _,name,title,_ in VIEWS)
    return ("""<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>AURA portre incelemesi</title>
<style>body{margin:auto;padding:1.25rem;max-width:70rem;background:#111720;color:#eef4fb;font:1rem system-ui}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1rem}
figure{margin:0;border:1px solid #71859c;padding:.55rem;border-radius:.6rem}img{width:100%;height:auto}
figcaption{margin-top:.45rem}a{color:#8eecf0} @media(forced-colors:active){figure{border-color:CanvasText}}</style>
<h1>AURA portre incelemesi</h1>
""" + f"<h2>{escape(label)}</h2>" +
    """<p>Aynı duruş ve sabit ölçek. Son kare ilk kadrajı biçim ışığıyla tekrarlar.
Yalnız yerel çalışma görüntüleri; düzenlenebilir kaynak değişmedi.</p><main>""" +
    cards + f'</main><p><a href="{SHEET}">Tek levhayı aç</a></p></html>\n').encode()


def image_file(path:Path,width:int,height:int,identity:str|None=None):
    raw=regular(path,MAX_PNG)
    rows=read_rgb(raw,width,height)
    record={"dosya":path.name,"genislik":width,"yukseklik":height,"bayt":len(raw),"sha256":sha(raw)}
    if identity is not None:
        record={"kimlik":identity,**record}
    return raw,rows,record


def entries(folder: Path, *, check_sheet=True):
    photos=[image_file(folder/name,WIDTH,HEIGHT,identity) for identity,name,_,_ in VIEWS]
    unique={record["sha256"] for _,_,record in photos}
    check(len(unique)==len(VIEWS),"Birebir yinelenen kare ayrı portre açısı sayılamaz.")
    _,sheet_rows,sheet=image_file(folder/SHEET,SHEET_WIDTH,SHEET_HEIGHT)
    if check_sheet:
        expected=assemble([rows for _,rows,_ in photos])
        check(sheet_rows==read_rgb(expected,SHEET_WIDTH,SHEET_HEIGHT),
              "Portre levhası incelenen altı kareden oluşturulmamış.")
    html=regular(folder/INDEX,MAX_INDEX)
    index={"dosya":INDEX,"bayt":len(html),"sha256":sha(html)}
    return [record for _,_,record in photos],sheet,index


def encode(value:dict) -> bytes:
    return (json.dumps(value,ensure_ascii=False,separators=(",",":"))+"\n").encode()


def prepare_output(selections,target:Path):
    absolute=target.absolute()
    parent=known_dir(absolute.parent).resolve()
    absolute=parent/absolute.name
    check(not absolute.exists() and not absolute.is_symlink(),
          "Çıktı yeni bir klasör olmalı; mevcut dosyanın üzerine yazılmaz.")
    check(all(not parent.is_relative_to(entry.paths[0].parent.resolve()) for entry in selections),
          "Çıktı kaynak paketin dışında olmalı.")
    return absolute


def assert_source_preserved(selection):
    for path,limit,expected in zip(selection.paths,(MAX_MANIFEST,STORY_PLAN_BYTES,MAX_BLEND,MAX_GLB),
                                    (selection.manifest,selection.story,selection.blend,selection.glb),strict=True):
        check(sha(regular(path,limit))==expected,"Kaynak dosyalardan biri çalışma sırasında değişti.")


def finish_pack(selection: Selected,output: Path, *, label: str|None=None) -> str:
    check({item.name for item in output.iterdir()}=={x[1] for x in VIEWS},
          "Blender beklenen altı sabit portre karesinden farklı çıktı verdi.")
    photos=[image_file(output/name,WIDTH,HEIGHT,identity) for identity,name,_,_ in VIEWS]
    (output/SHEET).write_bytes(assemble([rows for _,rows,_ in photos]))
    (output/INDEX).write_bytes(render_index(selection.label if label is None else f"{selection.label} · {label}"))
    frames,sheet,index=entries(output,check_sheet=False)
    final={"surum":1,"profil":PROFILE,"kaynak":selection.provenance,"kareler":frames,"levha":sheet,"indeks":index}
    receipt=encode(final)
    (output/RECEIPT).write_bytes(receipt)
    return sha(receipt)


def publish(selection:Selected,target:Path,executable:str) -> str:
    absolute=prepare_output((selection,),target)
    with tempfile.TemporaryDirectory(prefix=".aura-portre-inceleme-",dir=absolute.parent) as isolated:
        staging=Path(isolated)
        profile=staging/"blender-profili"
        profile.mkdir()
        output=staging/"teslim"
        output.mkdir()
        glb=staging/"portre.glb"
        glb.write_bytes(selection.portable)
        render_review(glb,selection.actor,output,executable,profile)
        digest=finish_pack(selection,output)
        assert_source_preserved(selection)
        _new_output(output,absolute)
    return digest


def verify_receipt(folder:Path,approval:str) -> dict:
    known_dir(folder)
    expected={RECEIPT,SHEET,INDEX,*(item[1] for item in VIEWS)}
    check({entry.name for entry in folder.iterdir()}==expected,
          "Portre çalışma klasöründe eksik veya fazladan dosya var.")
    raw=regular(folder/RECEIPT,MAX_RECEIPT)
    check(match_sha(approval) and sha(raw)==approval,"Portre inceleme makbuzu kaydedilen tam iz ile eşleşmiyor.")
    value=closed(decode(raw),["surum","profil","kaynak","kareler","levha","indeks"],"Portre inceleme makbuzu")
    check(type(value["surum"]) is int and value["surum"]==1 and value["profil"]==PROFILE,
          "Portre inceleme makbuzu sürümü geçersiz.")
    source=closed(value["kaynak"],["bildirim_sha256","oyku_sha256","karakter","blend_sha256","glb_sha256"],"Portre kaynağı")
    check(isinstance(source["karakter"],str) and ID.fullmatch(source["karakter"]) is not None
          and all(match_sha(source[k]) for k in source if k!="karakter"),"Portre kaynak izleri geçersiz.")
    records=entries(folder)
    for proposed,actual in zip((value["kareler"],value["levha"],value["indeks"]),records,strict=True):
        check(encode(proposed)==encode(actual),"Portre karesi, levha veya indeks makbuzdaki içerikle eşleşmiyor.")
    return value


def main():
    from story_portrait_review_sheets_depth import add_commands as add_depth, run_command as run_depth
    from story_portrait_review_sheets_material import add_commands as add_material, run_command as run_material
    from story_portrait_review_sheets_mouth import add_commands as add_mouth, run_command as run_mouth
    from story_portrait_review_sheets_mouth_rgb import add_commands as add_rgb, run_command as run_rgb
    from story_portrait_review_sheets_mouth_excerpt import add_commands as add_excerpt, run_command as run_excerpt
    from story_portrait_review_sheets_mouth_marks import add_commands as add_marks, run_command as run_marks
    from story_portrait_review_sheets_mouth_followup import add_commands as add_followup, run_command as run_followup
    from story_portrait_review_sheets_mouth_followup_board import add_commands as add_followboard, run_command as run_followboard
    from story_portrait_review_sheets_pair import add_commands, run_command
    from story_portrait_review_sheets_silhouette import add_commands as add_silhouette, run_command as run_silhouette

    parser=argparse.ArgumentParser(description="Onaylı AURA portrelerini yerelde farklı açılardan incele.")
    cmds=parser.add_subparsers(dest="action",required=True)
    for name in ("goster","uret"):
        command=cmds.add_parser(name)
        command.add_argument("--paket",type=Path,required=True)
        command.add_argument("--karakter",required=True)
        command.add_argument("--bildirim-onayi",required=True)
        command.add_argument("--oyku",type=Path,help="Paket yanında yoksa tam onaylı öykü dosyasını seç.")
        if name=="uret":
            command.add_argument("--cikti",type=Path,required=True)
            command.add_argument("--blender",default="blender")
    command=cmds.add_parser("dogrula")
    command.add_argument("--inceleme",type=Path,required=True)
    command.add_argument("--makbuz-onayi",required=True)
    add_commands(cmds)
    add_silhouette(cmds)
    add_depth(cmds)
    add_material(cmds)
    add_mouth(cmds)
    add_rgb(cmds)
    add_excerpt(cmds)
    add_marks(cmds)
    add_followup(cmds)
    add_followboard(cmds)
    args=parser.parse_args()
    try:
        if args.action.startswith("agiz-izlem-levha-"):
            run_followboard(args)
            return
        if args.action.startswith("agiz-izlem-"):
            run_followup(args)
            return
        if args.action.startswith("agiz-isaret-"):
            run_marks(args)
            return
        if args.action.startswith("agiz-kesit-"):
            run_excerpt(args)
            return
        if args.action.startswith("agiz-goruntu-"):
            run_rgb(args)
            return
        if args.action.startswith("agiz-"):
            run_mouth(args)
            return
        if args.action.startswith("malzeme-"):
            run_material(args)
            return
        if args.action.startswith("derinlik-"):
            run_depth(args)
            return
        if args.action.startswith("siluet-"):
            run_silhouette(args)
            return
        if args.action.startswith("cift-"):
            run_command(args)
            return
        if args.action=="dogrula":
            verify_receipt(args.inceleme,args.makbuz_onayi)
            print("Altı AURA portre karesi ve levha Blender açılmadan doğrulandı.")
            return
        selected=select(args.paket,args.karakter,args.bildirim_onayi,args.oyku)
        if args.action=="goster":
            print(encode(selected.provenance).decode(),end="")
            return
        engine=shutil.which(args.blender)
        check(engine is not None,"Kurulu yerel Blender çalıştırıcısını --blender ile seç.")
        digest=publish(selected,args.cikti,engine)
        print(f"Yerel portre inceleme makbuzu (SHA-256): {digest}")
    except (ValueError,OSError,TypeError,KeyError,IndexError,RecursionError) as error:
        parser.exit(2,f"{error}\n")


if __name__=="__main__":
    main()
