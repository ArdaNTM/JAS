extends SceneTree
## Inspect editable, independently reopened Godot actor scenes (no source GLB).
const COUNTS:={"duz":32,"dalgali":40,"kivircik":48}
const ZONES:=["tepe","sol","sag","ense"]

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA Godot saç: ",reason)
    quit(3)

func verify() -> void:
    if DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama kaynak GLB'ler çıkarıldıktan sonra çalışmalı.");return
    var raw=JSON.parse_string(FileAccess.get_file_as_string(OS.get_cmdline_user_args()[0]))
    var cast=JSON.parse_string(FileAccess.get_file_as_string("res://aura-story.json"))
    if not raw is Dictionary or not cast is Dictionary:
        fail("Onaylı yerel saç ve oyuncu profili bulunamadı.");return
    var authored:Dictionary={}
    for spec in raw["portreler"]:authored[spec["karakter"]]=spec
    var total:=0
    var measured:=0
    for row in cast["characters"]:
        var id:String=row["id"]
        var packed:=load("res://karakterler/"+id+".tscn") as PackedScene
        if not packed:
            fail("Düzenlenebilir karakter paketi yeniden açılamadı: "+id);return
        var actor:=packed.instantiate()
        root.add_child(actor)
        var zones:Dictionary={}
        var tones:Dictionary={}
        var locks:=0
        for child in actor.find_children("*","MeshInstance3D",true,false):
            var item:=child as MeshInstance3D
            var info:Dictionary=item.get_meta("extras",{})
            if info.get("aura_portrait_part")!="hair-lock":continue
            if not authored.has(id) or not item.skin or not item.get_node_or_null(item.skeleton) is Skeleton3D:
                fail("Saç tutamı yanlış oyuncuda veya iskeletsiz.");return
            var zone:=str(info.get("aura_haircraft_zone",""))
            var tone:=int(info.get("aura_haircraft_tone",-1))
            if not zone in ZONES or tone<0 or tone>2:
                fail("Saç bölgesi veya yüzeyi kayboldu.");return
            zones[zone]=true
            tones[tone]=true
            locks+=int(info["aura_haircraft_count"])
            var mat:=item.mesh.surface_get_material(0) as StandardMaterial3D
            if not mat or absf(mat.roughness-[.77,.66,.59][tone])>.005:
                fail("Düzenlenebilir saç PBR yüzeyi değişti.");return
            var arrays:=item.mesh.surface_get_arrays(0)
            var joints:PackedInt32Array=arrays[Mesh.ARRAY_BONES]
            var values:PackedFloat32Array=arrays[Mesh.ARRAY_WEIGHTS]
            var vertices:PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
            var width:=values.size()/vertices.size()
            if width<4 or joints.size()!=values.size() or values.size()%vertices.size()!=0:
                fail("İçe alınan saç ağırlıkları yok.");return
            var skeleton:=item.get_node(item.skeleton) as Skeleton3D
            var head:=skeleton.find_bone("bas")
            for base in range(0,values.size(),width):
                var accum:=0.
                for j in range(width):
                    if values[base+j]>.0001:
                        if item.skin.get_bind_bone(joints[base+j])!=head and item.skin.get_bind_name(joints[base+j])!=&"bas":
                            fail("Saç başka kemiğe bağlandı.");return
                        accum+=values[base+j]
                if absf(accum-1.)>.0001:
                    fail("Saç ağırlık toplamı korunmadı.");return
        if authored.has(id):
            if locks!=int(COUNTS[authored[id]["sac_dokusu"]]) or zones.size()!=4 or tones.size()!=3:
                fail("Dört saç bölgesi ve üç yüzey yeniden açılmadı.");return
            total+=locks
            measured+=1
        actor.free()
    if measured!=authored.size():
        fail("Bütün onaylı oyunculara erişilemedi.");return
    print("AURA_GODOT_OK: ",measured," özgün oyuncuda ",total," adet gerçek başa bağlı saç tutamı.")
    quit()
