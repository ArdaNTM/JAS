extends SceneTree
# Offline reopen and exact native drawer controls, not a string or animation preview.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA tezgâh: ",reason)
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
    var selected:=-1
    for i in viewer.data["locations"].size():
        var row:Dictionary=viewer.data["locations"][i]
        viewer.picker.select(i)
        viewer.show_location(i)
        var authored:=row.has("workbench")
        if authored!=viewer.bench_row.is_visible_in_tree() or authored!=viewer.bench_mount.has("bench"):
            fail("Tezgâh yalnız onaylı atölyede görünmeli.");return
        if not authored:continue
        if selected!=-1:
            fail("Tam bir onaylı tezgâh bekleniyor.");return
        selected=i
        var checks:Dictionary=row["workbench"]
        var fixed:Node3D=viewer.bench_mount["bench"]
        var mounts:Dictionary=viewer.bench_mount["drawers"]
        if mounts.size()!=checks["drawers"].size():
            fail("Gerçek çekmece sayısı onaylı planla eşleşmiyor.");return
        var starting:=fixed.global_transform
        viewer.frame_bench()
        if viewer.camera.global_position.distance_to(fixed.global_position)>3.2:
            fail("Atölye tezgâhı kadraja yaklaşmadı.");return
        for record in checks["drawers"]:
            var slot:=int(record["slot"])
            var mount:Dictionary=mounts[slot]
            var drawer:Node3D=mount["drawer"]
            var slider:HSlider=viewer.bench_sliders[slot][1]
            var body:MeshInstance3D
            for node in drawer.get_children():
                if node.get_meta("extras",{}).get("aura_bench_part")=="handle":
                    body=node as MeshInstance3D
            if not body or not body.mesh or not slider.is_visible_in_tree():
                fail("Gerçek çekmece kulpu veya denetimi eksik.");return
            var start:=body.global_position
            slider.value=1.
            var expected:=Vector3.BACK*float(record["travel"])
            if not (body.global_position-start).is_equal_approx(expected) or not fixed.global_transform.is_equal_approx(starting):
                fail("Açılan çekmecenin gövdesi ve kulpu gerçek mesafeyi taşımadı.");return
            for other in mounts:
                if int(other)!=slot and not mounts[other]["drawer"].position.is_equal_approx(mounts[other]["closed"]):
                    fail("Komşu çekmeceler de hareket etti.");return
            viewer.move_drawer(4.,slot)
            if not (body.global_position-start).is_equal_approx(expected):
                fail("Maksimum ray mesafesi aşıldı.");return
            viewer.move_drawer(-3.,slot)
            if not body.global_position.is_equal_approx(start):
                fail("Kapalı çekmece gövdeden içeri kaydı.");return
            slider.value=.37
            if not (body.global_position-start).is_equal_approx(expected*.37):
                fail("Kısmi açılma gerçek hareket üretmedi.");return
            viewer.close_drawers()
            if slider.value!=0. or not body.global_position.is_equal_approx(start):
                fail("Tezgâh önizlemesi geri alınabilir değil.");return
        if mounts.size()==2 and viewer.bench_sliders[3][1].is_visible_in_tree():
            fail("Olmayan üçüncü çekmece için denetim gösterildi.");return
        viewer.bench_sliders[1][1].value=1.
        if row.has("practical_lights") and not viewer.light_button.is_visible_in_tree():
            fail("Tezgâh onaylı atölye aydınlatmasını kaldırdı.");return
    if selected<0:
        fail("Onaylı örnek tezgâh olmadan test geçemez.");return
    viewer.show_location(selected)
    for mount in viewer.bench_mount["drawers"].values():
        if not mount["drawer"].position.is_equal_approx(mount["closed"]):
            fail("Geçici çekmece önizlemesi kaydedildi.");return
    print("AURA_GODOT_OK: gerçek tezgâh ve ayrı kulplar, bağımsız sürgüler, sınırlar ve geçici sıfırlama.")
    viewer.free()
    quit()
