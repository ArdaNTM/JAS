"""Recoverable geometric face-ray depth comparison on an exact AURA pair."""
from __future__ import annotations

from html import escape
from pathlib import Path
import tempfile

import story_portrait_review_sheets as single
import story_portrait_review_sheets_pair as pair
from story_portrait_review_sheets_depth_map import (
    MAP_BYTES, PALETTE, RAY_BYTES, THRESHOLD, _STATS, decode_map, decode_rays, delta,
    encode_map, overlay, overlay_rows, statistics,
)
from story_portrait_review_sheets_png import HEIGHT, WIDTH, MAX_PNG, read_rgb
from story_portrait_review_sheets_silhouette import pairs_inputs, proof_inventory

PROFILE="ortak-kadraj-derinlik-1"
RECEIPT="aura-portre-derinlik.json"
INDEX="derinlik-inceleme.html"
MAX_JSON=20_000
MAX_HTML=27_000
TOP=("surum","profil","cift_sha256","karakter","oyku_sha256","once_glb_sha256",
     "sonra_glb_sha256","genislik","yukseklik","birim","esik_q","gorunumler")
VIEW=("kimlik",*_STATS,"goruntu","veri")


def filenames(i:int):
    return f"{i:02}-derinlik.png",f"{i:02}-derinlik.i16"


def record(name:str,content:bytes):
    return {"dosya":name,"bayt":len(content),"sha256":single.sha(content)}


def digest_fields(first,second):
    # Dict ordering has no semantic authority and bool is not an allowed int.
    return single.encode(dict(sorted(first.items())))==single.encode(dict(sorted(second.items())))


def report_content(pair_receipt,source_sha,views):
    return {"surum":1,"profil":PROFILE,"cift_sha256":source_sha,"karakter":pair_receipt["karakter"],
            "oyku_sha256":pair_receipt["oyku_sha256"],"once_glb_sha256":pair_receipt["once"]["glb_sha256"],
            "sonra_glb_sha256":pair_receipt["sonra"]["glb_sha256"],"genislik":WIDTH,"yukseklik":HEIGHT,
            "birim":"0.1mm","esik_q":THRESHOLD,"gorunumler":views}


def delta_number(n:int):
    sign="−" if n<0 else ""
    whole,sub=divmod(abs(n),10)
    return f"{sign}{whole},{sub} mm"


def render_index(proof):
    def swatch(key,text):
        r,g,b=PALETTE[key]
        return f'<span><i style="background:rgb({r} {g} {b});"></i>{text}</span>'
    cards=[]
    for view,(_,_,label,_) in zip(proof["gorunumler"],single.VIEWS,strict=True):
        counts=[("Aynı ışını iki yüz de kesti",f'{view["ortak"]:,} piksel'.replace(",",".")),
                ("Eşik içinde",f'{view["sabit"]:,}'.replace(",",".")),
                ("Kameraya yaklaşan",f'{view["yaklasan"]:,}'.replace(",",".")),
                ("Kameradan uzaklaşan",f'{view["uzaklasan"]:,}'.replace(",",".")),
                ("Ortanca işaretli fark",delta_number(view["ortanca_q"])),
                ("En büyük yaklaşma",delta_number(view["en_yakin_q"])),
                ("En büyük uzaklaşma",delta_number(view["en_uzak_q"])),
                ("Yalnız önce / yalnız sonra",f'{view["yalniz_once"]} / {view["yalniz_sonra"]}')]
        body="".join(f"<dt>{key}</dt><dd>{value}</dd>" for key,value in counts)
        name=view["goruntu"]["dosya"]
        cards.append(f'<section><h2>{label}</h2><img src="{name}" width="320" height="320" alt="{label} · yüz derinliği">'
                     f'<dl>{body}</dl></section>')
    legend="".join(swatch(key,text) for key,text in (
        ("yaklasan3","Kameraya yaklaştı"),("uzaklasan3","Kameradan uzaklaştı"),
        ("sabit","Fark 0,3 mm altında"),("yalniz_once","Yalnız önceki yüz"),
        ("yalniz_sonra","Yalnız sonraki yüz")))
    return ("""<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>AURA portre derinlik incelemesi</title>
<style>body{max-width:70rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr));gap:.9rem}
section{margin:0;border:1px solid #71859c;padding:.6rem}img{display:block;width:min(100%,320px);height:auto}
dl{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.22rem .5rem}dd{margin:0;text-align:right}
.legend{display:flex;flex-wrap:wrap;gap:.55rem .9rem}.legend i{display:inline-block;width:1em;height:1em;margin-inline-end:.28em}
@media (forced-colors:active){section{border-color:CanvasText}}</style>
<h1>Ortak kadrajda geometrik yüz derinliği</h1>
""" + f"<p>Seçilen karakter: {escape(proof['karakter'])}.</p>" + """
<p>Aynı kamera ışınının iki gerçek yüz ağına ilk çarptığı yeri karşılaştırır.
Bu ölçüm aynı köşenin hareketini, saçın örtmesini, cilt parlaklığını veya fiziksel kamerayla ölçümü göstermez.</p>
<p>Sıcak renk yaklaşma, soğuk renk uzaklaşma; koyu renk farkın daha büyük olduğunu gösterir.
Ölçü adımı 0,1 mm, rapor eşiği 0,3 mm’dir.</p>
""" + f'<p class="legend">{legend}</p><main>{"".join(cards)}</main></html>\n').encode()


