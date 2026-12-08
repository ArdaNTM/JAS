"""Review and compile an exact original walkable floor plan into Blender and Godot."""
from __future__ import annotations

import argparse
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile

from build_story_game_assets_blender import parse_story
from story_godot_export import glb_contents, read_bounded, run_godot, write_json
from story_level_floorcraft import FINISH, floor_index
from story_level_dressing import LIGHTS, dressing_geometry, dressing_index, read_dressing
from story_level_plan import geometry, interaction_route, leaf_geometry, model_index, need, read_level
from story_costume_plan import SHA

SUPPORT=Path(__file__).with_name("story_level_godot")
PROFILE=("project.godot","build_level.gd","walk.gd","verify_level.gd","yuru.tscn")


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def story_raw(path):
    raw=read_bounded(path,32_768)
    return parse_story(raw),raw


def compile_level(story,story_sha,source,source_sha,out,blender,godot, *, dress_file=None,dress_sha=None):
    location_plan,raw=story_raw(story)
    need(type(story_sha) is str and SHA.fullmatch(story_sha) and digest(raw)==story_sha,
         "Öykü dosyası onay iziyle eşleşmiyor.")
    level,plan_bytes,level_sha=read_level(source,location_plan["locations"],approved_sha=source_sha)
    dressing=None
    dress_bytes=None
    verified_dress_sha=None
    if dress_file or dress_sha is not None:
        need(dress_file and dress_sha,"--doseme-plani ve --doseme-onayi birlikte gerekli.")
        dressing,dress_bytes,verified_dress_sha=read_dressing(dress_file,level,level_sha=level_sha,approved_sha=dress_sha)
    if dressing is not None:
        rooms={r.id:r for r in level.rooms}
        for leaf in leaf_geometry(level):
            for prop in dressing.props:
                # The landing's corners closest to the moving gate are
                # reserved; it is better to refuse than bake a clipping leaf.
                if prop.room!=leaf.spec.toward:continue
                dx,dy=leaf.toward
                corner_side=(-1 if "bati" in prop.corner else 1,
                             -1 if "guney" in prop.corner else 1)
                need(dx*corner_side[0]+dy*corner_side[1]>0,
                     f"Kapı kanadının açılışındaki köşeyi boş bırak: {rooms[prop.room].id} · {prop.corner}.")
    need(not out.exists() and not out.is_symlink() and out.parent.is_dir(),"Yeni ve yazılabilir bir çıktı klasörü seç.")
    blender_path=shutil.which(blender)
    godot_path=shutil.which(godot)
    need(blender_path is not None and godot_path is not None,"Yüklü yerel Blender ve Godot gerekli.")
    worker=Path(__file__).with_name("story_level_blender.py").resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="aura-mekan-",dir=out.parent) as tmp:
        temp=Path(tmp)
        stage=temp/"seviye";stage.mkdir()
        story_snapshot=temp/"oyku.json";story_snapshot.write_bytes(raw)
        level_snapshot=temp/"onayli-mekan.json";level_snapshot.write_bytes(plan_bytes)
        command=[blender_path,"-b","-t","2","--factory-startup","--disable-autoexec","--python-exit-code","1",
                 "--python",str(worker),"--",str(story_snapshot),str(level_snapshot),level_sha,str(stage)]
        if dress_bytes is not None:
            dress_snapshot=temp/"onayli-doseme.json"
            dress_snapshot.write_bytes(dress_bytes)
            command.extend([str(dress_snapshot),verified_dress_sha])
        try:
            subprocess.run(command,cwd=temp,check=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=140)
        except subprocess.CalledProcessError as exc:
            raise ValueError("Blender onaylı mekânı üretemedi:\n"+exc.stdout.decode("utf-8",errors="replace")[-3500:]) from exc
        snap=read_bounded(stage/"oyku-mekani.glb",4_000_000)
        glb=glb_contents(snap)
        need(not any(glb.get(key) for key in ("animations","skins","images","cameras")),
             "Mekân yalnız gömülü statik geometri ve malzeme içerebilir.")
        regular=list(geometry(level))
        added=list(dressing_geometry(level,dressing))
        floors=floor_index(level)
        expected={**{piece.id:piece.kind for piece in [*regular,*added]},**dict.fromkeys(floors,"kaplama")}
        collider={piece.id:piece.kind in {"duvar","zemin","rampa","pencere-cerceve","tavan","kapi-kanat"} for piece in regular}
        collider.update({piece.id:piece.collider for piece in added})
        collider.update(dict.fromkeys(floors,False))
        by_lamp={piece.id:piece.light for piece in added if piece.light}
        found={}
        for node in glb.get("nodes",[]):
            extra=node.get("extras",{})
            key=extra.get("aura_level_part") if type(extra) is dict else None
            if type(key) is not str or key in found or "mesh" not in node:
                raise ValueError("GLB'de tanımlanmamış veya yinelenen mekân parçası var.")
            if extra.get("aura_level_collision") is not collider.get(key):
                raise ValueError("GLB çarpışma sınırları onaylanan parçalarla eşleşmiyor.")
            if key in floors:
                profile=floors[key]
                need(extra.get("aura_floor_room")==profile["oda"] and extra.get("aura_floor_style")==profile["zemin"],
                     "GLB döşeme dokusu yanlış odaya veya yüzeye ait.")
                primitives=glb["meshes"][node["mesh"]]["primitives"]
                palette,rough,metal=FINISH[profile["zemin"]]
                counts={}
                for primitive in primitives:
                    positions=glb["accessors"][primitive["attributes"]["POSITION"]]
                    indices=glb["accessors"][primitive["indices"]]
                    material=glb["materials"][primitive["material"]]["pbrMetallicRoughness"]
                    color=material.get("baseColorFactor",[])
                    shade=next((i for i,rgb in enumerate(palette)
                                if len(color)==4 and all(abs(a-b)<.00001 for a,b in zip(color,(*rgb,1.)))),None)
                    need(shade is not None and shade not in counts and primitive.get("mode",4)==4
                         and indices["count"]==profile["tonlar"][shade]*60
                         and abs(positions["min"][1]-profile["taban"])<.00001 and abs(positions["max"][1]-profile["tepe"])<.00001
                         and abs(material.get("roughnessFactor",1.)-rough)<.00001
                         and abs(material.get("metallicFactor",1.)-metal)<.00001,
                         "GLB düzenlenebilir döşeme modüllerini veya PBR yüzeylerini korumadı.")
                    counts[shade]=indices["count"]//60
                need([counts.get(i,0) for i in range(4)]==profile["tonlar"],"GLB döşeme modülleri eksik.")
            if expected.get(key)=="pencere-cam":
                primitives=glb["meshes"][node["mesh"]]["primitives"]
                need(len(primitives)==1,"Saydam pencere tek parça olmalı.")
                material=glb["materials"][primitives[0]["material"]]
                tint=material["pbrMetallicRoughness"].get("baseColorFactor",[])
                need(material.get("alphaMode")=="BLEND" and len(tint)==4 and abs(tint[3]-.23)<.00001
                     and glb["accessors"][primitives[0]["indices"]]["count"]==36,
                     "Yerel cam saydamlığını veya gerçek ağını korumadı.")
            lamp=by_lamp.get(key)
            if lamp:
                need(extra.get("aura_level_light_power")==lamp.power and extra.get("aura_level_light_color")==LIGHTS[lamp.tone]
                     and extra.get("aura_level_light_room")==lamp.room,"GLB armatürü onaylanan ışık planıyla eşleşmedi.")
            found[key]=extra.get("aura_level_kind")
        need(found==expected,"GLB onaylanan statik oda parçalarıyla eşleşmedi.")
        index=model_index(level,location_plan["locations"])
        index["oyku_sha256"]=story_sha
        index["mekan_sha256"]=level_sha
        index["glb_sha256"]=digest(snap)
        index["kaplamalar"]=floors
        index["parca_sayisi"]+=len(floors)
        if dressing is not None:
            index["doseme"]=dressing_index(dressing,verified_dress_sha)
            index["parca_sayisi"]+=len(added)
        godot_project=stage/"godot";godot_project.mkdir()
        for name in PROFILE:
            shutil.copyfile(SUPPORT/name,godot_project/name)
        (godot_project/"oyku-mekani.glb").write_bytes(snap)
        write_json(godot_project/"mekan.json",index)
        run_godot(godot_path,["res://build_level.gd"],godot_project,temp/"build-profile")
        (godot_project/"build_level.gd").unlink()
        (godot_project/"oyku-mekani.glb").unlink()
        # Fixed 60 Hz simulation, without wall-clock sync, allows checking
        # every opening and full real-body movement within the process budget.
        run_godot(godot_path,["res://verify_level.gd","--fixed-fps","60"],godot_project,temp/"verify-profile")
        write_json(stage/"mekan.json",index)
        note=("Düzenlenebilir Blender: oyku-mekani.blend\n"
              "Taşınabilir geometri: oyku-mekani.glb\n"
              "Godot: godot/project.godot\n"
              "WASD / oklar: yürü; Q / E: dön; R: başlangıca dön.\n"
              "Bu yerel deney proje dosyalarını düzenlemez.\n")
        (stage/"BASLA.txt").write_text(note,encoding="utf-8")
        # No files produced by the renderer leave the staging folder until the
        # exact re-opened game project has passed its genuine collision check.
        out.mkdir(exist_ok=False)
        shutil.copytree(stage,out,dirs_exist_ok=True)
    return index


