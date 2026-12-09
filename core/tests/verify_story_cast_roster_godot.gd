extends SceneTree
# Independent check of actual offline scenes after the Godot import workspace is removed.
func _initialize() -> void:
    run.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA kadro: "+reason)
    quit(3)

func run() -> void:
    var args:=OS.get_cmdline_user_args()
    var expected:int=int(args[0]) if not args.is_empty() else 25
    if DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama bağımsız paket üzerinde çalışmalı.");return
    var packed := load("res://review.tscn") as PackedScene
    if not packed:
        fail("Paketli inceleme sahnesi eksik.");return
    var viewer=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    var catalog:Array=viewer.data["characters"]
    var rooms:Array=viewer.data["locations"]
    if catalog.size()!=expected or rooms.size()<1:
        fail("Onaylı kadronun tamamı açılmadı.");return
    var assigned:Dictionary={}
    var dense:=false
    for i in rooms.size():
        viewer.show_location(i)
        var row:Dictionary=rooms[i]
        var cast:Array=row["cast"]
        if viewer.cast_nodes.size()!=cast.size() or viewer.cast_picker.item_count!=cast.size()+1:
            fail("Seçilebilir karakter ve mekân listesi eşleşmiyor.");return
        dense=dense or cast.size()>10
        var origins:Array[Vector3]=[]
        for j in cast.size():
            var identifier:String=cast[j]
            var person:Node3D=viewer.cast_nodes.get(identifier)
            if (not is_instance_valid(person) or assigned.has(identifier)
                or person.get_parent().get_meta("extras",{}).get("aura_character_id")!=identifier
                or person.scene_file_path!="res://karakterler/"+identifier+".tscn"
                or viewer.cast_picker.get_item_metadata(j+1)!=identifier):
                fail("Gerçek sahne veya karakter sırası değişti: "+identifier);return
            assigned[identifier]=row["id"]
            var pos:=person.global_position
            if absf(pos.x)>1.81 or absf(pos.z)>2.10 or absf(pos.y-.12)>.0005:
                fail("Kadro işareti düzenleme alanının dışında: "+identifier);return
            for other in origins:
                if pos.distance_to(other)<.81:
                    fail("İki başlangıç aynı yere oturdu: "+identifier);return
            origins.append(pos)
            var found_rig:=false
            var found_animation:=false
            for node in viewer.walk(person):
                if node is Skeleton3D and node.get_bone_count()>=16:found_rig=true
                if node is AnimationPlayer and node.has_animation("Adım") and node.has_animation("Bekleme"):
                    found_animation=true
            if not found_rig or not found_animation:
                fail("Yüklü kişi gerçek düzenlenebilir iskelet taşımıyor: "+identifier);return
        viewer.cast_picker.select(cast.size())
        viewer.select_cast(cast.size())
        if viewer.focused_character!=cast.back():
            fail("Son oyuncu kesilmeden bireysel seçilebilmeli.");return
    if assigned.size()!=expected or (expected>10 and not dense):
        fail("Tam ve yoğun örnek kadro açılmadı.");return
    for character in catalog:
        if assigned.get(character["id"])!=character["location"]:
            fail("Onaylı mekân bağı değişti.");return
    print("AURA_GODOT_ROSTER_OK: ",expected," gerçek iskeletli karakter, ",rooms.size(),
          " mekân, yoğun yerleşim, eşsiz konum ve son oyuncu seçimi.")
    viewer.free()
    quit()