def new_views(rays:Path,output:Path):
    expected={f"{edition}-{i:02}.ray" for edition,_ in pair.PAIR_VIEWS for i in range(1,len(single.VIEWS)+1)}
    single.check({entry.name for entry in rays.iterdir()}==expected,"Blender beklenen yüz derinliği örneklerini üretmedi.")
    views=[]
    all_values=[]
    for i,(identity,_,_,_) in enumerate(single.VIEWS,start=1):
        paths=[rays/f"{edition}-{i:02}.ray" for edition,_ in pair.PAIR_VIEWS]
        first,last=[decode_rays(single.regular(path,RAY_BYTES)) for path in paths]
        diff=delta(first,last)
        data=encode_map(diff)
        image=overlay(diff)
        image_name,data_name=filenames(i)
        (output/image_name).write_bytes(image)
        (output/data_name).write_bytes(data)
        views.append({"kimlik":identity,**statistics(diff),
                      "goruntu":record(image_name,image),"veri":record(data_name,data)})
        all_values.append(data)
    lights_same(all_values)
    return views


def lights_same(values):
    single.check(values[0]==values[-1],"Aynı ön kadrajda farklı ışık derinlik katmanını değiştiremez.")


def publish(shared_path:Path,approved:str,before:Path,after:Path,story:Path,target:Path,engine:str):
    original=proof_inventory(shared_path)
    shared=pair.verify_pair(shared_path,approved)
    editions=pairs_inputs(shared,before,after,story)
    absolute=single.prepare_output(editions,target)
    single.check(not absolute.parent.is_relative_to(shared_path.resolve()),
                 "Derinlik raporu onaylı ortak kadraj klasörünün dışında hazırlanmalı.")
    with tempfile.TemporaryDirectory(prefix=".aura-portre-derinlik-",dir=absolute.parent) as temp:
        staging=Path(temp)
        profile=staging/"blender-profili"
        output=staging/"teslim"
        rays=staging/"derinlikler"
        for folder in (profile,output,rays):
            folder.mkdir()
        sources=[]
        for (edition,_),selected in zip(pair.PAIR_VIEWS,editions,strict=True):
            model=staging/f"{edition}.glb"
            model.write_bytes(selected.portable)
            sources.append(str(model))
        setup=staging/"onayli-kamera.json"
        setup.write_bytes(single.encode(shared["kadraj"]))
        single.blender_run(("--derinlik",*sources,shared["karakter"],str(setup),str(rays)),
                           engine,profile,150,b"AURA_PORTRE_DERINLIK_OK")
        manifest=report_content(shared,approved,new_views(rays,output))
        raw=single.encode(manifest)
        html=render_index(manifest)
        single.check(len(raw)<=MAX_JSON and len(html)<=MAX_HTML,"Derinlik raporu dosya sınırlarını aştı.")
        (output/RECEIPT).write_bytes(raw)
        (output/INDEX).write_bytes(html)
        for edition in editions:
            single.assert_source_preserved(edition)
        single.check(proof_inventory(shared_path)==original,"Onaylı portre çiftinin kaynak dosyaları değişti.")
        single._new_output(output,absolute)
    return single.sha(raw)


