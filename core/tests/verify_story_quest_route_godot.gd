extends SceneTree
# Independent offline packed route with real key input, real room transitions, and completion.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA görev rotası: ",reason)
    quit(3)

func key(code: Key,down: bool) -> void:
    var event:=InputEventKey.new()
    event.keycode=code
    event.physical_keycode=code
    event.pressed=down
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    await process_frame

func approach(quest: Node) -> bool:
    var target:Vector3=quest.anchor.global_position
    var initial:Vector3=quest.avatar.global_position
    for axis in [0,2]:
        var goal:float=target[axis]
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
    var current:Vector3=quest.avatar.global_position
    return current.distance_to(initial)>.5 and quest.near_marker() and not quest.read_button.disabled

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
    if not viewer.data.has("quest_route") or not quest.intro.is_visible_in_tree() or quest.is_active() or is_instance_valid(quest.tokens):
        fail("İlk açılışta görev kendiliğinden başlamamalı.");return
    if viewer.data["characters"].size()!=10:
        fail("Öykünün on gerçek karakter sahnesi korunmalı.");return
    var expected:Array=viewer.data["quest_route"]["plan"]["adimlar"]
    var first:Dictionary=expected[0]
    quest.intro.pressed.emit()
    if quest.state!="search" or quest.cursor!=0 or not first["hedef"] in quest.objective_label.text:
        fail("Başlatma ilk gerçek hedefi açmadı.");return
    if int(viewer.data["quest_route"]["plan"]["surum"])==1:
        if not quest.avatar is MeshInstance3D or not quest.play_mount.is_empty():
            fail("V1 rotası önceki soyut işaretini korumalı.");return
        for actor in viewer.cast_nodes.values():
            if not actor.visible:
                fail("V1 rotası yerleşik bir kişiyi gizledi.");return
    if quest.clue_label.is_visible_in_tree() or not quest.read_button.disabled:
        fail("Yaklaşmadan ipucunun içeriği görünmemeli.");return
    await key(KEY_E,true)
    await key(KEY_E,false)
    quest.proceed()
    if quest.state!="search" or quest.cursor!=0 or not quest.visited.is_empty():
        fail("Uzakta toplama veya ipucu olmadan ilerleme kabul edildi.");return
    var previous=viewer.active_room
    var away:=-1
    for i in viewer.data["locations"].size():
        if viewer.data["locations"][i]["id"]!=first["mekan"]:away=i
    viewer.show_location(away)
    if quest.is_active() or is_instance_valid(quest.tokens) or is_instance_valid(previous):
        fail("Elle mekân değiştirince görev kapanmadı.");return
    await key(KEY_E,true)
    await key(KEY_E,false)
    if not quest.visited.is_empty() or quest.is_active():
        fail("Yanlış mekânda eski ipucu toplanabildi.");return
    quest.intro.pressed.emit()
    var visited:Array=[]
    for i in expected.size():
        var step:Dictionary=expected[i]
        var row:Dictionary=viewer.data["locations"][viewer.current_location]
        if (row["id"]!=step["mekan"] or viewer.active_room.scene_file_path!="res://mekanlar/"+row["id"]+".tscn"
            or quest.anchor.get_meta("extras",{}).get("aura_route_step")!=i or not step["hedef"] in quest.objective_label.text):
            fail("Gerçek paketli mekân, sıra ve hedef eşleşmedi.");return
        if step["karakter"]!=null:
            var actor:Node3D=viewer.cast_nodes.get(step["karakter"])
            if not actor or actor.global_position.distance_to(quest.anchor.global_position)>.52:
                fail("İpucu gerçek onaylı oyuncunun yanında değil.");return
        if not (await approach(quest)):
            fail("Gerçek ok tuşları sahnedeki oyuncuyu ipucuna götürmedi.");return
        await key(KEY_E,true)
        await key(KEY_E,false)
        visited.append(step["mekan"])
        if (quest.state!="found" or quest.visited!=visited or not quest.clue_label.is_visible_in_tree()
            or quest.clue_label.text!="İpucu: "+step["ipucu"]):
            fail("Yakındaki E girişi yalnız doğru ipucunu açmalı.");return
        quest.collect()
        if quest.visited!=visited:
            fail("Aynı mekânın ipucu ikinci kez sayıldı.");return
        var old_room=viewer.active_room
        quest.next_button.pressed.emit()
        if i+1<expected.size():
            if is_instance_valid(old_room) or quest.state!="search" or quest.clue_label.is_visible_in_tree():
                fail("Sonraki mekân eski ipucunu ve sahnesini bırakmalı.");return
    if quest.state!="finished" or quest.visited!=visited or is_instance_valid(quest.tokens):
        fail("Son durak gerçek bitiş ve tüm ipuçlarını vermedi.");return
    quest.restart.pressed.emit()
    if quest.state!="search" or quest.cursor!=0 or not quest.visited.is_empty():
        fail("Açık yeniden başlama önceki ilerlemeyi sıfırlamadı.");return
    await key(KEY_ESCAPE,true)
    await key(KEY_ESCAPE,false)
    if quest.is_active() or is_instance_valid(quest.tokens) or not quest.intro.is_visible_in_tree():
        fail("Escape normal incelemeyi geri getirmedi.");return
    print("AURA_GODOT_OK: gerçek ok/E girişleri, %d paketli mekân, yanlış-oda/uzaklık, sıralı bitiş ve sıfırlama." % expected.size())
    viewer.free()
    quit()
