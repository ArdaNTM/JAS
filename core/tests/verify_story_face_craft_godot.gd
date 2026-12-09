extends SceneTree
# Test stock packed viewer and exported actual mesh/morph data, no incoming assets.
func _initialize() -> void:
    run.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA ten ve yüz: "+reason)
    quit(3)

func run() -> void:
    var args:=OS.get_cmdline_user_args()
    var actor:=args[0] if not args.is_empty() else "ipek"
    if DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama bağımsız paket üzerinde çalışmalı.");return
    var packed := load("res://review.tscn") as PackedScene
    if not packed:
        fail("Paketli inceleme sahnesi eksik.");return
    var viewer=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    var location:=-1
    var selection:=-1
    for i in viewer.data["locations"].size():
        var cast: Array=viewer.data["locations"][i]["cast"]
        if actor in cast:
            location=i
            selection=cast.find(actor)+1
            break
    if location<0:
        fail("Portre onaylı listede bulunamadı.");return
    viewer.show_location(location)
    viewer.cast_picker.select(selection)
    viewer.select_cast(selection)
    var panel=viewer.portrait
    var face := panel.craft_mesh as MeshInstance3D
    if not is_instance_valid(face) or not panel.craft_row.visible or panel.craft_row.is_visible_in_tree():
        fail("Ek mimikler tek seçilen yüzün açılabilir panelinde görünmeli.");return
    if (face.get_meta("extras",{}).get("aura_face_craft")!="ten-mimik-1"
        or not face.skin or face.get_blend_shape_count()!=3):
        fail("Gerçek portre skini ve yüz hedefleri bulunamadı.");return
    var material:=face.get_surface_override_material(0) as StandardMaterial3D
    if not material or not material.vertex_color_use_as_albedo or absf(material.roughness-.60)>.001:
        fail("Gerçek ten rengini kullanan yerel malzeme korunmadı.");return
    var colors:PackedColorArray=face.mesh.surface_get_arrays(0)[Mesh.ARRAY_COLOR]
    var tones:Dictionary={}
    for color in colors:tones[color]=true
    if tones.size()<24:
        fail("Yüz gerçek ten varyasyonunu kaybetmiş.");return
    var mesh:=face.mesh as ArrayMesh
    var base:PackedVector3Array=mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
    var targets:=mesh.surface_get_blend_shape_arrays(0)
    if targets.size()!=3:
        fail("Yüzde üç ayrı gerçek hedef bulunamadı.");return
    var cheek:PackedVector3Array=targets[1][Mesh.ARRAY_VERTEX]
    var jaw:PackedVector3Array=targets[2][Mesh.ARRAY_VERTEX]
    var cheek_motion:=0.
    var jaw_motion:=0.
    if cheek.size()!=base.size() or jaw.size()!=base.size():
        fail("İki yüz hedefi temel noktalarla eşleşmiyor.");return
    for i in base.size():
        cheek_motion=maxf(cheek_motion,absf(cheek[i].y-base[i].y))
        jaw_motion=maxf(jaw_motion,absf(jaw[i].x-base[i].x))
    if cheek_motion<.003 or cheek_motion>.025 or jaw_motion<.003 or jaw_motion>.025:
        fail("Yanak ve çene fiziksel hareket eksenleri korunmadı: "+str([cheek_motion,jaw_motion]));return
    panel.trigger.pressed.emit()
    if not panel.craft_row.is_visible_in_tree():
        fail("Portre incelemesinde mimik denetimleri görünür olmalı.");return
    panel.sliders["smile"].value=.46
    panel.craft_sliders[0].value=.78
    panel.craft_sliders[1].value=.32
    if (absf(face.get_blend_shape_value(0)-.46)>.001 or absf(face.get_blend_shape_value(1)-.78)>.001
        or absf(face.get_blend_shape_value(2)-.32)>.001):
        fail("Gülümseme, yanak ve çene bağımsız denetlenemiyor.");return
    panel.trigger.pressed.emit()
    if face.get_blend_shape_value(1)!=0. or face.get_blend_shape_value(2)!=0.:
        fail("Kapatmak geçici mimikleri nötre döndürmeli.");return
    viewer.cast_picker.select(0)
    viewer.select_cast(0)
    if is_instance_valid(panel.craft_mesh) or panel.craft_row.visible:
        fail("Yüz işçiliği başka karakterlere sızmamalı.");return
    print("AURA_GODOT_FACE_CRAFT_OK: ",actor,", ",tones.size()," görünür ten tonu ve iki bağımsız yüz hedefi.")
    viewer.free()
    quit()
