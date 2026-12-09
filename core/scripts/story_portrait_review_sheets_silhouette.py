"""Review projected head and underlying face contours of an exact approved pair."""
from __future__ import annotations

from html import escape
from pathlib import Path
import tempfile

import story_portrait_review_sheets as single
import story_portrait_review_sheets_pair as pair
from story_portrait_review_sheets_png import HEIGHT, WIDTH, MAX_PNG, read_rgb
from story_portrait_review_sheets_silhouette_mask import (
    PIXELS, REGIONS, binary, coverage_record, decode_overlay, mask_pairs, overlay_png, union_fits,
)

PROFILE="ortak-kadraj-siluet-1"
RECEIPT="aura-portre-siluet.json"
INDEX="siluet-inceleme.html"
MAX_RECEIPT=20_000
MAX_INDEX=25_000
ROOT_FIELDS=("surum","profil","cift_sha256","karakter","oyku_sha256","once_glb_sha256",
             "sonra_glb_sha256","genislik","yukseklik","gorunumler")
VIEW_FIELDS=("kimlik",*REGIONS)
REGION_FIELDS=("ortak","eklenen","cikarilan","once_kutu","sonra_kutu","dosya","bayt","sha256")


def pairs_inputs(shared:dict,before_path:Path,after_path:Path,story:Path):
    result=[]
    for edition,package in (("once",before_path),("sonra",after_path)):
        selection=single.select(package,shared["karakter"],shared[edition]["bildirim_sha256"],story)
        single.check(selection.story==shared["oyku_sha256"] and selection.glb==shared[edition]["glb_sha256"],
                     "Siluet incelemesi ortak makbuzdaki iki tam kaynak dosyasını gerektirir.")
        result.append(selection)
    pair.source_pair(*result)
    return tuple(result)


def proof_inventory(root:Path):
    """Fingerprint only known prior delivery files when preserving that delivery."""
    single.known_dir(root)
    result={pair.PAIR_RECEIPT:single.sha(single.regular(root/pair.PAIR_RECEIPT,pair.MAX_PAIR_RECEIPT))}
    for edition,_ in pair.PAIR_VIEWS:
        subtree=single.known_dir(root/edition)
        for name,limit in [(single.RECEIPT,single.MAX_RECEIPT),(single.INDEX,single.MAX_INDEX),
                           (single.SHEET,MAX_PNG),*((view[1],MAX_PNG) for view in single.VIEWS)]:
            result[f"{edition}/{name}"]=single.sha(single.regular(subtree/name,limit))
    return result


def mask_set(folder:Path,i:int,edition:str):
    found={}
    for component in REGIONS:
        raw=single.regular(folder/f"{edition}-{i:02}-{component}.maske",PIXELS)
        found[component]=binary(raw)
    single.check(union_fits(found["bas"],found["yuz"]),"Yüz, aynı sürümün baş izdüşümünün dışına taşıyor.")
    return found


def png_name(index:int,region:str):
    return f"{index:02}-{region}.png"


def build_images(staging:Path,output:Path):
    all_expected={f"{edition}-{i:02}-{region}.maske"
                  for edition,_ in pair.PAIR_VIEWS for i in range(1,len(single.VIEWS)+1) for region in REGIONS}
    single.check({entry.name for entry in staging.iterdir()}==all_expected,
                 "Blender beklenen kesin portre maskelerini üretmedi.")
    views=[]
    all_masks=[]
    for i,(identity,_,_,_) in enumerate(single.VIEWS,start=1):
        visual={"kimlik":identity}
        before=mask_set(staging,i,"once")
        after=mask_set(staging,i,"sonra")
        masks={}
        for region in REGIONS:
            categories=mask_pairs(before[region],after[region])
            numbers=coverage_record(categories)
            image=overlay_png(categories)
            name=png_name(i,region)
            single.check(len(image)<=MAX_PNG,"Siluet görüntüsü inceleme dosya sınırını aştı.")
            (output/name).write_bytes(image)
            visual[region]={**numbers,"dosya":name,"bayt":len(image),"sha256":single.sha(image)}
            masks[region]=categories
        views.append(visual)
        all_masks.append(masks)
    check_front_pair(all_masks)
    return views


def check_front_pair(cameras):
    # Both front cameras in the exact pair have identical extrinsics and
    # optics; light-only study cannot change the evaluated geometry raster.
    single.check(cameras[0]==cameras[-1],"Ön ve biçim ışığı kareleri aynı geometrik silueti vermeli.")


