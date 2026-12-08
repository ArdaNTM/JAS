extends SceneTree

func _initialize() -> void:
    check.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA portre: ",reason)
    quit(3)

func near(a: Color, b: Color) -> bool:
    return absf(a.r-b.r)+absf(a.g-b.g)+absf(a.b-b.b)<.008

func shape_id(obj: MeshInstance3D, wanted: String) -> int:
    for i in obj.get_blend_shape_count():
        if obj.mesh.get_blend_shape_name(i)==wanted:
            return i
    return -1

func active(mesh: MeshInstance3D, target: String) -> float:
    return mesh.get_blend_shape_value(shape_id(mesh,target))

func actual_deltas(obj: MeshInstance3D, shape: String) -> float:
    var index := shape_id(obj,shape)
    if index<0:
        return 0.
    var mesh := obj.mesh as ArrayMesh
    if not mesh:
        return 0.
    var base: PackedVector3Array = mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
    var derived: Array = mesh.surface_get_blend_shape_arrays(0)
    if derived.size()<=index:
        return 0.
    var moved: PackedVector3Array = derived[index][Mesh.ARRAY_VERTEX]
    if moved.size()!=base.size():
        return 0.
    var distance := 0.
    for j in base.size():
        distance=maxf(distance,base[j].distance_to(moved[j]))
    return distance

func part(meshes: Array[Node], kind: String, side: String="") -> MeshInstance3D:
    for node in meshes:
        var meta=node.get_meta("extras",{})
        if meta is Dictionary and meta.get("aura_portrait_part")==kind and (side=="" or meta.get("aura_face_side")==side):
            return node as MeshInstance3D
    return null

func check() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size()!=1:
        fail("Yerel portre deneme planı gerekli.");return
    var json = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
    if not json is Dictionary:
        fail("Portre deneme planı okunamadı.");return
    var scene := load("res://review.tscn") as PackedScene
    if not scene:
        fail("Yerel inceleme sahnesi eksik.");return
    var viewer=scene.instantiate()
    root.add_child(viewer)
    var count:=0
    for spec in json["portreler"]:
        var character_id := str(spec["karakter"])
        var at := -1
        for location in viewer.data["locations"].size():
            if viewer.data["locations"][location]["cast"].has(character_id):
                at=location
                break
        if at<0:
            fail("Karakter mekânda görülmüyor: "+character_id);return
        viewer.show_location(at)
        var picker:OptionButton=viewer.cast_picker
        var item := -1
        for i in picker.item_count:
            if picker.get_item_metadata(i)==character_id:
                item=i
                break
        if item<1:
            fail("Karakter seçilemiyor.");return
        picker.select(item)
        viewer.select_cast(item)
        var actor: Node3D=viewer.cast_nodes[character_id]
        var mixer=viewer.portrait
        if mixer.trigger.disabled or mixer.bindings.size()!=4:
            fail("Dört gerçek mimik denetimi sahneye bağlanmadı: "+character_id);return
        var meshes=actor.find_children("*","MeshInstance3D",true,false)
        var hair=part(meshes,"hair")
        var iris=part(meshes,"iris","L")
        var lip=part(meshes,"lip-upper")
        var neck=part(meshes,"neck")
        var left=part(meshes,"eye","L")
        var right=part(meshes,"eye","R")
        var brow=part(meshes,"brow","L")
        if not hair or not iris or not lip or not neck or not left or not right or not brow:
            fail("Düzenlenebilir yüz parçaları eksik.");return
        var mat := iris.mesh.surface_get_material(0) as StandardMaterial3D
        var hair_mat := hair.mesh.surface_get_material(0) as StandardMaterial3D
        if not mat or not hair_mat or not near(mat.albedo_color,Color.html(spec["iris_rengi"])) or not near(hair_mat.albedo_color,Color.html(spec["sac_rengi"])):
            fail("Onaylı iris veya saç pigmenti Godot'ta değişti.");return
        var motion := [actual_deltas(left,"Göz kapama"),actual_deltas(lip,"Gülümseme"),actual_deltas(brow,"Kaş kaldır")]
        if motion[0]<.005 or motion[1]<.005 or motion[2]<.006 or motion.max()>.04:
            fail("Gerçek mimik geometrisi bulunamadı: "+str(motion));return
        if not neck.skin or neck.mesh.surface_get_arrays(0)[Mesh.ARRAY_WEIGHTS].is_empty():
            fail("Boyun ağırlıkları yok.");return
        var wide := float(viewer.radius)
        mixer.trigger.pressed.emit()
        if not mixer.close_up or viewer.radius>=wide*.43 or viewer.camera.position.distance_to(viewer.focus)>.73:
            fail("Kamera gerçek portre merkezine yaklaşmadı.");return
        mixer.sliders["smile"].value=.72
        mixer.sliders["left_eye"].value=.89
        mixer.sliders["brows"].value=.32
        if absf(active(left,"Göz kapama")-.89)>.01 or active(right,"Göz kapama")>.001 or absf(active(lip,"Gülümseme")-.72)>.01 or absf(active(brow,"Kaş kaldır")-.32)>.01:
            fail("Sol göz, dudak ve kaşın bağımsız ayarları çalışmadı.");return
        viewer.select_cast(0)
        if mixer.close_up or not mixer.trigger.disabled or active(left,"Göz kapama")>.001 or active(lip,"Gülümseme")>.001:
            fail("Karakter değişince geçici mimikler sıfırlanmadı.");return
        count+=1
    print("PASS Godot fitted portraits: ",count," actor-specific genuine morph controls, exact pigments and skin, independent wink and reset.")
    viewer.free()
    quit()
