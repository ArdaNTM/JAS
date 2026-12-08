extends SceneTree
# Independent native scene, fixed shot and editable actor roots without input GLBs.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA mizansen: ",reason)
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
    var count:=0
    for i in viewer.data["locations"].size():
        var row:Dictionary=viewer.data["locations"][i]
        viewer.picker.select(i)
        viewer.show_location(i)
        var authored:=row.has("stage")
        if authored!=viewer.staging_button.is_visible_in_tree():
            fail("Mizansen yalnız onaylı mekânda görünmeli.");return
        if not authored:continue
        count+=1
        var plan:Dictionary=row["stage"]["plan"]
        for actor in plan["oyuncular"]:
            var node: Node3D=viewer.cast_nodes.get(actor["karakter"])
            if not node:
                fail("Gerçek sahne oyuncusu yüklenemedi.");return
            var expected:=Vector3(float(actor["x_cm"])/100.,.1,-float(actor["y_cm"])/100.)
            if not node.global_position.is_equal_approx(expected):
                fail("Onaylı oyuncu yerleşimi yeniden açılırken değişti.");return
            var expected_basis:=Basis(Vector3.UP,deg_to_rad(float(actor["yon"])))
            if not node.global_basis.is_equal_approx(expected_basis):
                fail("Onaylı oyuncu yönü yeniden açılırken değişti.");return
            if node.scene_file_path!="res://karakterler/"+actor["karakter"]+".tscn":
                fail("Düzenlenebilir gerçek oyuncu referansı kopyaya dönüştü.");return
        var before:Transform3D=viewer.camera.global_transform
        viewer.staging_button.pressed.emit()
        var expected_camera:Dictionary=plan["kamera"]
        var origin:=Vector3(expected_camera["x_cm"],expected_camera["z_cm"],-expected_camera["y_cm"])/100.
        var target:=Vector3(expected_camera["hedef_x_cm"],expected_camera["hedef_z_cm"],-expected_camera["hedef_y_cm"])/100.
        if (viewer.camera.global_transform.is_equal_approx(before)
            or not viewer.camera.global_position.is_equal_approx(origin)
            or not is_equal_approx(viewer.camera.fov,float(expected_camera["aci"]))
            or (-viewer.camera.global_basis.z).dot((target-origin).normalized())<.99999):
            fail("Gerçek Godot kamerası onaylı kareyi açmadı.");return
        var first:Node3D=viewer.cast_nodes[plan["oyuncular"][0]["karakter"]]
        var marker:=first.get_parent() as Node3D
        var start:=marker.position
        marker.position.x+=.23
        if not is_equal_approx(first.global_position.x,start.x+.23):
            fail("Sahne işareti taşınınca düzenlenebilir oyuncu hareket etmiyor.");return
        marker.position=start
        viewer.select_cast(1)
        if is_equal_approx(viewer.camera.fov,float(expected_camera["aci"])):
            fail("Oyuncu görünümüne dönünce mizansen kamerası bırakılmadı.");return
    if count!=1:
        fail("Bir özel mizansen bekleniyor.");return
    print("AURA_GODOT_OK: gerçek oyuncu kökleri, yönleri, düzenlenebilir kamera ve inceleme düğmesi.")
    viewer.free()
    quit()
