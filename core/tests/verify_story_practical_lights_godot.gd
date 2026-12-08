extends SceneTree
# Independent reopen with actual light nodes and editor-safe review controls.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA lambalar: ",reason)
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
        var authored:=row.has("practical_lights")
        if authored!=viewer.light_button.is_visible_in_tree() or authored!=not viewer.room_lamps.is_empty():
            fail("Lamba denetimi yalnız onaylı mekânda görünmeli.");return
        if not authored:continue
        if selected!=-1:
            fail("Bu paket yalnız bir onaylı lamba sahnesi taşımalı.");return
        selected=i
        for fixture in row["practical_lights"]["fixtures"]:
            var bulb:OmniLight3D=viewer.room_lamps.get(fixture["id"])
            var diffuser:MeshInstance3D=viewer.room_diffusers.get(fixture["id"])
            if not bulb or not diffuser or not bulb.visible or not bulb.shadow_enabled:
                fail("Gerçek düzenlenebilir ışık veya ışıldayan yüzey eksik.");return
            var material:=diffuser.mesh.surface_get_material(0) as BaseMaterial3D
            if (not material or not material.emission_enabled
                or not is_equal_approx(bulb.light_energy,float(fixture["guc"])/100.)
                or not is_equal_approx(bulb.omni_range,float(fixture["menzil_cm"])/100.)
                or not bulb.light_color.is_equal_approx(Color(fixture["color"]))):
                fail("Yerel ışık evreleri onaylanan bağımsız ayarları korumadı.");return
            var saved:=bulb.global_position
            var anchor:=bulb.get_parent() as Node3D
            var expected:=Vector3(float(fixture["origin"][0]),float(fixture["origin"][1]),float(fixture["origin"][2]))
            if not saved.is_equal_approx(expected):
                fail("Yerel ışık gerçek kaynak işaretine bağlanmadı.");return
            anchor.position.x+=.12
            if not bulb.global_position.is_equal_approx(saved+Vector3(.12,0.,0.)):
                fail("Düzenlenebilir lamba ışığı işareti izlemiyor.");return
            anchor.position.x-=.12
        viewer.light_button.pressed.emit()
        for id in viewer.room_lamps:
            var bulb:OmniLight3D=viewer.room_lamps[id]
            var diffuser:MeshInstance3D=viewer.room_diffusers[id]
            var original:=diffuser.mesh.surface_get_material(0) as BaseMaterial3D
            var override:=diffuser.get_surface_override_material(0) as BaseMaterial3D
            if bulb.visible or not override or override.emission_enabled or not original.emission_enabled:
                fail("Geçici ışık kapatma özgün malzemeyi değiştirdi veya yüzey yanık kaldı.");return
        viewer.light_button.pressed.emit()
        for id in viewer.room_lamps:
            if not viewer.room_lamps[id].visible or viewer.room_diffusers[id].get_surface_override_material(0)!=null:
                fail("Işıkları açmak yerel sahneyi ilk haline döndürmedi.");return
    if selected<0:
        fail("Onaylı örnek mekân olmadan test geçemez.");return
    var fixture_room:Dictionary=viewer.data["locations"][selected]
    for node in viewer.walk(viewer.active_room):
        if node is OmniLight3D and fixture_room["id"]!=viewer.data["locations"][viewer.current_location]["id"]:
            fail("Onaysız aktif odada ışık kaldı.");return
    viewer.show_location(selected)
    for bulb in viewer.room_lamps.values():
        if not bulb.visible:
            fail("Yerel sahnenin kapa-aç durumu diske yazıldı.");return
    print("AURA_GODOT_OK: gerçek yeniden açılmış ışıklar, renk/menzil, düzenlenebilir işaret ve geçici yüzey kapatma.")
    viewer.free()
    quit()