def create_manifest(approval:str,value:dict,views):
    return {"surum":1,"profil":PROFILE,"cift_sha256":approval,"karakter":value["karakter"],
            "oyku_sha256":value["oyku_sha256"],"once_glb_sha256":value["once"]["glb_sha256"],
            "sonra_glb_sha256":value["sonra"]["glb_sha256"],"genislik":WIDTH,"yukseklik":HEIGHT,
            "gorunumler":views}


def render_index(value:dict) -> bytes:
    cards=[]
    def count(value):
        return f"{value:,}".replace(",",".")
    for view,(_,_,label,_) in zip(value["gorunumler"],single.VIEWS,strict=True):
        figures=[]
        for region,text in (("bas","Baş konturu"),("yuz","Alttaki yüz ağı")):
            item=view[region]
            figures.append(f'<figure><img src="{item["dosya"]}" width="320" height="320" alt="{text} · {label}">'
                           f'<figcaption>{text}: {count(item["ortak"])} ortak, {count(item["eklenen"])} eklenen, '
                           f'{count(item["cikarilan"])} çıkan piksel.</figcaption></figure>')
        cards.append(f"<section><h2>{label}</h2><div class=\"cift\">{''.join(figures)}</div></section>")
    return ("""<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>AURA portre siluet incelemesi</title>
<style>body{max-width:65rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui}
.cift{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:1rem}
figure{margin:0;border:1px solid #71859c;padding:.5rem}img{display:block;width:min(100%,320px);height:auto}
figcaption{margin-top:.45rem}.ortak{color:#bbc6d6}.eski{color:#ffab38}.yeni{color:#3ee0c7}
@media (forced-colors:active){figure{border-color:CanvasText}}</style>
<h1>Ortak kadrajda geometrik kontur</h1>
""" + f"<p>Seçilen karakter: {escape(value['karakter'])}.</p>" + """
<p><strong class="ortak">Gri:</strong> örtüşen alan.
<strong class="eski">Kehribar:</strong> yalnız önceki izdüşüm.
<strong class="yeni">Turkuaz:</strong> yalnız sonraki izdüşüm.</p>
<p>Renkler kapladığı alanı gösterir; malzeme, gölge ve milimetre cinsinden üç boyutlu değişimi ölçmez.
Yüz katmanı saçın arkasında kalan yüzü de gösterir. İlk ve son görüntü aynı kamera için geometrik olarak aynıdır.</p>
"""+"".join(cards)+"</html>\n").encode()


def publish(shared_path:Path,approved:str,before:Path,after:Path,story:Path,target:Path,engine:str):
    start=proof_inventory(shared_path)
    shared=pair.verify_pair(shared_path,approved)
    editions=pairs_inputs(shared,before,after,story)
    absolute=single.prepare_output(editions,target)
    single.check(not absolute.parent.is_relative_to(shared_path.resolve()),"Siluet raporu onaylı çift klasörünün dışında hazırlanmalı.")
    with tempfile.TemporaryDirectory(prefix=".aura-portre-silueti-",dir=absolute.parent) as temp:
        staging=Path(temp)
        profile=staging/"blender-profili"
        output=staging/"teslim"
        masks=staging/"maskeler"
        for folder in (profile,output,masks):
            folder.mkdir()
        sources=[]
        for (edition,_),selected in zip(pair.PAIR_VIEWS,editions,strict=True):
            model=staging/f"{edition}.glb"
            model.write_bytes(selected.portable)
            sources.append(str(model))
        setup=staging/"onayli-kamera.json"
        setup.write_bytes(single.encode(shared["kadraj"]))
        single.blender_run(("--siluet",*sources,shared["karakter"],str(setup),str(masks)),
                           engine,profile,150,b"AURA_PORTRE_SILUET_OK")
        manifest=create_manifest(approved,shared,build_images(masks,output))
        raw=single.encode(manifest)
        html=render_index(manifest)
        single.check(len(raw)<=MAX_RECEIPT and len(html)<=MAX_INDEX,"Siluet raporu dosya sınırını aştı.")
        (output/RECEIPT).write_bytes(raw)
        (output/INDEX).write_bytes(html)
        for edition in editions:
            single.assert_source_preserved(edition)
        single.check(proof_inventory(shared_path)==start,"Onaylı portre çiftinin kaynak dosyaları değişti.")
        single._new_output(output,absolute)
    return single.sha(raw)


