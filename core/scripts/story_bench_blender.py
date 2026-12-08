"""Native civilian workbench with separate panels and reusable drawer Actions."""
from __future__ import annotations

from story_bench_plan import FINISHES, drawer_levels, origin


def build_bench(scene, collection, room, plan, sha, make_box):
    import bpy
    from story_practical_light_blender import surface
    config=plan["tezgah"]
    room["aura_bench_sha256"]=sha
    body=bpy.data.objects.new("Atölye tezgâhı · "+config["id"],None)
    body.empty_display_type="CUBE"
    body.empty_display_size=.22
    body.parent=room
    body.location=origin(config)
    body["aura_bench_id"]=config["id"]
    collection.objects.link(body)
    finish=surface("Tezgâh · seçilen kaplama",(*FINISHES[config["renk"]],1.),roughness=.48,metallic=.12)
    wood=surface("Tezgâh · masif yüzey",(.275,.148,.073,1.),roughness=.55)
    dark=surface("Tezgâh · kauçuk altlık",(.03,.036,.042,1.),roughness=.82)
    pan=surface("Tezgâh · açık huş çekmece",(.42,.287,.16,1.),roughness=.64)
    metal=surface("Tezgâh · mat metal",(.225,.245,.26,1.),roughness=.33,metallic=.65)
    width=config["genislik_cm"]/100.
    def part(parent,role,label,p,span,material,slot=0):
        obj=make_box(collection,label,p,span,material)
        obj.parent=parent
        obj["aura_bench_part"]=role
        obj["aura_bench_slot"]=slot
        return obj
    for direction,key in ((-1,"side_l"),(1,"side_r")):
        part(body,key,"Tezgâh yan paneli "+key,(direction*(width*.5-.025),0,.486),
             (.05,.472,.78),finish)
    part(body,"back","Tezgâh arka paneli",(0,.215,.48),(width-.095,.035,.76),wood)
    part(body,"base","Tezgâh alt paneli",(0,0,.117),(width-.098,.442,.040),wood)
    part(body,"top","Tezgâh masif tablası",(0,0,.881),(width,.48,.06),wood)
    part(body,"plinth","Tezgâh ayak boşluğu",(0,-.045,.055),(width-.118,.35,.110),dark)
    part(body,"mat","Tezgâh sökülebilir çalışma altlığı",(0,.004,.917),
         (width-.19,.315,.012),dark)
    part(body,"rail","Tezgâh arka tabla çıtası",(0,.221,.936),(width-.095,.034,.054),metal)
    step=.62/config["cekmece_sayisi"]
    drawer_width=width-.121
    ext=config["acilim_cm"]/100.
    for slot,z in enumerate(drawer_levels(config),1):
        drawer=bpy.data.objects.new(f"Çekmece {slot} · {config['id']}",None)
        drawer.empty_display_type="ARROWS"
        drawer.empty_display_size=.10
        drawer.parent=body
        drawer.location.z=z
        drawer["aura_bench_drawer"]=slot
        drawer["aura_drawer_travel_cm"]=config["acilim_cm"]
        collection.objects.link(drawer)
        segments=(
            ("front","Çekmece kapak yüzü",(0,-.222,0),(drawer_width,.031,step-.021),finish),
            ("pan","Çekmece iç tabanı",(0,-.018,-step*.31),(drawer_width-.044,.378,.020),pan),
            ("side_l","Çekmece sol iç kenarı",(-drawer_width/2+.011,-.014,-step*.05),(.022,.365,step*.56),finish),
            ("side_r","Çekmece sağ iç kenarı",(drawer_width/2-.011,-.014,-step*.05),(.022,.365,step*.56),finish),
            ("back","Çekmece arka iç kenarı",(0,.165,-step*.065),(drawer_width-.040,.022,step*.54),pan),
            ("knob_l","Çekmece sol kulp ayağı",(-.071,-.253,0),(.026,.034,.026),metal),
            ("knob_r","Çekmece sağ kulp ayağı",(.071,-.253,0),(.026,.034,.026),metal),
            ("handle","Çekmece tutamağı",(0,-.278,0),(.171,.019,.022),metal),
        )
        for role,label,p,span,material in segments:
            part(drawer,role,f"{label} {slot}",p,span,material,slot)
        limit=drawer.constraints.new("LIMIT_LOCATION")
        limit.name="Çekmece ray sınırı"
        limit.owner_space="LOCAL"
        limit.use_min_y=limit.use_max_y=True
        limit.min_y=-ext
        limit.max_y=0.
        for frame,value in ((1,0.),(25,-ext),(49,0.)):
            drawer.location.y=value
            drawer.keyframe_insert(data_path="location",index=1,frame=frame,group="Çekmece rayı")
        action=drawer.animation_data.action
        action.name=f"Çekmece {slot} · aç ve kapat"
        action.use_fake_user=True
        # The artist can select this Action deliberately in Blender. It
        # must not play behind cinematics or leave the portable drawer open.
        drawer.animation_data.action=None
        drawer.location.y=0.
