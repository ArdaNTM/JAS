extends SceneTree
## Inspect the independently reopened Godot project and real wink controls.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA iris: ",reason)
    quit(3)

func verify() -> void:
    if DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama, kaynaklar çıkarıldıktan sonra çalışmalı.");return
    var packed:=load("res://review.tscn") as PackedScene
    if not packed:
        fail("Godot inceleme sahnesi eksik.");return
    var viewer=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    var actual:Dictionary={}
    for row in viewer.data["characters"]:
        if not row.get("iris_detail",false):continue
        actual[row["id"]]=true
        for location in viewer.data["locations"].size():
            if viewer.data["locations"][location]["id"]==row["location"]:
                viewer.show_location(location)
                break
        var item:=-1
        for i in viewer.cast_picker.item_count:
            if viewer.cast_picker.get_item_metadata(i)==row["id"]:item=i
        if item<1:
            fail("Özgün oyuncu doğrulanamadı.");return
        viewer.select_cast(item)
        var parts:Dictionary={}
        var actor:Node=viewer.cast_nodes[row["id"]]
        for child in actor.find_children("*","MeshInstance3D",true,false):
            var mesh:=child as MeshInstance3D
            var extra:Dictionary=mesh.get_meta("extras",{})
            if extra.get("aura_portrait_part")!="iris":continue
            var side:String=extra.get("aura_face_side","")
            if side=="" or parts.has(side):
                fail("Yinelenen iris.");return
            var material:=mesh.get_surface_override_material(0) as BaseMaterial3D
            if not material or not material.vertex_color_use_as_albedo or absf(material.roughness-.36)>.002:
                fail("Gerçek gömülü iris renkleri düzenlenebilir malzemede görünmüyor.");return
            if not mesh.skin or mesh.mesh.surface_get_arrays(0)[Mesh.ARRAY_COLOR].size()!=1730:
                fail("Renkli iris ağı veya baş bağlaması eksik.");return
            if mesh.get_blend_shape_count()!=1 or mesh.mesh.get_blend_shape_name(0)!="Göz kapama":
                fail("İris doğal göz kapama biçimini kaybetti.");return
            parts[side]=mesh
        if not parts.has("L") or not parts.has("R"):
            fail("Her iki iris gerekli.");return
        var portrait=viewer.portrait
        portrait.trigger.pressed.emit()
        portrait.sliders["left_eye"].value=.87
        if absf(parts["L"].get_blend_shape_value(0)-.87)>.005 or parts["R"].get_blend_shape_value(0)>.001:
            fail("Yeni iris ağlarında bağımsız sol göz kapama bozuldu.");return
        portrait.sliders["left_eye"].value=0.
        portrait.sliders["right_eye"].value=.73
        if absf(parts["R"].get_blend_shape_value(0)-.73)>.005 or parts["L"].get_blend_shape_value(0)>.001:
            fail("Yeni iris ağlarında bağımsız sağ göz kapama bozuldu.");return
        viewer.select_cast(0)
        if parts["R"].get_blend_shape_value(0)>.001:
            fail("Oyuncu bırakılırken iris açılmadı.");return
    if not actual.has("ipek") or not actual.has("jale") or actual.size()!=2:
        fail("Yalnız iki onaylı oyuncu ayrıntılı iris almalı.");return
    print("AURA_GODOT_OK: 2 özgün oyuncuda 4 düzenlenebilir renkli iris, gerçek bağımsız göz kapama ve oyuncu geçişi.")
    viewer.free()
    quit()
