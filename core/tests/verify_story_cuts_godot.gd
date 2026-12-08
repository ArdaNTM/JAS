extends SceneTree
# Independent reopen of editable packed .tscn and actual review controls.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA kesmeler: ",reason)
    quit(3)

func matches(viewer: Node, cut: Dictionary) -> bool:
    var values:Dictionary=cut["kamera"]
    var origin:=Vector3(values["x_cm"],values["z_cm"],-values["y_cm"])/100.
    var target:=Vector3(values["hedef_x_cm"],values["hedef_z_cm"],-values["hedef_y_cm"])/100.
    var camera:Camera3D=viewer.camera
    return (camera.global_position.is_equal_approx(origin) and is_equal_approx(camera.fov,float(values["aci"]))
            and (-camera.global_basis.z).dot((target-origin).normalized())>.999999)

func verify() -> void:
    if DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama bağımsız paket üzerinde çalışmalı.");return
    var packed := load("res://review.tscn") as PackedScene
    if not packed:
        fail("Paketli inceleme sahnesi eksik.");return
    var viewer=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    viewer.set_process(false) # Drive the real animation clock deterministically after checking entry.
    var count:=0
    for i in viewer.data["locations"].size():
        var row:Dictionary=viewer.data["locations"][i]
        viewer.picker.select(i)
        viewer.show_location(i)
        if viewer.cut_row.is_visible_in_tree() or viewer.cut_running:
            fail("Oda açılışında kesme oynatma otomatik başladı.");return
        if not row.has("stage"):
            if viewer.staging_button.is_visible_in_tree():
                fail("Onaysız mekânda mizansen göründü.");return
            continue
        count+=1
        var cuts:Array=row["stage"]["plan"]["kesmeler"]
        viewer.staging_button.pressed.emit()
        var last:=int(cuts[-1]["kare"])+47
        if (not viewer.cut_row.is_visible_in_tree() or viewer.cut_running or viewer.cut_slider.max_value!=last
            or not matches(viewer,cuts[0])):
            fail("İlk onaylı kare, boşta bekleme veya bitiş karesi yanlış.");return
        var native:Array=[]
        for node in viewer.walk(viewer.active_room):
            if node is Camera3D and str(node.name).begins_with("MizansenKamerasi_"):
                native.append(str(node.name))
        for cut in cuts:
            if not native.has("MizansenKamerasi_%d" % int(cut["kare"])):
                fail("Düzenlenebilir yerel kamera sahnede yok.");return
        if native.size()!=cuts.size():
            fail("Kamera sayısı onaylı listeyle eşleşmiyor.");return
        for j in range(1,cuts.size()):
            var frame:=int(cuts[j]["kare"])
            viewer.cut_slider.value=frame-1
            if not matches(viewer,cuts[j-1]):
                fail("Kesmeden önceki son kare yanlış kamerada.");return
            viewer.cut_slider.value=frame
            if not matches(viewer,cuts[j]) or viewer.current_cut!="kare-%d" % frame:
                fail("Kesme başlangıcında kamera veya kimlik yanlış.");return
        var next_frame:=int(cuts[1]["kare"])
        viewer.cut_slider.value=next_frame-1
        viewer.cut_play.pressed.emit()
        viewer.advance_cuts(.048)
        if not viewer.cut_running or not matches(viewer,cuts[1]):
            fail("24 fps oynatma doğru sonraki kesmeye geçmedi.");return
        viewer.cut_play.pressed.emit()
        var paused:float=viewer.cut_slider.value
        viewer.advance_cuts(.5)
        if viewer.cut_running or viewer.cut_slider.value!=paused:
            fail("Duraklatılan kurgu ilerlemeye devam etti.");return
        viewer.cut_play.pressed.emit()
        viewer.advance_cuts(20.)
        if viewer.cut_running or viewer.cut_slider.value!=last or not matches(viewer,cuts[-1]):
            fail("Son planda kesintisiz durma veya kamera yanlış.");return
        viewer.cut_play.pressed.emit()
        if not viewer.cut_running or viewer.cut_slider.value!=1 or not matches(viewer,cuts[0]):
            fail("Bitişten yeniden oynatma ilk kesmeye dönmedi.");return
        viewer.select_cast(1)
        if viewer.cut_running or viewer.cut_row.is_visible_in_tree() or not viewer.current_cut.is_empty():
            fail("Karakter incelemesine geçince kurgu saati kapanmadı.");return
    if count!=1:
        fail("Tam bir onaylanmış kurgu bekleniyor.");return
    print("AURA_GODOT_OK: gerçek kamera kesmeleri, sınır kareleri, 24 fps saat, duraklatma, bitiş ve yeniden başlatma.")
    viewer.free()
    quit()
