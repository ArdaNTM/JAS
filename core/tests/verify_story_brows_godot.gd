extends SceneTree
# Independent read of the final offline project, using real portrait sliders.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA kaş mimikleri: ",reason)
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
        var selected:bool=row.get("brow_expression",false)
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
        if selected!=portrait.brow_row.is_visible_in_tree() or portrait.brow_bindings.size()!=(2 if selected else 0):
            fail("Ayrı kaş denetimleri yalnız seçilen oyunculara ait olmalı.");return
        if not selected:continue
        var left:MeshInstance3D=portrait.brow_bindings["L"]
        var right:MeshInstance3D=portrait.brow_bindings["R"]
        for brow in [left,right]:
            if not brow.skin or brow.get_blend_shape_count()!=3:
                fail("Gerçek düzenlenebilir kaş ağı veya iskelet bağlaması eksik.");return
            var targets:Array=brow.mesh.surface_get_blend_shape_arrays(0)
            var base:PackedVector3Array=brow.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
            var furrow:PackedVector3Array=targets[1][Mesh.ARRAY_VERTEX]
            var arch:PackedVector3Array=targets[2][Mesh.ARRAY_VERTEX]
            if furrow.size()!=base.size() or arch.size()!=base.size() or base.size()<100:
                fail("Native hedefler temel ağı taşımıyor.");return
            var depth_min:=INF
            var depth_max:=-INF
            for i in base.size():
                var delta:=furrow[i].y-base[i].y
                depth_min=minf(depth_min,delta)
                depth_max=maxf(depth_max,delta)
            if depth_min>-.004 or depth_max-depth_min<.004:
                fail("Native kaş eğrisi gerçek iç uç hareketini kaybetti.");return
        portrait.sliders["brows"].value=.50
        portrait.brow_sliders["L"].value=-.80
        portrait.brow_sliders["R"].value=.56
        if (absf(left.get_blend_shape_value(1)-.80)>.005 or left.get_blend_shape_value(2)>.001
            or absf(right.get_blend_shape_value(2)-.56)>.005 or right.get_blend_shape_value(1)>.001
            or absf(left.get_blend_shape_value(0)-.10)>.005 or absf(right.get_blend_shape_value(0)-.22)>.005):
            fail("Karşıt kaşlar veya toplam mimik şiddeti yanlış.");return
        if row.get("eye_gaze",false):
            portrait.gaze_slider.value=.61
            portrait.sliders["left_eye"].value=.72
            for eye in portrait.gaze_bindings:
                var extra:Dictionary=eye.get_meta("extras",{})
                var expected:=.72 if extra.get("aura_face_side")=="L" else 0.
                if absf(eye.get_blend_shape_value(0)-expected)>.005 or absf(eye.get_blend_shape_value(1)-.61)>.005:
                    fail("Kaş, bakış ve kırpma bağımsız çalışmıyor.");return
            if absf(right.get_blend_shape_value(2)-.56)>.005:
                fail("Göz denetimi kaş mimiğini sıfırladı.");return
        var before_compare:=[read_weights(left),read_weights(right)]
        var other_before:=values_without_brows(portrait)
        if portrait.brow_compare.disabled:
            fail("Düzenlenen kaşlar nötrle karşılaştırılabilmeli.");return
        portrait.brow_compare.toggled.emit(true)
        if read_weights(left)!=Vector3.ZERO or read_weights(right)!=Vector3.ZERO:
            fail("Nötr karşılaştırma yalnız kaşları geçici sıfırlamadı.");return
        if other_before!=values_without_brows(portrait):
            fail("Nötr karşılaştırma bakışı veya göz kapamayı değiştirdi.");return
        if (portrait.brow_compare.text!="Mimiğe geri dön" or not portrait.brow_preset.disabled
            or portrait.brow_sliders["L"].editable or portrait.sliders["brows"].editable):
            fail("Nötr görüntü ile düzenleme birbirine karışıyor.");return
        if portrait.brow_readouts["L"].text!="Nötr" or portrait.brow_readouts["R"].text!="Nötr":
            fail("Nötr görüntü kendi sayısal durumunu göstermeli.");return
        portrait.brow_preset.item_selected.emit(3)
        if read_weights(left)!=Vector3.ZERO or read_weights(right)!=Vector3.ZERO:
            fail("Karşılaştırma sırasında gizli preset uygulanmamalı.");return
        portrait.brow_compare.toggled.emit(false)
        if [read_weights(left),read_weights(right)]!=before_compare:
            fail("Nötrden dönerken önceki yüz kaş değerleri birebir korunmadı.");return
        if portrait.brow_readouts["L"].text!="Çatma %80" or portrait.brow_readouts["R"].text!="Kavis %56":
            fail("Çatma ve kavis için ayrı oranlar gösterilmeli.");return
        portrait.brow_preset.item_selected.emit(3)
        if portrait.brow_preset.selected!=3 or absf(left.get_blend_shape_value(2)-.61)>.005 or absf(right.get_blend_shape_value(1)-.37)>.005:
            fail("Kuşkulu mimik iki gerçekten farklı kaş hedefini seçmeli.");return
        if other_before!=values_without_brows(portrait):
            fail("Kaş şablonu gözleri veya diğer mimikleri değiştirdi.");return
        portrait.brow_sliders["R"].value=-.19
        if portrait.brow_preset.selected!=0 or portrait.brow_readouts["R"].text!="Çatma %19":
            fail("Elle düzenlenmiş mimik artık şablon adıyla görünmemeli.");return
        portrait.brow_compare.toggled.emit(true)
        portrait.brow_reset.pressed.emit()
        if portrait.brow_compare.button_pressed or not portrait.brow_compare.disabled:
            fail("Yalnız kaşları sıfırlama nötr karşılaştırmayı da kapatmalı.");return
        if read_weights(left)!=Vector3.ZERO or read_weights(right)!=Vector3.ZERO:
            fail("Yalnız kaşları sıfırlama bütün kaş karışımını temizlemeli.");return
        if other_before!=values_without_brows(portrait):
            fail("Kaş sıfırlama diğer mimikleri temizledi.");return
        portrait.brow_preset.item_selected.emit(4)
        portrait.brow_compare.toggled.emit(true)
        viewer.select_cast(0)
        if portrait.brow_compare.button_pressed or portrait.close_up:
            fail("Karakter değişince geçici karşılaştırma taşınamaz.");return
        for brow in [left,right]:
            for index in 3:
                if brow.get_blend_shape_value(index)>.001:
                    fail("Oyuncu çıkınca kaş mimiği takılı kaldı.");return
    seen.sort()
    if seen!=["ipek","jale"]:
        fail("Tam iki özgün karakter bekleniyor.");return
    print("AURA_GODOT_OK: 4 düzenlenebilir kaş, gerçek preset ve nötr A/B, bağımsız bakış ve kırpma.")
    viewer.free()
    quit()

func read_weights(mesh:MeshInstance3D)->Vector3:
    return Vector3(mesh.get_blend_shape_value(0),mesh.get_blend_shape_value(1),mesh.get_blend_shape_value(2))

func values_without_brows(portrait)->Array:
    var snapshot:=[]
    for channel in ["smile","left_eye","right_eye"]:
        for record in portrait.bindings[channel]:
            snapshot.append(record[0].get_blend_shape_value(record[1]))
    for eye in portrait.gaze_bindings:
        snapshot.append(read_weights(eye))
    return snapshot
