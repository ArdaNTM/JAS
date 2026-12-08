extends SceneTree
# Independent real packed scenes, camera switches and cross-location controls.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA öykü kurgusu: ",reason)
    quit(3)

func live_frame(viewer: Node, window: Dictionary, frame: int) -> bool:
    var row:Dictionary=viewer.data["locations"][viewer.current_location]
    if row["id"]!=window["id"] or viewer.active_room.scene_file_path!="res://mekanlar/"+row["id"]+".tscn":
        return false
    var stage:Dictionary=row["stage"]["plan"]
    var sequence: Array=stage.get("kesmeler",[{"kare":1,"kamera":stage["kamera"]}])
    var local:=frame-int(window["first"])+1
    var shot:Dictionary=sequence[0]
    for cut in sequence:
        if local>=int(cut["kare"]):shot=cut
    var camera:Dictionary=shot["kamera"]
    var origin:=Vector3(camera["x_cm"],camera["z_cm"],-camera["y_cm"])/100.
    var target:=Vector3(camera["hedef_x_cm"],camera["hedef_z_cm"],-camera["hedef_y_cm"])/100.
    if (not viewer.camera.global_position.is_equal_approx(origin)
        or not is_equal_approx(viewer.camera.fov,float(camera["aci"]))
        or (-viewer.camera.global_basis.z).dot((target-origin).normalized())<.99999
        or viewer.current_cut!="kare-%d" % int(shot["kare"])):
        return false
    if viewer.cast_nodes.size()!=stage["oyuncular"].size():
        return false
    for actor in stage["oyuncular"]:
        var node: Node3D=viewer.cast_nodes.get(actor["karakter"])
        if not node or node.scene_file_path!="res://karakterler/"+actor["karakter"]+".tscn":
            return false
        var position:=Vector3(actor["x_cm"],10.,-actor["y_cm"])/100.
        if not node.global_position.is_equal_approx(position):
            return false
    return true

func verify() -> void:
    if DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama bağımsız paket üzerinde çalışmalı.");return
    var packed := load("res://review.tscn") as PackedScene
    if not packed:
        fail("Paketli inceleme sahnesi eksik.");return
    var viewer=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    viewer.set_process(false)
    if not viewer.montage_button.is_visible_in_tree() or viewer.cut_row.is_visible_in_tree() or viewer.cut_running:
        fail("Kurgu elle açılmalı ve kendiliğinden oynamamalı.");return
    var windows: Array=viewer.data["montage"]["rooms"]
    var last:=int(windows[-1]["last"])
    viewer.montage_button.pressed.emit()
    if not viewer.montage_active or viewer.cut_running or viewer.cut_slider.max_value!=last or not live_frame(viewer,windows[0],1):
        fail("İlk onaylı oda, kamera veya duraklama yanlış.");return
    for i in windows.size():
        var segment:Dictionary=windows[i]
        for frame in [int(segment["first"]),int(segment["last"])]:
            viewer.cut_slider.value=frame
            if not live_frame(viewer,segment,frame):
                fail("Kare %d odasına, oyuncularına veya kamerasına uymuyor." % frame);return
        var stage:Dictionary=viewer.data["locations"][viewer.current_location]["stage"]["plan"]
        for cut in stage.get("kesmeler",[]):
            var absolute:=int(segment["first"])+int(cut["kare"])-1
            viewer.cut_slider.value=absolute
            if not live_frame(viewer,segment,absolute):
                fail("Oda içi kesme mutlak zaman çizgisinde kaydı.");return
    var boundary:=int(windows[1]["first"])
    viewer.cut_slider.value=boundary-1
    var prior_room: Node3D=viewer.active_room
    viewer.cut_play.pressed.emit()
    viewer.advance_cuts(.048)
    if (not viewer.cut_running or is_instance_valid(prior_room) or viewer.cut_slider.value!=boundary
        or not live_frame(viewer,windows[1],boundary)):
        fail("Gerçek oynatma sınırda önceki odayı bırakıp yeni mekâna geçmedi.");return
    viewer.cut_play.pressed.emit()
    viewer.advance_cuts(1.)
    if viewer.cut_running or viewer.cut_slider.value!=boundary:
        fail("Oda sınırında duraklatma çalışmadı.");return
    viewer.cut_play.pressed.emit()
    viewer.advance_cuts(40.)
    if viewer.cut_running or viewer.cut_slider.value!=last or not live_frame(viewer,windows[-1],last):
        fail("Son mekânın son karesinde oynatma durmadı.");return
    viewer.cut_play.pressed.emit()
    if not viewer.cut_running or viewer.cut_slider.value!=1 or not live_frame(viewer,windows[0],1):
        fail("Son kareden yeniden oynatma ilk sahneye dönmedi.");return
    viewer.select_cast(1)
    if viewer.cut_running or viewer.montage_active or viewer.cut_row.is_visible_in_tree():
        fail("Özel karakter incelemesi kurguyu kapatmadı.");return
    print("AURA_GODOT_OK: gerçek oda değişimleri, tüm sınırlar, oda içi kareler, başa dönüş ve oyuncu kapanışı.")
    viewer.free()
    quit()
