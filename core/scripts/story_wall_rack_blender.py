"""Original timber and powder-coated workshop wall storage with editable modular parts."""
from __future__ import annotations


from story_bench_plan import FINISHES
from story_practical_light_blender import surface
from story_wall_rack_plan import TRAVEL,module_positions,rack_origin


def build_rack(scene,collection,room,job,sha,make_box):
    import bpy
    rack=job["raf"]
    room["aura_wall_rack_sha256"]=sha

    def empty(name,parent,position):
        obj=bpy.data.objects.new(name,None)
        obj.parent=parent
        obj.location=position
        obj.empty_display_type="PLAIN_AXES"
        obj.empty_display_size=.10
        collection.objects.link(obj)
        return obj

    shell=empty("Modüler duvar rafı · "+rack["id"],room,rack_origin(rack))
    shell["aura_wall_rack_id"]=rack["id"]
    coat=surface("Raf · seçilen kaplama",(*FINISHES[rack["renk"]],1.),roughness=.47,metallic=.13)
    wood=surface("Raf · açık huş",(.375,.235,.12,1.),roughness=.62)
    edge=surface("Raf · metal askı ve kenar",(.118,.151,.173,1.),roughness=.36,metallic=.55)
    leather=surface("Raf · koyu dosya",(.061,.144,.147,1.),roughness=.74)
    paper=surface("Raf · zımba teli ve dosya kâğıdı",(.63,.48,.30,1.),roughness=.75)
    faded=surface("Raf · kil rengi dosya",(.39,.172,.095,1.),roughness=.73)
    width=rack["genislik_cm"]/100.

    def register(obj,parent,role,slot):
        obj.parent=parent
        obj["aura_rack_piece"]=role
        obj["aura_rack_slot"]=slot
        return obj

    def part(parent,role,name,center,size,material,slot=0):
        return register(make_box(collection,name,center,size,material),parent,role,slot)

    for role,label,p,size,material in (
        ("rear","Arka askı plakası",(0,-.022,.420),(width,.044,.84),coat),
        ("left","Sol asma dikmesi",(-width/2+.021,-.078,.43),(.042,.115,.85),edge),
        ("right","Sağ asma dikmesi",(width/2-.021,-.078,.43),(.042,.115,.85),edge),
        ("crown","Üst bağlantı rayı",(0,-.088,.831),(width-.083,.13,.048),edge),
        ("tray","Taşıyıcı alt tabla",(0,-.160,.032),(width,.320,.064),wood),
        ("lip","Ön düşme siperliği",(0,-.311,.078),(width-.037,.018,.036),edge),
    ):
        part(shell,role,label,p,size,material)
    for slot,(kind,x,module_width) in enumerate(module_positions(rack),1):
        group=empty(f"Raf modülü {slot} · {kind}",shell,(x,0,0))
        group["aura_rack_module"]=kind
        group["aura_rack_slot"]=slot
        core_width=module_width-.031
        part(group,"shelf",f"Modül {slot} tablası",(0,-.142,.110),(core_width,.248,.041),wood,slot)
        for side,key in ((-1,"divider_l"),(1,"divider_r")):
            part(group,key,f"Modül {slot} yan paneli {key}",(side*(core_width/2.-.013),-.097,.431),
                 (.026,.155,.61),coat,slot)
        if kind=="dosya":
            for j,(role,mat,z) in enumerate((("file_a",faded,.275),("file_b",paper,.303),("file_c",leather,.255))):
                part(group,role,f"Çıkarılabilir dosya {j+1}",((j-1)*core_width*.23,-.145,z),
                     (core_width*.135,.163,(z-.137)*2.),mat,slot)
        elif kind=="acik":
            for side,role,mat in ((-1,"spool_l",edge),(1,"spool_r",leather)):
                # Flanged spool body; ordinary civilian cable storage, no cable or electronics.
                from story_practical_light_blender import radial
                radius=min(.076,core_width*.16)
                rings=[(.133,radius),(.154,radius),(.162,radius*.58),(.240,radius*.58),
                       (.248,radius),(.266,radius)]
                obj=radial(collection,"Raf boş makarası",group,role,rings,mat,center=(side*core_width*.24,-.151))
                del obj["aura_practical_part"]
                register(obj,group,role,slot)
        else:
            basket=empty(f"Çıkarılabilir saklama kutusu {slot}",group,(0,-.153,.14))
            basket["aura_rack_bin"]=slot
            basket["aura_rack_travel_cm"]=18
            span=core_width-.072
            for role,label,p,size,material in (
                ("bottom","Kutu tabanı",(0,0,.013),(span,.202,.026),wood),
                ("front","Kutu ön duvarı",(0,-.101,.092),(span,.026,.162),coat),
                ("back","Kutu arka duvarı",(0,.101,.092),(span,.026,.162),wood),
                ("side_l","Kutu sol duvarı",(-span/2+.011,0,.087),(.022,.196,.152),wood),
                ("side_r","Kutu sağ duvarı",(span/2-.011,0,.087),(.022,.196,.152),wood),
                ("grip_l","Sol kutu kulp bağlantısı",(-.058,-.122,.094),(.021,.022,.025),edge),
                ("grip_r","Sağ kutu kulp bağlantısı",(.058,-.122,.094),(.021,.022,.025),edge),
                ("handle","Kutu tutamağı",(0,-.139,.094),(.136,.019,.022),edge),
            ):
                part(basket,role,f"{label} · {slot}",p,size,material,slot)
            limit=basket.constraints.new("LIMIT_LOCATION")
            limit.name="Saklama kutusu sürgü sınırı"
            limit.owner_space="LOCAL"
            limit.use_min_y=limit.use_max_y=True
            limit.min_y=-.153-TRAVEL
            limit.max_y=-.153
            for frame,value in ((1,0.),(25,TRAVEL),(49,0.)):
                basket.location.y=-.153-value
                basket.keyframe_insert(data_path="location",index=1,frame=frame,group="Raf kutusu")
            action=basket.animation_data.action
            action.name=f"Duvar rafı kutusu {slot} · çıkar ve yerleştir"
            action.use_fake_user=True
            basket.animation_data.action=None
            basket.location.y=-.153
