extends SceneTree
# Independent test of packed actor scenes and the shipped review controls.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA bakış: ", reason)
    quit(3)

func verify() -> void:
    if DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama bağımsız paket üzerinde çalışmalı.");return
    var packed := load("res://review.tscn") as PackedScene
    if not packed:
        fail("İnceleme bulunamadı.");return
    var viewer=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    var seen: Array = []
    for row in viewer.data["characters"]:
        var selected:bool = row.get("eye_gaze",false)
        if selected:seen.append(row["id"])
        for location in viewer.data["locations"].size():
            if viewer.data["locations"][location]["id"]==row["location"]:
                viewer.show_location(location)
                break
        var item:=-1
        for i in viewer.cast_picker.item_count:
            if viewer.cast_picker.get_item_metadata(i)==row["id"]:item=i
        if item<1:
            fail("Oyuncu bulunamadı: "+row["id"]);return
        viewer.select_cast(item)
        var portrait=viewer.portrait
        portrait.trigger.pressed.emit()
        if selected!=portrait.gaze_row.is_visible_in_tree() or portrait.gaze_bindings.size()!=(8 if selected else 0):
            fail("Bakış denetimi yalnız seçilen oyunculara ait olmalı.");return
        if not selected:continue
        portrait.gaze_slider.value=.83
        portrait.sliders["left_eye"].value=.77
        var stayed: Array = portrait.gaze_bindings.duplicate()
        for obj in stayed:
            var mesh:=obj as MeshInstance3D
            var extra:Dictionary=mesh.get_meta("extras",{})
            var all_shapes:Array=mesh.mesh.surface_get_blend_shape_arrays(0)
            var base:PackedVector3Array=mesh.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
            var left:PackedVector3Array=all_shapes[1][Mesh.ARRAY_VERTEX]
            var right:PackedVector3Array=all_shapes[2][Mesh.ARRAY_VERTEX]
            if left.size()!=base.size() or right.size()!=base.size() or left.is_empty() or not mesh.skin:
                fail("Gerçek düzenlenebilir bakış ağı içe alınmadı.");return
            # Godot reports absolute shape coordinates in the ArrayMesh surface API.
            if (left[0]-base[0]).length()<.003 or (right[0]-base[0]).length()<.003 or (left[0]+right[0]-2.*base[0]).length()>.00001:
                fail("Godot düzenlenebilir ağın karşılıklı hedefleri kayıp.");return
            var wink:=.77 if extra.get("aura_face_side")=="L" else 0.
            if absf(mesh.get_blend_shape_value(0)-wink)>.005 or absf(mesh.get_blend_shape_value(1)-.83)>.005 or mesh.get_blend_shape_value(2)>.001:
                fail("Bakış ve göz kırpma bağımsız çalışmıyor.");return
            if row["id"]=="ipek" and extra.get("aura_portrait_part")=="iris":
                var material:=mesh.get_surface_override_material(0) as BaseMaterial3D
                if not material or not material.vertex_color_use_as_albedo:
                    fail("Ayrıntılı pigment, bakışla birlikte korunmalı.");return
        portrait.gaze_slider.value=-.62
        for mesh in stayed:
            if mesh.get_blend_shape_value(1)>.001 or absf(mesh.get_blend_shape_value(2)-.62)>.005:
                fail("Yön değiştirme önceki hedefi bırakmadı.");return
        viewer.select_cast(0)
        for mesh in stayed:
            for index in 3:
                if mesh.get_blend_shape_value(index)>.001:
                    fail("Oyuncu çıkınca bakış veya göz kırpma takılı kaldı.");return
    seen.sort()
    if seen!=["ipek","jale"]:
        fail("Tam iki özgün karakter bekleniyor.");return
    print("AURA_GODOT_OK: gerçek paket, 16 düzenlenebilir bakış yüzeyi ve bağımsız göz kırpma.")
    viewer.free()
    quit()