def checked_angle(root:Path,item,identity,i):
    view=single.closed(item,VIEW,"Derinlik görünümü")
    single.check(view["kimlik"]==identity,"Portre derinlik açıları onaylı sırada değil.")
    result={}
    image_name,data_name=filenames(i)
    for field,name,limit in (("goruntu",image_name,MAX_PNG),("veri",data_name,MAP_BYTES)):
        asset=single.closed(view[field],["dosya","bayt","sha256"],"Portre derinlik dosyası")
        single.check(asset["dosya"]==name,"Derinlik dosyasının adı onaylı düzenle eşleşmiyor.")
        body=single.regular(root/name,limit)
        single.check(digest_fields(record(name,body),asset),"Portre derinlik dosyasının tam izi değişmiş.")
        result[field]=body
    values=decode_map(result["veri"])
    nums={key:view[key] for key in _STATS}
    single.check(digest_fields(nums,statistics(values)),"Portre derinlik sayıları onaylı nicel tabloyla eşleşmiyor.")
    seen=read_rgb(result["goruntu"],WIDTH,HEIGHT)
    single.check(seen==overlay_rows(values),"Portre derinlik görüntüsü aynı ölçü tablosundan üretilmemiş.")
    return result["veri"]


def verify(folder:Path,digest:str,pair_path:Path,approval:str):
    single.known_dir(folder)
    names={RECEIPT,INDEX,*(name for i in range(1,len(single.VIEWS)+1) for name in filenames(i))}
    single.check({entry.name for entry in folder.iterdir()}==names,
                 "Derinlik incelemesi sabit teslim dosyalarının tamamını gerektirir.")
    raw=single.regular(folder/RECEIPT,MAX_JSON)
    single.check(single.match_sha(digest) and single.sha(raw)==digest,"Derinlik raporu onaylanan tam ize uymuyor.")
    value=single.closed(single.decode(raw),TOP,"Derinlik makbuzu")
    shared=pair.verify_pair(pair_path,approval)
    views=value["gorunumler"]
    expected=report_content(shared,approval,views)
    wanted={k:v for k,v in expected.items() if k!="gorunumler"}
    observed={k:v for k,v in value.items() if k!="gorunumler"}
    single.check(digest_fields(wanted,observed) and type(views) is list and len(views)==len(single.VIEWS),
                 "Derinlik raporu aynı onaylı ortak kadraj, karakter ve sürümlere ait değil.")
    maps=[checked_angle(folder,entry,identity,i) for i,((identity,_,_,_),entry)
          in enumerate(zip(single.VIEWS,views,strict=True),start=1)]
    lights_same(maps)
    single.check(single.regular(folder/INDEX,MAX_HTML)==render_index(value),
                 "Derinlik inceleme sayfası aynı rapordan hazırlanmamış.")
    return value


def add_commands(cmds):
    create=cmds.add_parser("derinlik-uret",help="Onaylı ortak kadrajda gerçek yüz derinliğini karşılaştır.")
    create.add_argument("--once-paket",type=Path,required=True)
    create.add_argument("--sonra-paket",type=Path,required=True)
    create.add_argument("--oyku",type=Path,required=True)
    create.add_argument("--cikti",type=Path,required=True)
    create.add_argument("--blender",default="blender")
    confirm=cmds.add_parser("derinlik-dogrula",help="Derinlik tablosu ve özetini Blender açmadan doğrula.")
    confirm.add_argument("--inceleme",type=Path,required=True)
    confirm.add_argument("--rapor-onayi",required=True)
    for action in (create,confirm):
        action.add_argument("--cift",type=Path,required=True)
        action.add_argument("--cift-onayi",required=True)


def run_command(args):
    if args.action=="derinlik-dogrula":
        verify(args.inceleme,args.rapor_onayi,args.cift,args.cift_onayi)
        print("Altı nicel yüz derinlik tablosu ve görüntüleri Blender açılmadan doğrulandı.")
    else:
        engine=single.shutil.which(args.blender)
        single.check(engine is not None,"Kurulu yerel Blender çalıştırıcısını --blender ile seç.")
        digest=publish(args.cift,args.cift_onayi,args.once_paket,args.sonra_paket,args.oyku,args.cikti,engine)
        print(f"Yerel portre derinlik raporu (SHA-256): {digest}")
