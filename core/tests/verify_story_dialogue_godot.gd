extends SceneTree
## Exercise independently reopened packaged appearance, real review controls and local reset.
const POSES:={"a":"A · Açık","e":"E · Geniş","i":"İ · Dar","o":"O · Yuvarlak","u":"U · Büzük","m":"M · Dudak kapanışı"}
const PARTS:=["lip-upper","lip-lower","lip-seam"]

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA Godot diyalog: ",reason)
    quit(3)

func verify() -> void:
    if DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama yerel GLB kaynakları bırakılmadan yapılmalı.");return
    var source:=FileAccess.get_file_as_string(OS.get_cmdline_user_args()[0])
    var job=JSON.parse_string(source)
    if not job is Dictionary:
        fail("Diyalog planı doğrulanamadı.");return
    var pkg:=load("res://review.tscn") as PackedScene
    if not pkg:
        fail("Yeniden açılan inceleme sahnesi eksik.");return
    var scene=pkg.instantiate()
    root.add_child(scene)
    await process_frame
    var actor:Dictionary={}
    for candidate in scene.data["characters"]:
        if candidate["id"]==job["karakter"]:actor=candidate
    if actor.is_empty():
        fail("Doğru özgün karakter yok.");return
    for i in scene.data["locations"].size():
        if scene.data["locations"][i]["id"]==actor["location"]:
            scene.show_location(i)
            break
    var selected:=-1
    for i in scene.cast_picker.item_count:
        if str(scene.cast_picker.get_item_metadata(i))==job["karakter"]:selected=i
    if selected<0:
        fail("İnceleme menüsünde doğru oyuncu yok.");return
    scene.select_cast(selected)
    if not scene.dialogue_button.visible:
        fail("Yalnız seçili diyalog oyuncusunda düğme görünmeli.");return
    scene.dialogue_button.pressed.emit()
    if scene.current_clip!="Diyalog" or scene.active_players.size()!=1 or not scene.portrait.close_up:
        fail("İnceleme tuşu doğru diyalog ve yakın portreyi açmadı.");return
    var target:Node=scene.cast_nodes[job["karakter"]]
    var parts:Dictionary={}
    for child in target.find_children("*","MeshInstance3D",true,false):
        var mesh:=child as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        var part:String=str(info.get("aura_dialogue_part",""))
        if part in PARTS:parts[part]=mesh
    if parts.size()!=3:
        fail("Paketlenen oyuncunun üç ağı yok.");return
    var steps:Array=job["kareler"]
    var length:float=float(steps.back()["kare"]-1.)/24.
    var player:AnimationPlayer=scene.active_players[0]
    if absf(player.get_animation("Diyalog").length-length)>.001:
        fail("Paketlenen klip süresi değişti.");return
    for row in steps:
        var portion:=float(row["kare"]-1.)/(length*24.)
        scene.scrub(portion)
        for mesh:MeshInstance3D in parts.values():
            var verified:=0
            for index in mesh.get_blend_shape_count():
                var code=POSES.find_key(str(mesh.mesh.get_blend_shape_name(index)))
                if code==null:continue
                verified+=1
                var expected:=1. if row["agiz"]==code else 0.
                if absf(mesh.get_blend_shape_value(index)-expected)>.005:
                    fail("Gerçek animasyon zaman çubuğunda ağız değeri değişti.");return
            if verified!=6:
                fail("Altı bağımsız ağız kanalı eksik.");return
    scene.scrub(float(steps[3]["kare"]-1.)/(length*24.))
    scene.select_cast(0)
    if scene.dialogue_button.visible or scene.current_clip!="":
        fail("Grup görünümü seçilince tek oyuncunun diyalogu taşındı.");return
    for mesh:MeshInstance3D in parts.values():
        for index in mesh.get_blend_shape_count():
            if absf(mesh.get_blend_shape_value(index))>.005:
                fail("Önceki oyuncu ağız pozu grup görünümüne sızdı.");return
    scene.free()
    print("AURA_GODOT_OK: ",steps.size()," zaman anahtarı, 3 bağlı ağız ağı, 6 kanal ve oyuncu geçişinde sıfırlama.")
    quit()
