extends SceneTree
# Original standalone viewer: each selected actor controls its own native skin/morphs.
func _initialize() -> void:
    run.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA çoklu yüz: ",reason)
    quit(3)

func run() -> void:
    var scene:=load("res://review.tscn") as PackedScene
    if not scene or DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama bağımsız paket üzerinde çalışmalı.");return
    var viewer=scene.instantiate()
    root.add_child(viewer)
    await process_frame
    var story:Dictionary=viewer.data
    var selected:Array=story["face_craft_review"]["yuz_isciligi"]
    var encountered:Dictionary={}
    var plain_count:=0
    if selected.size()<2:
        fail("Birden fazla ayrı onaylı oyuncu bekleniyor.");return
    for i in story["locations"].size():
        viewer.show_location(i)
        var row:Dictionary=story["locations"][i]
        var cast:Array=row["cast"]
        if viewer.cast_picker.item_count!=cast.size()+1:
            fail("Yerel sahnenin gerçek tüm oyuncuları incelenebilir olmalı.");return
        for j in cast.size():
            viewer.cast_picker.select(j+1)
            viewer.select_cast(j+1)
            var key:String=cast[j]
            if viewer.focused_character!=key:
                fail("Gerçek sahnenin oyuncu seçimi beklenen kimliğe gitmedi.");return
            var panel=viewer.portrait
            var face:=panel.craft_mesh as MeshInstance3D
            if not key in selected:
                if is_instance_valid(face) or panel.craft_row.visible:
                    fail("Onaysız oyuncuya yüz işçiliği sızdı: "+key);return
                plain_count+=1
                continue
            if not is_instance_valid(face) or not panel.craft_row.visible or not face.skin:
                fail("Gerçek yüz işçiliği denetimi seçilen oyuncuda eksik: "+key);return
            var paint:=face.get_surface_override_material(0) as StandardMaterial3D
            var mesh:=face.mesh as ArrayMesh
            if not paint or not paint.vertex_color_use_as_albedo or mesh.get_blend_shape_count()!=3:
                fail("Gerçek ten rengi ve üç düzenlenebilir yüz biçimi eksik: "+key);return
            var colors:PackedColorArray=mesh.surface_get_arrays(0)[Mesh.ARRAY_COLOR]
            var tones:Dictionary={}
            for c in colors:tones[c]=true
            if tones.size()<24:
                fail("Seçilen yüz gerçek bölgesel ten çeşitliliğini kaybetti: "+key);return
            panel.trigger.pressed.emit()
            if not panel.craft_row.is_visible_in_tree():
                fail("Portreye yaklaşınca kontrol gösterilmeli: "+key);return
            panel.craft_sliders[0].value=.69
            panel.craft_sliders[1].value=.31
            if absf(face.get_blend_shape_value(1)-.69)>.001 or absf(face.get_blend_shape_value(2)-.31)>.001:
                fail("İki yüz hedefi aynı görsel değere bağlanmadı: "+key);return
            panel.trigger.pressed.emit()
            if face.get_blend_shape_value(1)!=0. or face.get_blend_shape_value(2)!=0.:
                fail("Geçici yüz değerleri portreden çıkınca temizlenmeli: "+key);return
            encountered[key]=tones.size()
    if encountered.size()!=selected.size() or plain_count+encountered.size()!=story["characters"].size():
        fail("Tam seçili/normal kadro sayısı ve kimlikler eşleşmiyor.");return
    for key in selected:
        if not encountered.has(key):
            fail("Sondaki veya başka odadaki seçili yüz kayboldu.");return
    print("AURA_GODOT_FACE_GROUP_OK: ",selected," · ",encountered," gerçek ten renkleri · ",plain_count," seçilmemiş oyuncu aynı.")
    viewer.free()
    quit()
