extends SceneTree
# Real packed V2 actor/rig and clips, actual key dispatch, reversible resident mask.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA oynanabilir kişi: ",reason)
    quit(3)

func key(code: Key,down: bool) -> void:
    var event:=InputEventKey.new()
    event.keycode=code
    event.physical_keycode=code
    event.pressed=down
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    await process_frame

func bones(skeleton: Skeleton3D) -> Array[Quaternion]:
    var result:Array[Quaternion]=[]
    for i in skeleton.get_bone_count():result.append(skeleton.get_bone_pose_rotation(i))
    return result

func active_player(quest: Node,id: String) -> bool:
    return is_instance_valid(quest.avatar) and quest.avatar.get_meta("aura_playable_actor")==id and         quest.avatar.scene_file_path=="res://karakterler/"+id+".tscn" and         quest.play_mount.get("skeleton") is Skeleton3D and quest.play_mount.get("player") is AnimationPlayer

func approach(quest: Node) -> bool:
    var destination: Vector3=quest.anchor.global_position
    for axis in [0,2]:
        var goal:float=destination[axis]
        var pos:float=quest.avatar.global_position[axis]
        if absf(goal-pos)<.12:continue
        var control:Key=KEY_RIGHT if axis==0 else KEY_DOWN
        if goal<pos:control=KEY_LEFT if axis==0 else KEY_UP
        await key(control,true)
        for t in 36:
            quest.tick(.10)
            var now:float=quest.avatar.global_position[axis]
            if absf(now-goal)<.14:break
        await key(control,false)
    return quest.near_marker()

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
    var quest=viewer.quest
    var plan:Dictionary=viewer.data["quest_route"]["plan"]
    var role:String=plan.get("oyuncu","")
    if int(plan["surum"])!=2 or role.is_empty() or is_instance_valid(quest.avatar):
        fail("Yalnız V2 paketi açık başlatma sonrası oyuncu bağlamalı.");return
    quest.intro.pressed.emit()
    if not active_player(quest,role):
        fail("Aynı hazır düzenlenebilir karakter ve gerçek iskelet yüklenmedi.");return
    var resident: Node3D=viewer.cast_nodes.get(role)
    if not is_instance_valid(resident) or resident.visible or quest.play_mount["resident"]!=resident:
        fail("Örnek kişinin aynı odadaki ikinci görünümü maskelenmedi.");return
    if resident==quest.avatar or resident.scene_file_path!=quest.avatar.scene_file_path:
        fail("Oynanabilir kişi, ayrı ama aynı yerel sahneden gelmeli.");return
    var fixed:=resident.global_transform
    var stepped:Vector3=quest.avatar.global_position
    var before_y:=stepped.y
    if absf(stepped.y-quest.play_mount["ground"]-.10)>.0001 or viewer.camera.is_position_behind(stepped):
        fail("Gerçek karakter taban çizgisi veya kamera yerleşimi yanlış.");return
    var animator: AnimationPlayer=quest.play_mount["player"]
    var skeleton: Skeleton3D=quest.play_mount["skeleton"]
    if animator.current_animation!="Bekleme":
        fail("Karakter ilk karede normal bekleme klibinde olmalı.");return
    var advance_key:Key=KEY_RIGHT if quest.anchor.global_position.x>stepped.x else KEY_LEFT
    await key(advance_key,true)
    quest.tick(.09)
    if animator.current_animation!="Adım" or quest.avatar.global_position.distance_to(stepped)<.08:
        fail("Gerçek ok girişi hem karakteri hem yerel Adım klibini değiştirmeli.");return
    animator.advance(.12) # Let the real .10 s blend complete before sampling bones.
    animator.seek(0.,true)
    animator.advance(0.)
    var rest:=bones(skeleton)
    animator.seek(animator.get_animation("Adım").length*.27,true)
    animator.advance(0.)
    var moved:=false
    for i in rest.size():
        moved=moved or absf(rest[i].dot(skeleton.get_bone_pose_rotation(i)))<.999
    if not moved or absf(quest.avatar.global_position.y-before_y)>.0001 or resident.global_transform!=fixed:
        fail("Hareket gerçek kemiklere gitmeli ve yerleşik kopya değişmemeli: "+str([moved,quest.avatar.global_position.y,before_y,resident.global_transform==fixed]));return
    await key(advance_key,false)
    if animator.current_animation!="Bekleme":
        fail("Tuş bırakılınca yürüyüş beklemeye dönmedi.");return
    var live: Node3D=quest.avatar
    await key(KEY_ESCAPE,true)
    await key(KEY_ESCAPE,false)
    if (quest.is_active() or is_instance_valid(live) or not resident.visible
        or resident.global_transform!=fixed or not quest.intro.is_visible_in_tree()):
        fail("Escape, eskisini canlandırmadan gerçek yerleşik kişiyi geri getirmedi.");return
    quest.intro.pressed.emit()
    for i in plan["adimlar"].size():
        if not active_player(quest,role) or viewer.data["locations"][viewer.current_location]["id"]!=plan["adimlar"][i]["mekan"]:
            fail("Aynı kişi yeni gerçek mekâna taşınmadı.");return
        if not (await approach(quest)):
            fail("Gerçek oynanabilir kişi hedefe yaklaşamadı.");return
        await key(KEY_E,true)
        await key(KEY_E,false)
        if quest.state!="found" or quest.play_mount["player"].current_animation!="Bekleme":
            fail("Gerçek kişi yakın ipucunu alıp beklemeye dönmedi.");return
        quest.next_button.pressed.emit()
    if quest.state!="finished" or is_instance_valid(quest.avatar) or not quest.play_mount.is_empty():
        fail("Tamamlama geçici iskeleti kaldırmadı.");return
    quest.restart.pressed.emit()
    if not active_player(quest,role) or quest.cursor!=0 or not quest.visited.is_empty():
        fail("Yeniden oynatma ilk sahneye yeni karakter örneği taşımadı.");return
    print("AURA_GODOT_OK: gerçek oyuncu, iskelet pozu, ok/E girişi, tek görünür kişi, oda geçişi ve geri yükleme.")
    viewer.free()
    quit()
