"""Reviewed exact cross-package passages from one immutable original workspace."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import hmac
from math import hypot
from pathlib import Path
import re
import shutil
import tempfile

from story_cast_project import encode, regular, sha
from story_godot_export import decode, run_godot
from story_project_receipt import (
    ACTOR, DIGEST, MAX_ASSET, MAX_RECEIPT, PROVENANCE_NAME, verify_project_receipt,
)
from story_quest_passage_plan import DEPTH, ID, X
from story_quest_route_plan import option_key, text
from story_staging_plan import need, object_keys

PLAN_BYTES=32768
V4_PLAN_BYTES=24576
V3_PLAN_BYTES=12288
V2_PLAN_BYTES=8192
V1_PLAN_BYTES=4096
MAX_LINKS=6
MINIMUM_STAGING_CM=60
CLUE_GATE_CLEARANCE_CM=80
CLUE_KEYS={"paket","mekan","ad","metin","x_cm","derinlik_cm","karakter"}
TRACK_KEYS={"paket","mekan","gozlemler"}
CHOICE_KEYS={"soru","secenekler","dogru","yanlis_yanit","dogru_yanit"}
BRANCH_KEYS={"soru","secenekler","sonuclar","hatirla"}
RECALL_KEYS={"paket","mekan","yanitlar"}
DIAMOND_KEYS={"secimler","donusler"}
STATION_KEYS=(CLUE_KEYS-{"paket","mekan"})|{"tur"}
PROP_TYPES={"defter","mercek","numune"}
MIN_STATION_DISTANCE_CM=70
MAX_STATIONS_PER_ROOM=3
MAX_COPY_BYTES=95_000_000
RUNNER=Path(__file__).with_name("story_project_connector_godot")
KEYS={"surum","calisma_sha256","oyuncu","baglantilar"}
ROOM_FIELDS={"paket","mekan","ad","x_cm","derinlik_cm"}
RESOURCE_ATTR=re.compile(r'([a-z_]+)="([^"]+)"')
SCENE_TYPES={"Node","Node3D","MeshInstance3D","Skeleton3D","AnimationPlayer","BoneAttachment3D",
             "Camera3D","OmniLight3D","DirectionalLight3D","SpotLight3D","StaticBody3D","CollisionShape3D"}
SCENE_RESOURCES={"Animation","AnimationLibrary","ArrayMesh","Skin","StandardMaterial3D","ORMMaterial3D",
                 "Image","ImageTexture","BoxShape3D","ConvexPolygonShape3D","ConcavePolygonShape3D"}
TRACK_TYPES={"position_3d","rotation_3d","scale_3d","blend_shape"}
TRACK_TYPE=re.compile(r'^tracks/[0-9]+/type[ 	]*=[ 	]*"([a-z0-9_]+)"$')
RESOURCE_REF=re.compile(r'(ExtResource|SubResource)\("([^"]+)"\)')



@dataclass(frozen=True)
class Connection:
    plan_raw: bytes
    plan_sha: str
    delivery_sha: str
    trusted: dict
    files: tuple[str,...]
    data: dict


def digest_equal(a,b)->bool:
    return type(a) is str and type(b) is str and bool(DIGEST.fullmatch(a)) and bool(
        DIGEST.fullmatch(b)) and hmac.compare_digest(a,b)


def approved_file(root:Path,files:dict,key:str)->bytes:
    record=files.get(key)
    need(type(record) is dict,"Seçilen varlık orijinal teslim makbuzunda kayıtlı değil.")
    result=regular(root/key,MAX_ASSET)
    need(len(result)==record["bayt"] and digest_equal(sha(result),record["sha256"]),
         "Teslim varlığı kopyalanmadan önce değişti.")
    return result


def endpoint(value)->dict:
    object_keys(value,ROOM_FIELDS,"Bağlantı ucu")
    packet,room=value["paket"],value["mekan"]
    need(type(packet) is int and 1<=packet<=9999 and type(room) is str and ACTOR.fullmatch(room),
         "Geçit ucu onaylı paket sırası ve mekân kimliği taşımalı.")
    x,d=value["x_cm"],value["derinlik_cm"]
    need(type(x) is int and X[0]<=x<=X[1] and type(d) is int and DEPTH[0]<=d<=DEPTH[1],
         "Geçit ucu x −198…198 ve derinlik 110…210 cm arasında tam sayı ister.")
    return {"paket":packet,"mekan":room,"ad":text(value["ad"],64,"Bağlantı ucunun adı"),"x_cm":x,"derinlik_cm":d}


def inspect_plan(raw:bytes,delivery_sha,metadata,provenance,reports)->dict:
    try:
        job=decode(raw)
    except (UnicodeError,RecursionError) as error:
        raise ValueError("Bağlantı planı desteklenen UTF-8 JSON biçiminde olmalı.") from error
    version=job.get("surum") if type(job) is dict else None
    object_keys(job,KEYS|({"ipuclari"} if version in (3,4,5,6,7) else set())|({"yol"} if version==7 else set()),"Paketler arası bağlantı planı")
    need(type(version) is int and version in (1,2,3,4,5,6,7) and digest_equal(job["calisma_sha256"],delivery_sha),
         "Bağlantı planı seçilen orijinal Godot teslim makbuzuna ait değil.")
    role=job["oyuncu"]
    object_keys(role,{"paket","kimlik","tasima"},"Taşınabilir oyuncu")
    actor_id=role["kimlik"]
    need(type(role["paket"]) is int and type(actor_id) is str and ACTOR.fullmatch(actor_id) and role["tasima"] is True,
         "Sahneler arasında aynı oyuncuyu taşımak için açık kimlik ve taşıma izni gerekli.")
    links=job["baglantilar"]
    if version==1:
        need(len(raw)<=V1_PLAN_BYTES and type(links) is list and len(links)==1,
             "Sürüm 1 için bir yönlü paket geçidi ve 4 KiB sınırı gerekli.")
    else:
        limit={2:V2_PLAN_BYTES,3:V3_PLAN_BYTES,4:V4_PLAN_BYTES,5:PLAN_BYTES,6:PLAN_BYTES,7:PLAN_BYTES}[version]
        need(len(raw)<=limit,f"Bağlantı {limit//1024} KiB yerel sınırını aşıyor.")
        need(type(links) is list and (len(links)==4 if version==7 else 2<=len(links)<=MAX_LINKS),
             "Sürüm 7 tam dört yönlü geçit; düz rota 2–6 geçit kabul eder.")
    need(digest_equal(reports.get("manifest_sha256"),metadata.get("manifest_sha256")),
         "Gerçek Godot aktarım raporu seçilen teslimin proje kaydıyla eşleşmiyor.")
    packages={row["sira"]:row for row in provenance["paketler"]}
    room_rows={row["scene_id"]:row for row in metadata["locations"]}
    engine_rows={row["scene_id"]:row for row in reports["locations"]}
    actor_rows={row["id"]:row for row in metadata["characters"]}
    actor_engines={row["id"]:row for row in reports["characters"]}
    anchors={row["kimlik"]:row for row in provenance["mekan_dayanaklari"]}
    def reviewed_endpoint(part):
        ordinal,original=part["paket"],part["mekan"]
        variant=f"p{ordinal:04d}-{original}"
        batch=packages.get(ordinal,{})
        room=room_rows.get(variant,{})
        report=engine_rows.get(variant,{})
        anchor=anchors.get(original,{})
        cast=room.get("cast")
        need(variant in batch.get("sahneler",[]) and room.get("id")==original
             and room.get("project_package")==ordinal and ordinal in anchor.get("paketler",[])
             and digest_equal(room.get("project_room_sha256"),anchor.get("dayanak_sha256"))
             and type(cast) is list and cast and set(cast)<=set(batch.get("karakterler",[]))
             and set(cast)<=set(anchor.get("karakterler",[]))
             and report.get("cast_count")==len(cast)
             and digest_equal(room.get("sha256"),report.get("source_sha256")),
             "Mekân dilimi paket, kaynak dayanağı ve gerçek Godot içe aktarımıyla eşleşmiyor.")
        return {**part,"scene":variant,"cast":cast,"origin":[part["x_cm"]/100.,.16,part["derinlik_cm"]/100.]}

    checked=[]
    scenes=set()
    ids=set()
    names=set()
    for edge in links:
        object_keys(edge,{"kimlik","cikis","varis"},"Paket geçidi")
        key=edge["kimlik"]
        need(type(key) is str and ID.fullmatch(key) and key not in ids,
             "Her bağlantı kimliği benzersiz ve en çok 24 küçük Latin harfi/rakam/tire olmalı.")
        ids.add(key)
        departure,arrival=(reviewed_endpoint(endpoint(edge[end])) for end in ("cikis","varis"))
        out_name,in_name=(option_key(part["ad"]) for part in (departure,arrival))
        need(departure["paket"]!=arrival["paket"] and out_name!=in_name and
             not names.intersection({out_name,in_name}),
             "Çıkış ve varış farklı, açıkça adlandırılmış paket dilimlerinden seçilmeli.")
        names.update((out_name,in_name))
        if version!=7:
            if not checked:
                need(role["paket"]==departure["paket"],
                     "Oynanabilir kişi ilk çıkışın onaylı paketinde olmalı.")
                scenes.add(departure["scene"])
            else:
                previous=checked[-1]["varis"]
                need(departure["scene"]==previous["scene"],
                     "Sıradaki çıkış tam önceki varış diliminde olmalı; ada göre bağlantı kurulmaz.")
                need(hypot(departure["x_cm"]-previous["x_cm"],departure["derinlik_cm"]-previous["derinlik_cm"])>=MINIMUM_STAGING_CM,
                     "Ara mekândaki varış ve sonraki çıkış en az 60 cm ayrı olmalı.")
            need(arrival["scene"] not in scenes,"Aynı mekân dilimine geri dönen geçit kabul edilmez.")
            scenes.add(arrival["scene"])
        checked.append({"kimlik":key,"cikis":departure,"varis":arrival})

    layout=None
    if version==7:
        checked,layout=diamond_route(checked,job["yol"])
    departure=checked[0]["cikis"]
    need(role["paket"]==departure["paket"],"Oynanabilir kişi ilk çıkışın onaylı paketinde olmalı.")
    actor=actor_rows.get(actor_id,{})
    need(actor_id in departure["cast"] and all(actor_id not in row["varis"]["cast"] for row in checked)
         and actor.get("location")==departure["mekan"]
         and digest_equal(actor.get("sha256"),actor_engines.get(actor_id,{}).get("source_sha256")),
         "Seçilen oyuncu çıkış diliminin doğrulanmış kişisi olmalı; varışta yinelenemez.")
    data={"surum":version,"profil":f"ayri-paket-gecidi-{version}","calisma_sha256":delivery_sha,
          "oyuncu":{"paket":role["paket"],"kimlik":actor_id,"tasima":True,"ad":text(actor["name"],80,"Oyuncu adı")}}
    data["baglanti" if version==1 else "baglantilar"]=checked[0] if version==1 else checked
    if version==3:
        data["ipuclari"]=ordered_clues(job["ipuclari"],checked,actor_id,actor_rows)
    elif version in (4,5,6,7):
        data["ipuclari"]=ordered_tracks(job["ipuclari"],checked,actor_id,actor_rows,version=version,layout=layout)
    if version==7:
        data["yol"]=job["yol"]
    return data


def route_point(part):
    return part["paket"],part["mekan"]


def diamond_route(links,raw):
    object_keys(raw,DIAMOND_KEYS,"Ayrılıp birleşen rota")
    choices,rejoins=raw["secimler"],raw["donusler"]
    need(type(choices) is list and type(rejoins) is list and len(choices)==len(rejoins)==2 and
         all(type(key) is str for key in [*choices,*rejoins]),"İki ayrım ve iki dönüş geçidi açıkça seçilmeli.")
    sequence=[*choices,*rejoins]
    by_key={link["kimlik"]:link for link in links}
    need(len(set(sequence))==4 and set(sequence)==set(by_key),
         "Dört onaylı geçit ayrım ve dönüşte tam birer kez kullanılmalı.")
    split_a,split_b,return_a,return_b=(by_key[key] for key in sequence)
    start,second_start=split_a["cikis"],split_b["cikis"]
    first,second=split_a["varis"],split_b["varis"]
    first_return,second_return=return_a["cikis"],return_b["cikis"]
    join,second_join=return_a["varis"],return_b["varis"]
    need(route_point(start)==route_point(second_start) and
         route_point(first)==route_point(first_return) and route_point(second)==route_point(second_return) and
         route_point(join)==route_point(second_join) and len({route_point(x) for x in (start,first,second,join)})==4,
         "Ayrım, iki farklı dal ve tek birleşim tam dört ayrı onaylı mekân dilimi olmalı.")
    layouts=[(start,[start,second_start]),(first,[first,first_return]),
             (second,[second,second_return]),(join,[join,second_join])]
    need(all(hypot(a["x_cm"]-b["x_cm"],a["derinlik_cm"]-b["derinlik_cm"])>=MINIMUM_STAGING_CM
             for _,(a,b) in layouts),"Aynı mekândaki iki ayrım, dönüş veya varış işareti en az 60 cm ayrı olmalı.")
    return [split_a,split_b,return_a,return_b],layouts


def route_locations(value,links,layout=None):
    need(type(value) is list and len(value)==(len(layout) if layout else len(links)+1),
         "İlk, ara ve son mekâna ait onaylı ipucu sırası eksik.")
    if layout:
        for clue,(location,gates) in zip(value,layout,strict=True):
            yield clue,location,gates
        return
    selected=[links[0]["cikis"],*(edge["varis"] for edge in links)]
    for i,(clue,location) in enumerate(zip(value,selected,strict=True)):
        gates=[]
        if i>0:
            gates.append(links[i-1]["varis"])
        if i<len(links):
            gates.append(links[i]["cikis"])
        yield clue,location,gates


def station(clue,location,gates,player_id,actors):
    part=endpoint({key:clue[key] for key in ROOM_FIELDS})
    need((part["paket"],part["mekan"])==(location["paket"],location["mekan"]),
         "İpucu sırası tam onaylı mekân dilimlerini ilk varıştan sona izlemeli.")
    target=clue["karakter"]
    need(target is None or (type(target) is str and target!=player_id and target in location["cast"]
         and actors.get(target,{}).get("location")==part["mekan"]),
         "İpucu adı yalnız aynı onaylı dilimdeki başka gerçek bir kişiye bağlanabilir.")
    need(all(hypot(part["x_cm"]-gate["x_cm"],part["derinlik_cm"]-gate["derinlik_cm"])>=CLUE_GATE_CLEARANCE_CM
             for gate in gates),"İpucu aynı mekânın her onaylı eşiğinden en az 80 cm ayrı olmalı.")
    return {**part,"metin":text(clue["metin"],220,"Yerel ipucu metni"),"karakter":target,
            "sahne":location["scene"],"origin":[part["x_cm"]/100.,.16,part["derinlik_cm"]/100.]}


def ordered_clues(value,links,player_id,actors):
    clues=[]
    for clue,location,gates in route_locations(value,links):
        object_keys(clue,CLUE_KEYS,"Paket rota ipucu")
        clues.append(station(clue,location,gates,player_id,actors))
    return clues


def review_choice(raw):
    object_keys(raw,CHOICE_KEYS,"Gözlem kararı")
    choices=raw["secenekler"]
    need(type(choices) is list and len(choices)==2,"Gözlem kararında tam iki seçenek olmalı.")
    answers=[text(choice,100,"Karar seçeneği") for choice in choices]
    if option_key(answers[0])==option_key(answers[1]):
        raise ValueError("Gözlem kararı seçenekleri birbirinden farklı olmalı.")
    right=raw["dogru"]
    need(type(right) is int and right in (0,1),"Kararın dayanaklı seçeneği açıkça işaretlenmeli.")
    correct=text(raw["dogru_yanit"],220,"Dayanaklı karar yanıtı")
    wrong=text(raw["yanlis_yanit"],220,"Yeniden deneme yanıtı")
    need(option_key(correct)!=option_key(wrong),"Karar ve yeniden deneme yanıtları birbirinden farklı olmalı.")
    return {"soru":text(raw["soru"],140,"Gözlem kararı sorusu"),"secenekler":answers,
            "dogru":right,"yanlis_yanit":wrong,"dogru_yanit":correct}


def narrative_pair(raw,maximum,label):
    need(type(raw) is list and len(raw)==2,f"{label} tam iki onaylı metin içermeli.")
    result=[text(value,maximum,label) for value in raw]
    need(option_key(result[0])!=option_key(result[1]),f"{label} birbirinden farklı olmalı.")
    return result


def review_branch(raw,earlier):
    object_keys(raw,BRANCH_KEYS,"Öykü sonucu")
    remembered=raw["hatirla"]
    recall=None
    if remembered is not None:
        object_keys(remembered,RECALL_KEYS,"Önceki karar dayanağı")
        packet,room=remembered["paket"],remembered["mekan"]
        need(type(packet) is int and type(room) is str and (packet,room) in earlier,
             "Öykü yalnız daha önceki tam onaylı mekânın kararını hatırlayabilir.")
        recall={**remembered,"yanitlar":narrative_pair(remembered["yanitlar"],220,"Hatırlanan sonuç"),
                "onceki":earlier.index((packet,room))}
    return {"soru":text(raw["soru"],140,"Öykü kararı sorusu"),
            "secenekler":narrative_pair(raw["secenekler"],100,"Öykü seçeneği"),
            "sonuclar":narrative_pair(raw["sonuclar"],220,"Öykü sonucu"),"hatirla":recall}


def ordered_tracks(value,links,player_id,actors,*,version=4,layout=None):
    groups=[]
    earlier=[]
    for authored,location,gates in route_locations(value,links,layout):
        object_keys(authored,TRACK_KEYS|({"karar"} if version in (5,6,7) else set()),"Paket rota gözlemleri")
        packet,room=authored["paket"],authored["mekan"]
        need(type(packet) is int and (packet,room)==(location["paket"],location["mekan"]),
             "Gözlem grubu tam onaylı sıradaki mekâna ait olmalı.")
        samples=authored["gozlemler"]
        need(type(samples) is list and 1<=len(samples)<=MAX_STATIONS_PER_ROOM,
             "Bir mekânda açıkça sıralanmış 1–3 yerel gözlem olmalı.")
        observed=[]
        for original in samples:
            object_keys(original,STATION_KEYS,"Yerel gözlem")
            shape=original["tur"]
            need(type(shape) is str and shape in PROP_TYPES,
                 "Yerel gözlem nesnesi defter, mercek veya numune olabilir.")
            current=station({**original,"paket":packet,"mekan":room},location,gates,player_id,actors)
            need(all(hypot(current["x_cm"]-other["x_cm"],current["derinlik_cm"]-other["derinlik_cm"])
                         >=MIN_STATION_DISTANCE_CM for other in observed),
                 "Aynı mekândaki gözlem noktaları en az 70 cm ayrı olmalı.")
            observed.append({**current,"tur":shape})
        group={"paket":packet,"mekan":room,"sahne":location["scene"],"gozlemler":observed}
        if version==5:
            group["karar"]=review_choice(authored["karar"])
        elif version in (6,7):
            # In a diamond only the split is known to have been visited by
            # both paths. A later scene never recalls a room that may be skipped.
            group["karar"]=review_branch(authored["karar"],earlier[:1] if layout else earlier)
        groups.append(group)
        earlier.append((packet,room))
    return groups


def connection_edges(data:dict)->list[dict]:
    return [data["baglanti"]] if data["surum"]==1 else data["baglantilar"]


def prepare(root:Path,delivery_sha:str,raw:bytes,onay:str|None=None)->Connection:
    plan_sha=sha(raw)
    if onay is not None:
        need(digest_equal(plan_sha,onay),"Bağlantı planı onay izi dosyayla eşleşmiyor.")
    need(1<=len(raw)<=PLAN_BYTES,"Bağlantı planı 32 KiB sınırını aşıyor.")
    proof=verify_project_receipt(root,delivery_sha)
    files=proof["dosyalar"]
    metadata,provenance,reports=(decode(approved_file(root,files,part))
        for part in ("aura-story.json",PROVENANCE_NAME,"godot-aktarim.json"))
    data=inspect_plan(raw,delivery_sha,metadata,provenance,reports)
    names=set()
    for edge in connection_edges(data):
        for role in ("cikis","varis"):
            part=edge[role]
            names.add(f"mekanlar/{part['scene']}.tscn")
            names.update(f"karakterler/{actor}.tscn" for actor in part["cast"])
    need(all(name in files for name in names) and sum(files[name]["bayt"] for name in names)<=MAX_COPY_BYTES,
         "Seçilen geçidin bağımsız varlıkları eksik veya yerel 95 MB bütçesini aşıyor.")
    return Connection(raw,plan_sha,delivery_sha,files,tuple(sorted(names)),data)


def vetted_scene(raw:bytes,relative:str,names:set[str])->None:
    scene=raw.decode("utf-8")
    need(scene.startswith("[gd_scene "),"Yalnız yerel Godot metin sahneleri kullanılabilir.")
    ext_paths=set()
    ext_ids=set()
    sub_ids=set()
    existing=set()
    for line in scene.splitlines():
        stripped=line.strip()
        if stripped.startswith(("[ext_resource ","[sub_resource ","[node ")):
            attributes=dict(RESOURCE_ATTR.findall(stripped))
            kind=attributes.get("type","")
            if stripped.startswith("[node "):
                need(not kind or kind in SCENE_TYPES,
                     "Geçitte üretim sahnesi dışında çalışan düğüm kullanılamaz.")
            else:
                identifier=attributes.get("id","")
                need(bool(identifier) and identifier not in existing,
                     "Sahne kaynak kimliği boş veya tekrar edilmiş.")
                existing.add(identifier)
                if stripped.startswith("[ext_resource "):
                    url=attributes.get("path","")
                    need(relative.startswith("mekanlar/") and kind=="PackedScene"
                         and url.startswith("res://karakterler/") and url[6:] in names and url not in ext_paths,
                         "Mekân yalnız kendi onaylı yerel karakter sahnelerine başvurabilir.")
                    ext_paths.add(url);ext_ids.add(identifier)
                else:
                    need(kind in SCENE_RESOURCES,"Geçit önizlemesi yalnız tanınan sabit sanat kaynaklarını açar.")
                    sub_ids.add(identifier)
        elif stripped.startswith("[connection") or re.match(r"^(?:script|autoplay)\s*=",stripped):
            raise ValueError("Geçit önizlemesi sahne komutu, özel sinyal veya otomatik klip çalıştırmaz.")
        elif stripped.startswith("tracks/") and "/type" in stripped.partition("=")[0]:
            chosen=TRACK_TYPE.fullmatch(stripped)
            need(chosen is not None and chosen.group(1) in TRACK_TYPES,
                 "Geçit klipleri yalnız taşınabilir iskelet ve yüz şekli izleri taşıyabilir.")
    for ref,identifier in RESOURCE_REF.findall(scene):
        need(identifier in (ext_ids if ref=="ExtResource" else sub_ids),
             "Sahnedeki bir kaynak onaylı sınırın dışında.")
    expected={"res://"+file for file in names} if relative.startswith("mekanlar/") else set()
    need(ext_paths==expected,"Mekânın gerçek yerel karakter bağımlılıkları onaylanan dilim kadrosuyla eşleşmiyor.")


def export(root:Path,selection:Connection,target:Path,engine:str,*,decor=None,lighting=None,blender_executable="blender")->Path:
    target=target.absolute()
    need(not target.exists() and not target.is_symlink() and target.parent.is_dir(),
         "Çıktı yeni bir klasör olmalı; kaynak teslim değiştirilmez.")
    with tempfile.TemporaryDirectory(prefix=".aura-paket-gecidi-",dir=target.parent) as temp:
        sandbox=Path(temp)
        project=sandbox/"gecit";project.mkdir()
        (project/"mekanlar").mkdir();(project/"karakterler").mkdir()
        local_cast={f"mekanlar/{endpoint['scene']}.tscn":
                    {f"karakterler/{actor}.tscn" for actor in endpoint["cast"]}
                    for edge in connection_edges(selection.data)
                    for endpoint in (edge["cikis"],edge["varis"])}
        for key in selection.files:
            raw=approved_file(root,selection.trusted,key)
            vetted_scene(raw,key,local_cast.get(key,set()))
            (project/key).write_bytes(raw)
        for file in ("project.godot","review.tscn","review.gd","verify.gd"):
            shutil.copyfile(RUNNER/file,project/file)
        (project/"gecit-onayli.json").write_bytes(selection.plan_raw)
        metadata={**selection.data,"baglanti_sha256":selection.plan_sha,
                  "paket_dosyalar":{key:selection.trusted[key] for key in selection.files}}
        if decor is not None:
            from story_observation_installation import materialize_ledgers
            metadata["defter_dekoru"]=materialize_ledgers(decor,project,sandbox,engine,blender_executable)
        if lighting is not None:
            from story_route_lighting import materialize_lighting
            metadata["sahne_isigi"]=materialize_lighting(lighting,project,sandbox,engine,blender_executable)
        (project/"gecit-inceleme.json").write_bytes(encode(metadata))
        run_godot(engine,["res://verify.gd"],project,sandbox/"isolated")
        need(not target.exists() and not target.is_symlink(),"Mevcut klasörün üzerine yazılmaz.")
        project.rename(target)
    return target


def main():
    parser=argparse.ArgumentParser(description="Onaylı bağımsız paket dilimleri arasındaki yerel geçitleri incele.")
    sub=parser.add_subparsers(dest="action",required=True)
    for action in ("goster","uret"):
        mode=sub.add_parser(action)
        mode.add_argument("--calisma",type=Path,required=True)
        mode.add_argument("--teslim-onayi",required=True)
        mode.add_argument("--plan",type=Path,required=True)
        mode.add_argument("--defter-dekoru",type=Path,help="Seçili defter gözlemlerinin ayrı yerel dekor planı.")
        mode.add_argument("--sahne-isigi",type=Path,help="Seçili gözlemlerle değişen ayrı yerel sahne ışığı.")
        if action=="uret":
            mode.add_argument("--onay",required=True)
            mode.add_argument("--cikti",type=Path,required=True)
            mode.add_argument("--godot",default="godot")
            mode.add_argument("--dekor-onayi",help="Defter dekoru dosyasının ayrı SHA-256 onayı.")
            mode.add_argument("--isik-onayi",help="Sahne ışığı dosyasının ayrı SHA-256 onayı.")
            mode.add_argument("--blender",default="blender")
    args=parser.parse_args()
    try:
        raw=regular(args.plan,PLAN_BYTES)
        selection=prepare(args.calisma,args.teslim_onayi,raw,getattr(args,"onay",None))
        decor=None
        decor_approval=getattr(args,"dekor_onayi",None)
        if args.defter_dekoru is not None:
            from story_observation_installation import PLAN_BYTES as DECOR_LIMIT, inspect_installations
            need(args.action=="goster" or decor_approval is not None,"Defter dekoru için ayrı onay izi gerekli.")
            decor=inspect_installations(regular(args.defter_dekoru,DECOR_LIMIT),selection.data,selection.plan_sha,decor_approval)
        else:
            need(decor_approval is None,"Onay izi verilirse ayrı defter dekoru dosyası da seçilmeli.")
        lighting=None
        light_approval=getattr(args,"isik_onayi",None)
        if args.sahne_isigi is not None:
            from story_route_lighting import PLAN_BYTES as LIGHT_LIMIT, inspect_lighting
            need(args.action=="goster" or light_approval is not None,"Sahne ışığı için ayrı onay izi gerekli.")
            lighting=inspect_lighting(regular(args.sahne_isigi,LIGHT_LIMIT),selection.data,selection.plan_sha,light_approval)
        else:
            need(light_approval is None,"Onay izi verilirse ayrı sahne ışığı dosyası da seçilmeli.")
        print(f"Bağlantı planı onay izi: {selection.plan_sha}")
        if decor is not None:
            print(f"Defter dekoru onay izi: {decor.digest}")
            if args.action=="goster":print(encode({"defterler":decor.slots}).decode().strip())
        if lighting is not None:
            print(f"Sahne ışığı onay izi: {lighting.digest}")
            if args.action=="goster":print(encode({"mekanlar":lighting.rooms}).decode().strip())
        if args.action=="goster":
            print(encode(selection.data).decode().strip())
        else:
            engine=shutil.which(args.godot)
            need(engine,"Kurulu yerel Godot bulunamadı; kurulum yapılmadı.")
            location=(export(args.calisma,selection,args.cikti,engine) if decor is None and lighting is None else
                      export(args.calisma,selection,args.cikti,engine,decor=decor,lighting=lighting,
                             blender_executable=args.blender))
            print(f"Ayrı geçit incelemesi doğrulandı: {location / 'project.godot'}")
        print("Orijinal paketler değiştirilmedi; başka sahneler bağlanmadı.")
    except (OSError,ValueError,TypeError,KeyError,RecursionError) as error:
        parser.exit(1,f"Paket geçidi hazırlanamadı: {error}\n")


if __name__=="__main__":
    main()
