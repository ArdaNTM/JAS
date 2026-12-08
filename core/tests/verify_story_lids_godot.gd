extends SceneTree
# Verify actual re-opened GLB shape arrays and Godot's independent controls.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA göz açıklığı: ",reason)
    quit(3)

func verify() -> void:
    if DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama bağımsız paket üzerinde çalışmalı.");return
    var packed := load("res://review.tscn") as PackedScene
    if not packed:
        fail("Paketli inceleme sahnesi eksik.");return
    var viewer=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    var seen: Array = []
    for row in viewer.data["characters"]:
        var selected:bool=row.get("lid_expression",false)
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
        if selected!=portrait.lid_row.is_visible_in_tree() or portrait.lid_bindings.size()!=(2 if selected else 0):
            fail("Açıklık denetimi yalnız seçilen oyunculara ait olmalı.");return
        if not selected:continue
        var left:Array=portrait.lid_bindings["L"].duplicate()
        var right:Array=portrait.lid_bindings["R"].duplicate()
        portrait.lid_sliders["L"].value=-.82
        portrait.lid_sliders["R"].value=.56
        portrait.sliders["left_eye"].value=.75
        for mesh in left:
            if absf(mesh.get_blend_shape_value(1)-.205)>.005 or mesh.get_blend_shape_value(2)>.001:
                fail("Kırpma, aynı gözde açıklığı doğru bastırmadı.");return
        for mesh in right:
            if absf(mesh.get_blend_shape_value(2)-.56)>.005 or mesh.get_blend_shape_value(1)>.001:
                fail("Kırpma diğer gözün açıklığını değiştirdi.");return
        portrait.sliders["left_eye"].value=0.
        for mesh in left:
            if absf(mesh.get_blend_shape_value(1)-.82)>.005:
                fail("Kırpma bitince ayarlanmış kısma geri dönmedi.");return
        for mesh in left+right:
            if not mesh.skin or mesh.get_blend_shape_count()!=3:
                fail("Baş iskeleti veya gerçek ağ hedefleri eksik.");return
            var targets:Array=mesh.mesh.surface_get_blend_shape_arrays(0)
            var base:PackedVector3Array=mesh.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
            var close:PackedVector3Array=targets[1][Mesh.ARRAY_VERTEX]
            var wide:PackedVector3Array=targets[2][Mesh.ARRAY_VERTEX]
            if close.size()!=base.size() or wide.size()!=base.size() or base.size()<70:
                fail("Açıklık hedefleri gerçek ağı taşımıyor.");return
            var offset:=0.
            for i in base.size():
                offset=maxf(offset,absf(close[i].y-wide[i].y))
            if offset<.004:
                fail("Gömülü hedefler kapakları gerçekten açıp kısmıyor.");return
        if row.get("eye_gaze",false):
            portrait.gaze_slider.value=.61
            portrait.brow_sliders["L"].value=-.46
            if (absf(portrait.gaze_bindings[0].get_blend_shape_value(1)-.61)>.005
                or absf(portrait.brow_bindings["L"].get_blend_shape_value(1)-.46)>.005
                or absf(right[0].get_blend_shape_value(2)-.56)>.005):
                fail("Bakış, kaş ve göz açıklığı birlikte çalışmıyor.");return
        portrait.sliders["left_eye"].value=1.
        for mesh in left:
            if mesh.get_blend_shape_value(0)<.999 or mesh.get_blend_shape_value(1)>.001 or mesh.get_blend_shape_value(2)>.001:
                fail("Tam kırpma, aynı gözdeki asimetrik açıklığı tümüyle maskelemedi.");return
        for mesh in right:
            if absf(mesh.get_blend_shape_value(2)-.56)>.005:
                fail("Tam kırpma diğer gözün açıklığını değiştirdi.");return
        if row.get("eye_gaze",false):
            portrait.gaze_slider.value=-1.
            for eye in portrait.gaze_bindings:
                var extra:Dictionary=eye.get_meta("extras",{})
                var closure:=1. if extra.get("aura_face_side")=="L" else 0.
                if absf(eye.get_blend_shape_value(0)-closure)>.005 or eye.get_blend_shape_value(2)<.999:
                    fail("Tam kırpma ve uç bakış farklı ağırlıklarını kaybetti.");return
            if absf(portrait.brow_bindings["L"].get_blend_shape_value(1)-.46)>.005:
                fail("Tam kırpma veya uç bakış mevcut kaş ifadesini değiştirdi.");return
        viewer.select_cast(0)
        for mesh in left+right:
            for index in 3:
                if mesh.get_blend_shape_value(index)>.001:
                    fail("Oyuncu çıkınca göz açıklığı takılı kaldı.");return
    seen.sort()
    if seen!=["ipek","jale"]:
        fail("Tam iki özgün karakter bekleniyor.");return
    print("AURA_GODOT_OK: 16 düzenlenebilir göz yüzeyi, iki göz ayrı, kırpma ve diğer mimikler korunuyor.")
    viewer.free()
    quit()
