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
    var counts := {"duvar":0,"zemin":0,"esik":0}
    var unique := {}
    for child in source.find_children("*","MeshInstance3D",true,false):
        var obj := child as MeshInstance3D
        var info=obj.get_meta("extras",{})
        if not info is Dictionary or not counts.has(info.get("aura_level_kind")) or not info.has("aura_level_part") or not obj.mesh:
            fail("GLB'de tanımlanmamış mimari parça var."); return
        var kind: String=info["aura_level_kind"]
        var stable: String=info["aura_level_part"]
        if unique.has(stable) or info.get("aura_level_collision")!=(kind!="esik"):
            fail("Duvar, eşik veya zemin kimliği geçersiz."); return
        unique[stable]=true
        counts[kind]+=1
        if kind=="esik":
            continue
        var shape := obj.mesh.create_trimesh_shape()
        if not shape or shape.get_faces().size()!=36:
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
    if unique.size()!=int(index["parca_sayisi"]) or counts["zemin"]!=index["odalar"].size() or counts["esik"]!=index["gecitler"].size():
        fail("Üretilen seviye onaylı oda, geçit veya parça sayısıyla eşleşmedi."); return
    var packed := PackedScene.new()
    if packed.pack(stage)!=OK or ResourceSaver.save(packed,"res://duzenlenebilir-mekan.tscn")!=OK:
        fail("Düzenlenebilir mekân sahnesi kaydedilemedi.");return
    stage.free()
    print("AURA_GODOT_OK · Düzenlenebilir ",unique.size()," GLB parçası; gerçek zemin ve duvar üçgenleri.")
    quit()
