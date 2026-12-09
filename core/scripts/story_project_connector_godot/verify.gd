extends SceneTree
# Original packed scenes and real InputEvents, not a configured metadata-only test.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA paket geçidi: ",reason)
    quit(3)

func tap(key: Key) -> void:
    await press(key,true)
    await press(key,false)

func press(key: Key,down: bool) -> void:
    var event:=InputEventKey.new()
    event.keycode=key
    event.physical_keycode=key
    event.pressed=down
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    await process_frame

func approach(scene: Node3D,target: Vector3) -> void:
    for axis in [0,2]:
        var goal:float=target[axis]
        var pos:float=scene.actor.global_position[axis]
        if absf(goal-pos)<.12:continue
        var control:Key=KEY_RIGHT if axis==0 else KEY_DOWN
        if goal<pos:control=KEY_LEFT if axis==0 else KEY_UP
        await press(control,true)
        for t in 36:
            scene._process(.10)
            var now:float=scene.actor.global_position[axis]
            if absf(now-goal)<.10:break
        await press(control,false)

func collect_story(scene: Node3D,index: int) -> bool:
    var marker:Node3D=scene.story_marker
    var exact:Dictionary=scene.story_clues[index]
    if (not scene.needs_story_clue() or scene.story_label.visible or not is_instance_valid(marker)
        or not marker.visible or marker.get_child_count()!=2
        or not marker.global_position.is_equal_approx(scene.point(exact))):
        return false
    await approach(scene,marker.global_position)
    if not scene.near_story_clue() or scene.action.disabled or scene.story_label.visible:return false
    await tap(KEY_E)
    return (scene.stage==index and scene.story_collected and not marker.visible
        and scene.story_label.visible and exact["metin"] in scene.story_label.text)

