"""Paired local AURA portrait deliverable under one measured native camera rig."""
from __future__ import annotations

import math
from pathlib import Path
import tempfile

import story_portrait_review_sheets as single

PAIR_RECEIPT = "aura-portre-cifti.json"
PAIR_PROFILE = "ortak-kadraj-portre-1"
PAIR_VIEWS = (("once", "Önce"), ("sonra", "Sonra"))
MAX_PAIR_RECEIPT = 14_000
Q = 1_000_000


def quantize(values):
    return [round(x*Q) for x in values]


def bound_vector(value, count, bound):
    return type(value) is list and len(value)==count and all(type(x) is int and abs(x)<=bound for x in value)


def length(vector):
    return math.sqrt(sum(x*x for x in vector))


def direction(degrees):
    h=math.radians(degrees)
    return (math.sin(h),-math.cos(h),0.),(math.cos(h),math.sin(h),0.)


def camera_origin(target, scale, degrees):
    facing,_=direction(degrees)
    return [target[i]+scale*(2.35*facing[i]+(.10 if i==2 else 0.)) for i in range(3)]


def lights_spec(target, scale, degrees, form):
    # Offset, watts and size are normalized to the exact common optical
    # scale. Both scenes receive the same area light assignments in the same order.
    view,right=direction(degrees)
    span=scale/1.64
    energy=(span/.22)**2
    rules=(
        (1.35,-1.9 if form else -.95,.95,22.,.45 if form else 1.65,(1.,.945,.89)),
        (.88,1.3,.20,4. if form else 10.,1.2,(.86,.93,1.)),
        (-1.1,.55,1.25,16.,.86,(.89,.94,1.)),
    )
    return [(tuple(target[i]+span*(front*view[i]+side*right[i]+(rise if i==2 else 0.)) for i in range(3)),
             power*energy,size*span,color) for front,side,rise,power,size,color in rules]


def shared_crop(boxes):
    """Match both head envelope bounds without silently aligning each face."""
    if len(boxes)!=2 or any(len(box)!=2 or any(len(edge)!=3 for edge in box) for box in boxes):
        raise ValueError("Ortak kadraj için iki ölçülmüş portre kutusu gerekli.")
    if not all(math.isfinite(x) and -3.<x<3. for box in boxes for edge in box for x in edge):
        raise ValueError("Portre kutusu ölçülen yerel alanın dışında.")
    if any(not all(a<b for a,b in zip(*box,strict=True)) for box in boxes):
        raise ValueError("Portre kutusu geçerli bir yerel hacim değil.")
    lo=[min(box[0][i] for box in boxes) for i in range(3)]
    hi=[max(box[1][i] for box in boxes) for i in range(3)]
    center=[(a+b)/2 for a,b in zip(lo,hi,strict=True)]
    span=[b-a for a,b in zip(lo,hi,strict=True)]
    if not all(.08<x<.52 for x in span) or not abs(center[0])<.17 or not .63<center[2]<2.49:
        raise ValueError("İki portre aynı sınırlı baş kadrajında karşılaştırılamıyor.")
    # Covers both ears and the full hair silhouette in all six angles.
    # Because the rig includes a shallow camera rise, keep the projection's
    # worst vertical reach as well as horizontal extent.
    horizontal=math.hypot(span[0],span[1])
    safe_projected=max(horizontal,span[2]+(.10/2.35)*horizontal)
    quantized=quantize(center)
    return quantized,round(safe_projected*1.23*Q)


def compare_q(expected,observed,tolerance=9):
    return len(expected)==len(observed) and all(abs(x-y)<=tolerance for x,y in zip(expected,observed,strict=True))


