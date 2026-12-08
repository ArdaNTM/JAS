extends SceneTree
## Convert the exact staged GLB into self-contained editable Godot resources.

func _initialize() -> void:
    build.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA mekân: ",reason)
    quit(3)

func own(node: Node, owner_node: Node) -> void:
    node.owner=owner_node
    for child in node.get_children():
        own(child,owner_node)

func triple(values: Array) -> Vector3:
    return Vector3(values[0],values[1],values[2])

func attach_gate(stage: Node3D, obj: MeshInstance3D, id: String, data: Dictionary) -> bool:
    var hinge:=triple(data["mentese"])
    var extent:=triple(data["boyut"])
    var bound:=obj.get_aabb()
    var rest:=triple(data["esik"])+Vector3.UP*extent.y/2.
    if obj.global_position.distance_to(hinge)>.001 or extent.distance_to(bound.size)>.001 or obj.to_global(bound.get_center()).distance_to(rest)>.001:
        return false
    var pivot:=AnimatableBody3D.new()
    pivot.name=id
    pivot.sync_to_physics=false
    stage.add_child(pivot)
    pivot.owner=stage
    pivot.global_position=hinge
    pivot.set_meta("aura_gate",id)
    pivot.set_meta("aura_level_solid",id)
    pivot.set_meta("aura_gate_center",triple(data["esik"]))
    pivot.set_meta("aura_gate_direction",triple(data["yon_vektor"]))
    pivot.set_meta("aura_gate_angle",float(data["yon"]))
    pivot.set_meta("aura_gate_span",float(data["genislik"]))
    obj.reparent(pivot,true)
    own(obj,stage)
    var c:=CollisionShape3D.new()
    var shape:=BoxShape3D.new()
    shape.size=bound.size
    c.shape=shape
    pivot.add_child(c)
    c.owner=stage
    c.position=bound.get_center()
    return true