func verify() -> void:
    var file:=load("res://review.tscn") as PackedScene
    if not file:
        fail("Paketli geçit incelemesi eksik.");return
    var scene:=file.instantiate() as Node3D
    root.add_child(scene)
    await process_frame
    scene.set_process(false)
    if (not scene.approval_pending or not scene.start_button.disabled or scene.stage!=-1
        or is_instance_valid(scene.room) or is_instance_valid(scene.actor)
        or not "doğrulanıyor" in scene.note.text or scene.controls.visible):
        fail("Doğrulama sürerken yalnız bekleme bilgisi gösterilmeli.");return
    scene.start()
    if is_instance_valid(scene.room) or is_instance_valid(scene.actor):
        fail("Doğrulama sürerken doğrudan başlatma sahne açamadı denetimi başarısız.");return
    var accepted:bool=await scene.approval_finished
    if not accepted:
        if not scene.start_button.disabled or is_instance_valid(scene.room) or is_instance_valid(scene.actor):
            fail("Geçersiz doğrulama hiçbir sahneyi erişime açmamalı.");return
        fail("Somut onaylı oda, açık başlatma beklemeli.");return
    if not scene.has_method("start") or scene.stage!=-1 or scene.start_button.disabled:
        fail("Somut onaylı oda, açık başlatma beklemeli.");return
    var edges:Array=scene.route
    if edges.is_empty() or scene.rooms.size()!=edges.size()+1:
        fail("Onaylı geçit ve tam taşınabilir oda sırası uyuşmuyor.");return
    scene.start_button.pressed.emit()
    var first:Node3D=scene.room
    var person:Node3D=scene.actor
    var bones:Skeleton3D=scene.skeleton
    var animator:AnimationPlayer=scene.player
    if (scene.stage!=0 or not first or first.scene_file_path!="res://mekanlar/"+edges[0]["cikis"]["scene"]+".tscn"
        or not person or not bones or not animator or bones.get_bone_count()<16
        or person.scene_file_path!="res://karakterler/"+scene.data["oyuncu"]["kimlik"]+".tscn"
        or not scene.resident_in(first).is_empty() or scene.gate.get_child_count()!=5):
        fail("İlk gerçek mekân, tek orijinal oynanabilir kişi veya görünür eşik eksik.");return
    var initial_floor:=person.global_position.y
    for i in edges.size():
        var previous:Node3D=scene.room
        var edge:Dictionary=edges[i]
        if scene.story_clues.is_empty():
            await tap(KEY_E)
            if scene.stage!=i or scene.room!=previous or not scene.action.disabled:
                fail("Uzak E veya varış işareti sonraki odayı atlamamalı.");return
        else:
            await approach(scene,scene.gate.global_position)
            await tap(KEY_E)
            scene.cross()
            if scene.stage!=i or scene.room!=previous or scene.story_collected or scene.near_gate():
                fail("İpucu alınmadan doğrudan veya E ile eşik geçilememeli.");return
            if not await collect_story(scene,i):
                fail("Onaylı fiziksel ipucu ayrı bir E etkileşimiyle açılmalı.");return
        var target:Vector3=scene.gate.global_position
        var initial:Vector3=person.global_position
        var logical_key:Key=KEY_RIGHT if target.x>initial.x else KEY_LEFT
        await press(logical_key,true)
        scene._process(.10)
        if person.global_position.distance_to(initial)<.12 or animator.current_animation!="Adım":
            fail("Gerçek tuş hareketi rig yürüyüşünü sürmeli.");return
        await press(logical_key,false)
        await approach(scene,target)
        if not scene.near_gate() or scene.action.disabled:
            fail("Yürüyerek onaylı eşik açılamadı.");return
        await tap(KEY_E)
        if (scene.stage!=i+1 or is_instance_valid(previous) or scene.actor!=person or scene.skeleton!=bones or scene.player!=animator
            or scene.room.scene_file_path!="res://mekanlar/"+edge["varis"]["scene"]+".tscn"
            or not scene.resident_in(scene.room).is_empty() or not scene.note.text.contains(edge["varis"]["ad"])):
            fail("Geçiş tam onaylı sıradaki oda ve aynı gerçek oyuncuyla sonuçlanmalı.");return
        var expected:Vector3=scene.point(edge["varis"])
        var final:Vector3=person.global_position
        if (not is_equal_approx(final.x,expected.x) or not is_equal_approx(final.z,expected.z)
            or not is_equal_approx(final.y,initial_floor) or not is_instance_valid(scene.arrival_gate)
            or not scene.arrival_gate.global_position.is_equal_approx(expected)):
            fail("Oyuncu varsayılan veya çıkarılan konuma değil tam kayıtlı varışa gelmeli.");return
        if i+1<edges.size() and (not is_instance_valid(scene.gate)
            or not scene.gate.global_position.is_equal_approx(scene.point(edges[i+1]["cikis"]))
            or scene.arrival_gate==scene.gate or not scene.action.disabled):
            fail("Ara mekânda yalnız ayrı onaylı çıkış ilerletebilmeli.");return
    var last:Node3D=scene.room
    if not scene.story_clues.is_empty():
        if not await collect_story(scene,edges.size()):
            fail("Son mekânın ayrıca yerel ve onaylı ipucu olmalı.");return
        if not "Öykü rotası tamamlandı" in scene.note.text or scene.action.visible:
            fail("Son ipucu sonrasında yeni bir çıkış olmamalı.");return
    await tap(KEY_E)
    if scene.stage!=edges.size() or scene.room!=last or scene.action.visible:
        fail("Son varıştan başka geçiş tahmin edilmemeli.");return
    await tap(KEY_ESCAPE)
    if scene.stage!=-1 or is_instance_valid(person) or is_instance_valid(last) or is_instance_valid(scene.arrival_gate):
        fail("Escape yalnız geçici önizlemeyi kapatmalı.");return
    scene.start_button.pressed.emit()
    if scene.stage!=0 or scene.room.scene_file_path!="res://mekanlar/"+edges[0]["cikis"]["scene"]+".tscn":
        fail("Baştan inceleme ilk onaylı dilime dönmeli.");return
    print("AURA_GODOT_OK: %d farklı özgün paket dilimi, %d onaylı eşik, aynı gerçek iskelet, ok/E eşiği ve tam varış." % [scene.rooms.size(),edges.size()])
    if not scene.story_clues.is_empty():
        print("AURA_PROJECT_STORY_CLUES_OK: ",scene.story_clues.size()," ayrı onaylı ipucu, gerçek ok/E, önce ipucu sonra eşik.")
    scene.free()
    quit()