def inspect_alignment(value):
    setup=single.closed(value,["hedef_um","olcek_um","kameralar"],"Ortak portre kadrajı")
    focal=setup["hedef_um"]
    scale=setup["olcek_um"]
    views=setup["kameralar"]
    single.check(bound_vector(focal,3,3*Q) and abs(focal[0])<170_000 and 630_000<focal[2]<2_490_000
                 and type(scale) is int and 140_000<=scale<=990_000
                 and type(views) is list and len(views)==len(single.VIEWS),
                 "Ortak portre kadrajının ölçeği, hedefi veya açı listesi geçersiz.")
    xyz=[n/Q for n in focal]
    optics=scale/Q
    for view,(identity,_,_,angle) in zip(views,single.VIEWS,strict=True):
        view=single.closed(view,["kimlik","matris_q","isiklar"],"Ortak portre görünümü")
        matrix=view["matris_q"]
        single.check(view["kimlik"]==identity and bound_vector(matrix,16,6*Q) and
                     matrix[12:]==[0,0,0,Q] and type(view["isiklar"]) is list and len(view["isiklar"])==3,
                     "Ortak portre görünümünün açı ve kamera matrisi geçersiz.")
        xyz_matrix=[matrix[i] for i in (3,7,11)]
        expected=quantize(camera_origin(xyz,optics,angle))
        single.check(compare_q(expected,xyz_matrix),"Kamera konumu ortak fiziksel kadraja uymuyor.")
        cols=[[matrix[i]/Q for i in (c,c+4,c+8)] for c in range(3)]
        dot=lambda a,b: sum(x*y for x,y in zip(a,b,strict=True))
        cross=lambda a,b:[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
        delta=[a/Q-b for a,b in zip(xyz_matrix,xyz,strict=True)]
        forward=[x/length(delta) for x in delta]
        upright=direction(angle)[1]
        single.check(all(abs(length(column)-1.)<.00002 for column in cols) and
                     all(abs(dot(cols[i],cols[j]))<.00002 for i,j in ((0,1),(0,2),(1,2))) and
                     all(abs(a-b)<.00002 for a,b in zip(cross(cols[0],cols[1]),cols[2],strict=True)) and
                     all(abs(a-b)<.00002 for a,b in zip(cols[2],forward,strict=True)) and
                     all(abs(a-b)<.00002 for a,b in zip(cols[0],upright,strict=True)),
                     "Portre kamera yönü ortak hedefe veya dik kadraja uymuyor.")
        predicted=lights_spec(xyz,optics,angle,identity=="on-bicim")
        for lamp,(light_pos,power,size,_) in zip(view["isiklar"],predicted,strict=True):
            lamp=single.closed(lamp,["konum_um","guc_q","boyut_um"],"Ortak portre ışığı")
            single.check(bound_vector(lamp["konum_um"],3,5*Q) and compare_q(quantize(light_pos),lamp["konum_um"])
                         and type(lamp["guc_q"]) is int and abs(round(power*Q)-lamp["guc_q"])<=80
                         and type(lamp["boyut_um"]) is int and abs(round(size*Q)-lamp["boyut_um"])<=9,
                         "Ortak inceleme ışıkları aynı kurguya uymuyor.")
    return setup


def source_pair(before,after):
    single.check(before.actor==after.actor and before.story==after.story,
                 "İki sürüm aynı karakterin aynı onaylı öyküsüne ait olmalı.")
    single.check(before.paths[0].parent.resolve()!=after.paths[0].parent.resolve() and
                 before.manifest!=after.manifest and before.glb!=after.glb,
                 "Karşılaştırma için içerikleri farklı iki onaylı portre sürümü seç.")


def pair_record(provenance,receipt):
    return {"makbuz_sha256":receipt,"bildirim_sha256":provenance["bildirim_sha256"],
            "glb_sha256":provenance["glb_sha256"]}


def substantial_rgb_change(old_rows,new_rows):
    """Ignore file metadata, single-pixel outliers and very small quantization jitter."""
    total=0
    for old,new in zip(old_rows,new_rows,strict=True):
        if old==new:
            continue
        for start in range(0,len(old),3):
            if (abs(old[start]-new[start])>=8 or abs(old[start+1]-new[start+1])>=8 or
                abs(old[start+2]-new[start+2])>=8):
                total+=1
                if total>=72:
                    return True
    return False


def visible_distinction(first:Path,last:Path,before,after):
    pairs=zip(before["kareler"],after["kareler"],strict=True)
    for (identity,name,_,_),(old,new) in zip(single.VIEWS,pairs,strict=True):
        if old["sha256"]==new["sha256"]:
            continue
        _,old_rgb,_=single.image_file(first/name,single.WIDTH,single.HEIGHT,identity)
        _,new_rgb,_=single.image_file(last/name,single.WIDTH,single.HEIGHT,identity)
        if substantial_rgb_change(old_rgb,new_rgb):
            return True
    return False


def publish_pair(before,after,target:Path,executable:str):
    source_pair(before,after)
    absolute=single.prepare_output((before,after),target)
    parent=absolute.parent
    with tempfile.TemporaryDirectory(prefix=".aura-portre-cifti-",dir=parent) as isolated:
        staging=Path(isolated)
        profile=staging/"blender-profili"
        root=staging/"teslim"
        root.mkdir()
        profile.mkdir()
        children={}
        inputs={}
        for (edition,_),selected in zip(PAIR_VIEWS,(before,after),strict=True):
            model=staging/f"{edition}.glb"
            model.write_bytes(selected.portable)
            output=root/edition
            output.mkdir()
            children[edition]=output
            inputs[edition]=model
        renderer_proof=staging/"olculen.json"
        single.blender_run(("--cift",str(inputs["once"]),str(inputs["sonra"]),before.actor,
                            str(children["once"]),str(children["sonra"]),str(renderer_proof)),
                           executable,profile,280,b"AURA_PORTRE_CIFTI_OK")
        native=single.closed(single.decode(single.regular(renderer_proof,MAX_PAIR_RECEIPT)),
                             ["once","sonra"],"Blender ortak kamera ölçümü")
        alignment=inspect_alignment(native["once"])
        single.check(alignment==inspect_alignment(native["sonra"]),
                     "İki Blender sahnesi farklı kamera veya ışık ayarıyla açıldı; çıktı verilmedi.")
        records={}
        full=[]
        for (edition,label),selected in zip(PAIR_VIEWS,(before,after),strict=True):
            out=children[edition]
            receipt=single.finish_pack(selected,out,label=label)
            value=single.verify_receipt(out,receipt)
            records[edition]=pair_record(value["kaynak"],receipt)
            full.append(value)
        single.check(visible_distinction(children["once"],children["sonra"],*full),
                     "Bu iki sürümün ortak kadrajda görünür kare farkı yok; çıktı verilmedi.")
        for selected in before,after:
            single.assert_source_preserved(selected)
        final={"surum":1,"profil":PAIR_PROFILE,"karakter":before.actor,"oyku_sha256":before.story,
               **records,"kadraj":alignment}
        raw=single.encode(final)
        single.check(len(raw)<=MAX_PAIR_RECEIPT,"Ortak kadraj inceleme makbuzu dosya sınırını aştı.")
        (root/PAIR_RECEIPT).write_bytes(raw)
        single._new_output(root,absolute)
    return single.sha(raw)


def verify_pair(folder:Path,approval:str):
    single.known_dir(folder)
    single.check({entry.name for entry in folder.iterdir()}=={PAIR_RECEIPT,"once","sonra"},
                 "Portre çiftinde eksik, ek veya yeniden adlandırılmış çıktı var.")
    raw=single.regular(folder/PAIR_RECEIPT,MAX_PAIR_RECEIPT)
    single.check(single.match_sha(approval) and single.sha(raw)==approval,"Portre çiftinin tam onay izi eşleşmiyor.")
    value=single.closed(single.decode(raw),["surum","profil","karakter","oyku_sha256","once","sonra","kadraj"],
                        "Ortak kadraj makbuzu")
    single.check(type(value["surum"]) is int and value["surum"]==1 and value["profil"]==PAIR_PROFILE and
                 isinstance(value["karakter"],str) and single.ID.fullmatch(value["karakter"]) is not None and
                 single.match_sha(value["oyku_sha256"]),"Ortak kadraj makbuzu sürümü veya öyküsü geçersiz.")
    inspect_alignment(value["kadraj"])
    variants=[]
    for edition,_ in PAIR_VIEWS:
        expected=single.closed(value[edition],["makbuz_sha256","bildirim_sha256","glb_sha256"],"Portre sürüm izi")
        single.check(all(single.match_sha(digest) for digest in expected.values()),"Portre sürüm izi geçersiz.")
        pack=single.verify_receipt(folder/edition,expected["makbuz_sha256"])
        data=pack["kaynak"]
        single.check(expected==pair_record(data,expected["makbuz_sha256"]) and
                     data["karakter"]==value["karakter"] and data["oyku_sha256"]==value["oyku_sha256"],
                     "Kareler, ortak kadraj makbuzundaki oyuncu, öykü ve sürümle eşleşmiyor.")
        variants.append(pack)
    single.check(all(value["once"][field]!=value["sonra"][field]
                     for field in ("bildirim_sha256","glb_sha256","makbuz_sha256")) and
                 visible_distinction(folder/"once",folder/"sonra",*variants),
                 "Makbuzdaki iki ayrı portre sürümü aynı çıktı olamaz.")
    return value


def add_commands(cmds):
    create=cmds.add_parser("cift-uret", help="Aynı portreyi ortak kamera ve ışıklarla karşılaştır.")
    for edition,_ in PAIR_VIEWS:
        create.add_argument(f"--{edition}-paket",type=Path,required=True)
        create.add_argument(f"--{edition}-bildirim-onayi",required=True)
    create.add_argument("--karakter",required=True)
    create.add_argument("--oyku",type=Path,required=True)
    create.add_argument("--cikti",type=Path,required=True)
    create.add_argument("--blender",default="blender")
    check=cmds.add_parser("cift-dogrula",help="İki özgün makbuzu ve ortak kadrajı çevrimdışı doğrula.")
    check.add_argument("--inceleme",type=Path,required=True)
    check.add_argument("--makbuz-onayi",required=True)


def run_command(args):
    if args.action=="cift-dogrula":
        verify_pair(args.inceleme,args.makbuz_onayi)
        print("İki ayrı portre ve ortak kadraj makbuzu Blender açılmadan doğrulandı.")
    else:
        first=single.select(args.once_paket,args.karakter,args.once_bildirim_onayi,args.oyku)
        last=single.select(args.sonra_paket,args.karakter,args.sonra_bildirim_onayi,args.oyku)
        engine=single.shutil.which(args.blender)
        single.check(engine is not None,"Kurulu yerel Blender çalıştırıcısını --blender ile seç.")
        result=publish_pair(first,last,args.cikti,engine)
        print(f"Ortak portre kadrajı makbuzu (SHA-256): {result}")
