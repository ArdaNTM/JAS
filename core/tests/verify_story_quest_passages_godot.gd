extends SceneTree
# Independent playable walkthrough of the real packed V4 rooms, using key events.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA görev geçitleri: ",reason)
    quit(3)

func key(code: Key,down: bool) -> void:
    var event:=InputEventKey.new()
    event.keycode=code
    event.physical_keycode=code
    event.pressed=down
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    await process_frame

func tap(code: Key) -> void:
    await key(code,true)
    await key(code,false)

func approach(quest: Node,destination: Vector3) -> void:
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

func has_actor(quest: Node,role: String) -> bool:
    return is_instance_valid(quest.avatar) and quest.avatar.get_meta("aura_playable_actor")==role and \
        quest.avatar.scene_file_path=="res://karakterler/"+role+".tscn" and quest.play_mount.get("skeleton") is Skeleton3D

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
    var roles:Array=plan["adimlar"]
    var edges:Array=plan["gecitler"]
    var actor:String=plan["oyuncu"]
    if int(plan["surum"])!=4 or roles.size()!=3 or edges.size()!=2 or quest.state!="idle":
        fail("Doğrulama açıkça başlatılan 3 farklı V4 mekânı bekliyor.");return
    quest.intro.pressed.emit()
    quest.open_step(2)
    if quest.state!="search" or quest.cursor!=0 or not has_actor(quest,actor):
        fail("Doğrulanmış rolün gerçek başlangıcı ve mekân sınırı korunmadı.");return
    var locations:Dictionary={}
    for i in roles.size():
        var step:Dictionary=roles[i]
        var current:Node3D=viewer.active_room
        var loc_id:String=viewer.data["locations"][viewer.current_location]["id"]
        if loc_id!=step["mekan"] or locations.has(loc_id) or not has_actor(quest,actor):
            fail("Aynı gerçek rol yalnız doğru üç farklı mekânda açılmalı.");return
        locations[loc_id]=true
        if i<edges.size():
            var edge:Dictionary=edges[i]
            var exit:Node3D=quest.outbound.get("node")
            if (not is_instance_valid(exit) or quest.outbound.get("id")!=edge["kimlik"]
                or not is_instance_valid(quest.gate_display) or quest.gate_display.get_child_count()!=5
                or not quest.gate_display.global_position.is_equal_approx(exit.global_position)):
                fail("Gerçek onaylı çıkış işareti görünür mesh ile aynı yerde olmalı.");return
            await approach(quest,exit.global_position)
            await tap(KEY_E)
            if quest.state!="search" or quest.cursor!=i or not is_instance_valid(current):
                fail("İpucu alınmadan çıkışı kullanmak atlanabildi.");return
        await approach(quest,quest.anchor.global_position)
        await tap(KEY_E)
        if quest.state=="dialogue":
            var option:int=int(step["sohbet"]["dogru"])
            quest.choice_buttons[option].grab_focus()
            await tap(KEY_SPACE)
        if i==edges.size():
            if quest.state!="found" or not quest.outbound.is_empty() or not quest.next_button.visible:
                fail("Son mekânın izinsiz yeni çıkışı olmamalı.");return
            quest.next_button.pressed.emit()
            break
        if quest.state!="exit-search" or quest.next_button.visible or quest.near_exit():
            fail("Bulunan ipucu otomatik veya düğmeyle sahne atlamamalı.");return
        await tap(KEY_E)
        quest.proceed()
        quest.open_step(i+1)
        if quest.cursor!=i or viewer.active_room!=current or quest.state!="exit-search":
            fail("Uzak E veya sıradaki oda çağrısı onaylı geçidi atlamamalı.");return
        await approach(quest,quest.outbound["node"].global_position)
        if not quest.near_exit() or quest.read_button.disabled:
            fail("Oklarla gerçek onaylı eşiğe ulaşılamadı.");return
        await tap(KEY_E)
        await process_frame
        var next_edge:Dictionary=edges[i]
        var arrival:Node3D=quest.inbound.get("node")
        if (quest.cursor!=i+1 or quest.state!="search" or not is_instance_valid(arrival)
            or quest.inbound.get("id")!=next_edge["kimlik"] or is_instance_valid(current)
            or quest.arrival_label.text!="Varış · "+next_edge["varis"]["ad"]):
            fail("Çıkış yalnız aynı kimliğin onaylı gerçek varışında sonraki odayı açmalı.");return
        var pos:Vector3=quest.avatar.global_position
        var expected_x:float=float(next_edge["varis"]["x_cm"])/100.
        var expected_depth:float=float(next_edge["varis"]["derinlik_cm"])/100.
        if (not is_equal_approx(pos.x,expected_x) or not is_equal_approx(pos.z,expected_depth)
            or not is_equal_approx(pos.y,float(quest.play_mount["ground"])+.10)):
            fail("Gerçek aynı rol, rastgele noktaya değil tam varış eşiğine gelmeli.");return
    if quest.state!="finished" or quest.visited.size()!=3 or locations.size()!=3:
        fail("Üç farklı mekân tamamlanmadı.");return
    quest.restart.pressed.emit()
    if quest.cursor!=0 or not quest.inbound.is_empty() or not has_actor(quest,actor):
        fail("Tekrar oynama ilk mekânda ve geçiş geçmişi olmadan başlamalı.");return
    await tap(KEY_ESCAPE)
    if quest.state!="idle" or is_instance_valid(quest.avatar) or is_instance_valid(quest.gate_display):
        fail("Escape geçici eşik ve karakteri temizlemeli.");return
    print("AURA_GODOT_PASSAGES_OK: üç ayrı paketli mekân, iki gerçek isimli eşik, ok/E geçiş ve kesin varış.")
    viewer.free()
    quit()