def main():
    parser=argparse.ArgumentParser(description="Öyküye bağlı özgün oda planını incele ve yerel yürünebilir mekân üret.")
    actions=parser.add_subparsers(dest="action",required=True)
    for name in ("goster","uret"):
        command=actions.add_parser(name)
        command.add_argument("--oyku-plani",type=Path,required=True)
        command.add_argument("--mekan-plani",type=Path,required=True)
        command.add_argument("--doseme-plani",type=Path)
        if name=="uret":
            command.add_argument("--oyku-onayi",required=True)
            command.add_argument("--mekan-onayi",required=True)
            command.add_argument("--doseme-onayi")
            command.add_argument("--cikti",type=Path,required=True)
            command.add_argument("--blender",default="blender")
            command.add_argument("--godot",default="godot")
    args=parser.parse_args()
    try:
        if args.action=="goster":
            plan,raw=story_raw(args.oyku_plani)
            rooms,_,fingerprint=read_level(args.mekan_plani,plan["locations"])
            print("Onaylı üretimden önce geçit ağını ve rotayı incele.")
            for room in rooms.rooms:print(f"{room.id}: {room.location} ({room.x}, {room.y}), {room.floor}, kot {room.elevation} cm")
            for door in rooms.doors:print(f"{door.a} ↔ {door.b}: {door.width_cm} cm")
            for gate in rooms.swings:
                print(f"Hareketli kapı: {gate.a} ↔ {gate.b}, {gate.toward} odasına açılır, {gate.finish}; başlangıçta kapalı.")
            for step in (interaction_route(rooms)["adimlar"] if rooms.interlocks else []):
                print("Kilit kumandası: "+" → ".join(step["canlandir"])+" · "+step["kapi"])
            print("Örnek rota: "+" → ".join(rooms.route))
            print("Öykü onay izi: "+digest(raw))
            print("Mekân onay izi: "+fingerprint)
            if args.doseme_plani:
                dressing,_,shade_stamp=read_dressing(args.doseme_plani,rooms,level_sha=fingerprint)
                for prop in dressing.props:print(f"{prop.room} · {prop.corner}: {prop.kind}, {prop.color}, {prop.finish}, {prop.rotation}°")
                for lamp in dressing.lights:print(f"{lamp.room} · {lamp.tone} ışık, güç {lamp.power}")
                print("Döşeme onay izi: "+shade_stamp)
        else:
            index=compile_level(args.oyku_plani,args.oyku_onayi,args.mekan_plani,args.mekan_onayi,
                                args.cikti.absolute(),args.blender,args.godot,dress_file=args.doseme_plani,dress_sha=args.doseme_onayi)
            print(f'Yürünebilir yerel mekân hazır: {len(index["odalar"])} oda · {args.cikti}')
    except (ValueError,OSError,subprocess.TimeoutExpired) as exc:
        parser.exit(1,f"Mekân işlemi tamamlanamadı: {exc}\n")


if __name__=="__main__":
    main()
