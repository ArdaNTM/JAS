extends SceneTree
# Native packed scene and real movable module meshes, no source GLB present.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA duvar rafı: ",reason)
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
    var tested_bins:=0
    for i in viewer.data["locations"].size():
        var row:Dictionary=viewer.data["locations"][i]
        viewer.picker.select(i)
        viewer.show_location(i)
        var authored:=row.has("wall_storage")
        if authored!=viewer.rack_row.is_visible_in_tree() or authored!=viewer.rack_mount.has("rack"):
            fail("Duvar rafı yalnız onaylı atölyede görünmeli.");return
        if not authored:continue
        if selected!=-1:
            fail("Bir onaylı duvar rafı bekleniyor.");return
        selected=i
        var kit:Node3D=viewer.rack_mount["rack"]
        var modules:Dictionary=viewer.rack_mount["modules"]
        var moves:Dictionary=viewer.rack_mount["moves"]
        var starting:=kit.global_transform
        viewer.frame_rack()
        if viewer.camera.global_position.distance_to(kit.global_position)>3.2:
            fail("Raf inceleme kamerası gerçek sahneye yaklaşmadı.");return
        if row.has("workbench"):
            viewer.bench_sliders[1][1].value=.37
        var clicked:=[]
        for entry in row["wall_storage"]["modules"]:
            var slot:=int(entry["slot"])
            var module:Node3D=modules.get(slot)
            if not module or module.get_meta("extras",{}).get("aura_rack_module")!=entry["kind"]:
                fail("Gerçek modül sırası korunmadı.");return
            var slider:HSlider=viewer.rack_sliders[slot][1]
            if bool(entry["movable"])!=slider.is_visible_in_tree():
                fail("Yalnız kutu taşıyan modüle hareket denetimi verilmeli.");return
            if not entry["movable"]:continue
            tested_bins+=1
            var move:Dictionary=moves[slot]
            var basket:Node3D=move["basket"]
            var grip:MeshInstance3D
            for part in basket.get_children():
                if part.get_meta("extras",{}).get("aura_rack_piece")=="handle":
                    grip=part as MeshInstance3D
            if not grip or not grip.mesh:
                fail("Gerçek kutu kulpu yüklenmedi.");return
            var before:=grip.global_position
            slider.value=1.
            var expected:=Vector3.BACK*float(move["travel"])
            if not (grip.global_position-before).is_equal_approx(expected) or not kit.global_transform.is_equal_approx(starting):
                fail("Kutu rafı sabit kalırken gerçek kulpun tam mesafeyi gitmesi gerekiyor.");return
            for other in moves:
                if int(other)!=slot and not moves[other]["basket"].position.is_equal_approx(moves[other]["closed"]):
                    fail("Komşu kutu da hareket etti.");return
            viewer.move_rack_bin(4.,slot)
            if not (grip.global_position-before).is_equal_approx(expected):
                fail("Onaylı kutu açılma sınırı aşıldı.");return
            viewer.move_rack_bin(-2.,slot)
            if not grip.global_position.is_equal_approx(before):
                fail("Kutu yerinden geriye kaydı.");return
            slider.value=.40
            if not (grip.global_position-before).is_equal_approx(expected*.40):
                fail("Kısmi açılma gerçek hareket üretmedi.");return
            viewer.reset_rack_bins()
            if slider.value!=0. or not grip.global_position.is_equal_approx(before):
                fail("Yerine koyma hareketi gerçek konumu geri getirmedi.");return
            clicked.append(slot)
        if clicked.is_empty():
            fail("Gerçek kutu hareketi denenmedi.");return
        if row.has("workbench") and not is_equal_approx(viewer.bench_sliders[1][1].value,.37):
            fail("Duvar rafı kontrolü ayrı tezgâhı sıfırladı.");return
        if row.has("practical_lights") and not viewer.light_button.is_visible_in_tree():
            fail("Duvar rafı ayrı ışık planını gizledi.");return
        viewer.rack_sliders[clicked[0]][1].value=1.
    if selected<0:
        fail("Onaylı örnek mekân olmadan test geçemez.");return
    viewer.show_location(selected)
    for mount in viewer.rack_mount["moves"].values():
        if not mount["basket"].position.is_equal_approx(mount["closed"]):
            fail("Geçici kutu önizlemesi dosyaya kaydedildi.");return
    print("AURA_GODOT_OK: gerçek modüller ve %d ayrı hareketli kutu; tezgâh ve ışık birbirinden bağımsız." % tested_bins)
    viewer.free()
    quit()