def view_record(folder:Path,value,identity:str,index:int):
    view=single.closed(value,VIEW_FIELDS,"Siluet görünümü")
    single.check(view["kimlik"]==identity,"Siluet açılarının sırası onayla aynı değil.")
    checked={}
    for region in REGIONS:
        item=single.closed(view[region],REGION_FIELDS,"Siluet bölgeleri")
        name=png_name(index,region)
        single.check(item["dosya"]==name,"Siluet görüntüsünün sabit dosya adı eşleşmiyor.")
        body=single.regular(folder/name,MAX_PNG)
        flags=decode_overlay(read_rgb(body,WIDTH,HEIGHT))
        numbers=coverage_record(flags)
        wanted={**numbers,"dosya":name,"bayt":len(body),"sha256":single.sha(body)}
        # Booleans must not stand in for integers, and report files need not
        # retain JSON object order. Exact raw approval remains independent.
        single.check(single.encode(dict(sorted(item.items())))==single.encode(dict(sorted(wanted.items()))),
                     "Siluet sayıları, piksel kutuları veya görüntü izi raporla eşleşmiyor.")
        checked[region]=flags
    single.check(all((a&b)==b for a,b in zip(checked["bas"],checked["yuz"],strict=True)),
                 "Yüz katmanı aynı sürümün baş izdüşümünü aşıyor.")
    return checked


def verify(folder:Path,digest:str,pair_path:Path,approval:str):
    single.known_dir(folder)
    names={RECEIPT,INDEX,*(png_name(i,region) for i in range(1,len(single.VIEWS)+1) for region in REGIONS)}
    single.check({entry.name for entry in folder.iterdir()}==names,
                 "Siluet inceleme klasöründeki sabit dosyalar eksik veya değişmiş.")
    raw=single.regular(folder/RECEIPT,MAX_RECEIPT)
    single.check(single.match_sha(digest) and single.sha(raw)==digest,"Siluet raporu onaylanan tam ize uymuyor.")
    value=single.closed(single.decode(raw),ROOT_FIELDS,"Siluet inceleme makbuzu")
    shared=pair.verify_pair(pair_path,approval)
    with_views=value["gorunumler"]
    expected=create_manifest(approval,shared,with_views)
    expected_no_views={key:field for key,field in expected.items() if key!="gorunumler"}
    received_no_views={key:field for key,field in value.items() if key!="gorunumler"}
    single.check(single.encode(dict(sorted(received_no_views.items())))==single.encode(dict(sorted(expected_no_views.items()))) and
                 type(with_views) is list and len(with_views)==len(single.VIEWS),
                 "Siluet raporu aynı onaylı ortak kadraj, karakter ve sürümlere ait değil.")
    masks=[view_record(folder,view,identity,i) for i,((identity,_,_,_),view)
           in enumerate(zip(single.VIEWS,with_views,strict=True),start=1)]
    check_front_pair(masks)
    single.check(single.regular(folder/INDEX,MAX_INDEX)==render_index(value),
                 "Siluet inceleme sayfası aynı rapordan hazırlanmamış.")
    return value


def add_commands(cmds):
    create=cmds.add_parser("siluet-uret",help="Onaylı ortak kadrajda gerçek portre konturlarını karşılaştır.")
    create.add_argument("--once-paket",type=Path,required=True)
    create.add_argument("--sonra-paket",type=Path,required=True)
    create.add_argument("--oyku",type=Path,required=True)
    create.add_argument("--cikti",type=Path,required=True)
    create.add_argument("--blender",default="blender")
    confirm=cmds.add_parser("siluet-dogrula",help="Siluet raporunu Blender açmadan doğrula.")
    confirm.add_argument("--inceleme",type=Path,required=True)
    confirm.add_argument("--rapor-onayi",required=True)
    for command in (create,confirm):
        command.add_argument("--cift",type=Path,required=True)
        command.add_argument("--cift-onayi",required=True)


def run_command(args):
    if args.action=="siluet-dogrula":
        verify(args.inceleme,args.rapor_onayi,args.cift,args.cift_onayi)
        print("On iki siluet katmanı ve sayıları Blender açılmadan doğrulandı.")
    else:
        engine=single.shutil.which(args.blender)
        single.check(engine is not None,"Kurulu yerel Blender çalıştırıcısını --blender ile seç.")
        digest=publish(args.cift,args.cift_onayi,args.once_paket,args.sonra_paket,args.oyku,args.cikti,engine)
        print(f"Yerel portre siluet raporu (SHA-256): {digest}")