func build() -> void:
    var input := GLTFDocument.new()
    var state := GLTFState.new()
    if input.append_from_file("res://oyku-mekani.glb",state)!=OK:
        fail("Yerel GLB açılamadı."); return
    var source := input.generate_scene(state,24,false)
    if not source:
        fail("Yerel GLB sahnesi üretilemedi."); return
    var index = JSON.parse_string(FileAccess.get_file_as_string("res://mekan.json"))
    if not index is Dictionary:
        fail("Mekân planı okunamadı."); return
    var stage := Node3D.new()
    stage.name="OykuMekani"
    root.add_child(stage)
    stage.add_child(source)
    source.name="Düzenlenebilir geometri"
    own(source,stage)
    var counts := {"duvar":0,"zemin":0,"esik":0,"esya":0,"armatur":0,"kaplama":0,"rampa":0,"pencere-cerceve":0,"pencere-cam":0,"tavan":0,"kapi-kanat":0,"kilit-panel":0,"kilit-sinyal":0}
    var unique := {}
    for child in source.find_children("*","MeshInstance3D",true,false):
        var obj := child as MeshInstance3D
        var info=obj.get_meta("extras",{})
        if not info is Dictionary or not counts.has(info.get("aura_level_kind")) or not info.has("aura_level_part") or not obj.mesh:
            fail("GLB'de tanımlanmamış mimari parça var."); return
        var kind: String=info["aura_level_kind"]
        var stable: String=info["aura_level_part"]
        var collides=info.get("aura_level_collision")
        if unique.has(stable) or not collides is bool or (kind!="esya" and collides!=(kind in ["duvar","zemin","rampa","pencere-cerceve","tavan","kapi-kanat"])):
            fail("Duvar, eşik veya zemin kimliği geçersiz."); return
        unique[stable]=true
        counts[kind]+=1
        if kind=="kapi-kanat":
            var gates:Dictionary=index.get("kanatlar",{})
            if not gates.has(stable) or not attach_gate(stage,obj,stable,gates[stable]):
                fail("Kapı kanadı gerçek menteşe, boyut veya yerleşimle uyuşmadı.");return
            continue
        if kind=="armatur":
            var power:=float(info.get("aura_level_light_power",0.))
            var color:=str(info.get("aura_level_light_color",""))
            if power<40. or power>180. or not Color.html_is_valid(color) or not info.has("aura_level_light_room"):
                fail("Armatür ışığı geçersiz.");return
            var lamp:=OmniLight3D.new()
            lamp.name="Pratik ışık"
            lamp.position=Vector3(0,-.17,0)
            lamp.light_color=Color.html(color)
            lamp.light_energy=power/72.
            lamp.omni_range=3.8
            lamp.omni_attenuation=1.2
            lamp.set_meta("aura_level_light_room",info["aura_level_light_room"])
            obj.add_child(lamp)
            lamp.owner=stage
        if not collides:
            continue
        var shape := obj.mesh.create_trimesh_shape()
        var triangles:=shape.get_faces().size() if shape else 0
        if not shape or (triangles!=36 if kind!="esya" else (triangles<36 or triangles>900)):
            fail("Mimari yüzeyin gerçek üçgenleri bulunamadı."); return
        var solid := StaticBody3D.new()
        solid.name="Katı yüzey"
        obj.add_child(solid)
        solid.owner=stage
        solid.set_meta("aura_level_solid",stable)
        var collision := CollisionShape3D.new()
        collision.name="GLB çarpışma geometrisi"
        collision.shape=shape
        solid.add_child(collision)
        collision.owner=stage
    var interlocks:Dictionary=index.get("kilitler",{})
    if counts["kilit-panel"]!=interlocks.size() or counts["kilit-sinyal"]!=interlocks.size():
        fail("Onaylı kilit kumandaları veya durum ışıkları eksik.");return
    for id in interlocks:
        if not unique.has(id) or not unique.has(interlocks[id]["isaret"]) or not unique.has(interlocks[id]["kapi"]):
            fail("Kumanda, ışık ve bağlı hareketli kapı aynı pakette bulunmalı.");return
    if counts["kapi-kanat"]!=index.get("kanatlar",{}).size():
        fail("Onaylı hareketli kapı kanadı eksik.");return
    var roof_panels:=0
    for roof in index.get("tavanlar",[]):
        roof_panels+=1 if int(roof["aciklik_cm"])==0 else 4
    if counts["tavan"]!=roof_panels:
        fail("Onaylı tavan levhaları eksik."); return
    var windows:Array=index.get("pencereler",[])
    var panes=windows.filter(func(w): return w["cam"]=="saydam")
    if counts["pencere-cerceve"]!=4*windows.size() or counts["pencere-cam"]!=panes.size():
        fail("Onaylı pencere çerçeveleri veya saydam cam parçaları eksik."); return
    if counts["rampa"]!=index.get("rampalar",{}).size():
        fail("Onaylı yükselen geçitler eksik."); return
    if counts["kaplama"]!=index.get("kaplamalar",{}).size():
        fail("Oda kaplama ağları eksik."); return
    if unique.size()!=int(index["parca_sayisi"]) or counts["zemin"]!=index["odalar"].size() or counts["esik"]!=index["gecitler"].size():
        fail("Üretilen seviye onaylı oda, geçit veya parça sayısıyla eşleşmedi."); return
    var dress: Dictionary=index.get("doseme",{})
    var furniture_count:int=dress.get("esya",[]).size()
    if counts["armatur"]!=dress.get("islar",[]).size() or (counts["esya"]>0)!=(furniture_count>0):
        fail("Işık veya eşya öğeleri onaylı yerleşimle uyuşmadı.");return
    var packed := PackedScene.new()
    if packed.pack(stage)!=OK or ResourceSaver.save(packed,"res://duzenlenebilir-mekan.tscn")!=OK:
        fail("Düzenlenebilir mekân sahnesi kaydedilemedi.");return
    stage.free()
    print("AURA_GODOT_OK · Düzenlenebilir ",unique.size()," GLB parçası; gerçek zemin ve duvar üçgenleri.")
    quit()
